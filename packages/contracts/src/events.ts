import { z } from 'zod';
import { municipalities } from './locations';

export const eventCategories = ['Töötuba', 'Koolitus', 'Laat ja turg', 'Kontsert ja etendus', 'Avatud uste päev', 'Kogukonnaüritus', 'Sport ja liikumine', 'Muu'] as const;
export const eventStatuses = { draft: 'Mustand', pending: 'Ülevaatusel', returned: 'Vajab parandusi', published: 'Avaldatud', cancelled: 'Tühistatud', ended: 'Lõppenud' } as const;
const zone = 'Europe/Tallinn';
// Resolve the wall-clock time in Estonia, never in the browser/server timezone.
// Spring clock gaps are invalid; in the autumn overlap use the first occurrence.
export function eventInstant(value: string): Date | null {
 if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
 const guess = Date.parse(value + ':00Z'); if (!Number.isFinite(guess)) return null;
 const format = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23' });
 const offsets = new Set<number>();
 for (const shift of [-36, 0, 36]) {
  const sample = guess + shift * 3600000;
  const local = format.format(new Date(sample)).replace(' ', 'T');
  offsets.add(Date.parse(local + ':00Z') - sample);
 }
 const matches = [...offsets].map(offset => new Date(guess - offset)).filter(date => format.format(date).replace(' ', 'T') === value);
 return matches.sort((a,b) => a.getTime() - b.getTime())[0] ?? null;
}
export function eventDateLabel(value: string) {
 const date = eventInstant(value); return date ? new Intl.DateTimeFormat('et-EE', { timeZone: zone, dateStyle:'medium', timeStyle:'short' }).format(date) : 'Lisamata';
}
const localTime = z.string().max(16).refine(value => !value || eventInstant(value) !== null, 'Sisesta kehtiv kuupäev ja kellaaeg Eesti aja järgi.');
const link = z.string().trim().max(2048).refine(value => {
 if (!value) return true;
 try { const url = new URL(value); return url.protocol === 'https:' && url.hostname.includes('.') && !url.username && !url.password; } catch { return false; }
}, 'Sisesta korrektne HTTPS-link.');
export const eventContentSchema = z.object({
 title: z.string().trim().max(120), category: z.enum(eventCategories),
 photo: z.string().regex(/^(?:|\/api\/media\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i, 'Vali üleslaaditud kaanepilt.'),
 description: z.string().trim().max(5000), timezone: z.literal(zone), startsAt: localTime, endsAt: localTime,
 municipality: z.union([z.literal(''),z.enum(municipalities)]), venue: z.string().trim().max(160), address: z.string().trim().max(250),
 admission: z.enum(['free','paid']), priceCents: z.number().int().min(0).max(100_000_000).nullable(),
 participation: z.enum(['none','registration','tickets']), externalUrl: link,
 contactEmail: z.string().trim().max(254).refine(value => !value || z.email().safeParse(value).success, 'Kontrolli e-posti aadressi.'),
 contactPhone: z.string().trim().max(30).refine(value => !value || /^[+\d\s()-]{5,30}$/.test(value), 'Kontrolli telefoninumbrit.'),
}).strict();
export const eventSubmitSchema = eventContentSchema.superRefine((content, ctx) => {
 const require = (field: keyof EventContent, valid: boolean, message: string) => { if (!valid) ctx.addIssue({code:'custom',path:[field],message}); };
 require('title',content.title.length >= 3,'Lisa vähemalt kolmetäheline ürituse nimi.');
 require('description',content.description.length >= 20,'Kirjelda üritust vähemalt 20 tähemärgiga.');
 require('municipality',Boolean(content.municipality),'Vali ürituse omavalitsus.');
 require('venue',content.venue.length >= 2,'Lisa toimumiskoht.');
 const start = eventInstant(content.startsAt), end = eventInstant(content.endsAt);
 require('startsAt',Boolean(start),'Lisa alguskuupäev ja kellaaeg.');
 require('endsAt',Boolean(end),'Lisa lõpukuupäev ja kellaaeg.');
 require('endsAt',!start || !end || end > start,'Ürituse lõpp peab olema algusest hilisem.');
 require('endsAt',!end || end.getTime() > Date.now(),'Ürituse lõpp peab olema tulevikus.');
 require('externalUrl',content.participation === 'none' || Boolean(content.externalUrl),'Lisa registreerimise või piletimüügi link.');
});
export type EventContent = z.infer<typeof eventContentSchema>;
const base = { id:z.string().uuid(), version:z.number().int().min(0).nullable() };
const eventCancellationReasonSchema = z.string().trim().min(5,'Lisa vähemalt viiemärgiline tühistamise põhjus.').max(1000);
export const eventActionSchema = z.discriminatedUnion('action',[
 z.object({...base,action:z.literal('draft'),content:eventContentSchema}).strict(),
 z.object({...base,action:z.literal('submit'),content:eventContentSchema}).strict(),
 z.object({...base,action:z.literal('withdraw')}).strict(),
 z.object({...base,action:z.literal('cancel'),reason:eventCancellationReasonSchema}).strict(),
]);
export type EventAction = z.infer<typeof eventActionSchema>;
export type CompanyEvent = { id:string; version:number; content:EventContent; published:EventContent|null; status:keyof typeof eventStatuses; note:string; cancellationReason:string; cancelledAt:string|null; updatedAt:string };
export type OwnEvents = { items:CompanyEvent[]; canManage:boolean };
export function canManageEvents(company:{status:string;currentSubscription:number|null;paidUntil:string|Date|null}, now=Date.now()) { return company.status === 'published' && [2,3].includes(company.currentSubscription ?? 0) && Boolean(company.paidUntil && new Date(company.paidUntil).getTime() > now); }
export function blankEvent():EventContent { return {title:'',category:'Muu',photo:'',description:'',timezone:zone,startsAt:'',endsAt:'',municipality:'',venue:'',address:'',admission:'free',priceCents:null,participation:'none',externalUrl:'',contactEmail:'',contactPhone:''}; }

export const eventCatalogPageSize = 12;
export const eventCatalogFiltersSchema = z.object({
 q: z.string().trim().max(120).catch('').default(''),
 category: z.enum(eventCategories).optional().catch(undefined),
 municipality: z.enum(municipalities).optional().catch(undefined),
 page: z.coerce.number().int().min(1).max(10000).catch(1).default(1),
});
export type EventCatalogFilters = z.output<typeof eventCatalogFiltersSchema>;
export type PublicEvent = {
 id: string;
 content: EventContent;
 company: { slug: string; name: string };
 status: 'upcoming' | 'ended' | 'cancelled';
};
export type PublicEventCatalog = { items: PublicEvent[]; hasMore: boolean };
export const adminEventViews = {
 pending: 'Ülevaatusel', published: 'Avalikud', returned: 'Vajavad parandusi',
 draft: 'Mustandid', ended: 'Lõppenud', cancelled: 'Tühistatud', all: 'Kõik',
} as const;
export const adminEventFiltersSchema = z.object({
 status: z.enum(['pending', 'published', 'returned', 'draft', 'ended', 'cancelled', 'all']).default('pending'),
 q: z.string().trim().max(120).default(''),
 offset: z.coerce.number().int().min(0).max(100000).default(0),
});
export const adminEventCancelSchema = z.object({
 version: z.number().int().min(0),
 reason: eventCancellationReasonSchema,
}).strict();
export const adminEventPageSize = 40;
export type AdminEventFilters = z.output<typeof adminEventFiltersSchema>;
export type AdminEventList = {
 items: { listing: CompanyEvent; companyName: string; companyId: string; isPublic: boolean }[];
 hasMore: boolean;
};

const eventCurrency = new Intl.NumberFormat('et-EE', { style: 'currency', currency: 'EUR' });
export function eventPriceLabel(event: Pick<EventContent, 'admission' | 'priceCents'>) {
 if (event.admission === 'free') return 'Tasuta';
 return event.priceCents === null ? 'Tasuline' : `Alates ${eventCurrency.format(event.priceCents / 100)}`;
}
