import { z } from 'zod';
import { workContentSchema } from './work';
import { municipalities } from './locations';
export { municipalities } from './locations';
import { catalogPriceRangeSchema, catalogSortSchema } from './catalog';
export const planSchema = z.enum(['free', 'visibility', 'employer']);
export type Plan = z.infer<typeof planSchema>;

const companyPackageExpirySchema = z.iso.datetime().nullable();
export const companyPackageStateSchema = z.object({
  plan: planSchema,
  requestedPlan: planSchema,
  paidUntil: companyPackageExpirySchema,
});

export const companyPackageUpdateSchema = z.object({
  plan: planSchema,
  paidUntil: companyPackageExpirySchema,
  expected: companyPackageStateSchema.strict(),
}).strict().refine(({ plan, paidUntil }) => (plan === 'free') === (paidUntil === null));

export type CompanyPackageState = z.infer<typeof companyPackageStateSchema>;
export type CompanyPackageUpdate = z.infer<typeof companyPackageUpdateSchema>;

export const companyPaymentsPageSize = 20;
export const companyPaymentsPageSchema = z.string().regex(/^\d{1,4}$/).transform(Number)
  .pipe(z.number().int().min(1)).optional().default(1);

export const companyPaymentStatusSchema = z.enum(['pending', 'paid', 'failed', 'cancelled', 'expired', 'unknown']);
export const companyPaymentsSchema = z.object({
  items: z.array(z.object({
    id: z.uuid(),
    plan: planSchema,
    amount: z.number().int().positive(),
    status: companyPaymentStatusSchema,
    stripeSessionId: z.string().nullable(),
    paidAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
  })),
  hasMore: z.boolean(),
});
export type CompanyPayments = z.infer<typeof companyPaymentsSchema>;


export const companySchema = z.object({
  id: z.string().uuid(), slug: z.string(), name: z.string(), brandName: z.string().optional(), registrationCode: z.string(),
  category: z.string(), municipality: z.string(), tagline: z.string(), description: z.string(),
  email: z.string().email(), phone: z.string(), website: z.union([z.literal(''), z.string().url()]), address: z.string(),
  logo: z.string().optional(), image: z.string(), services: z.array(z.string()), plan: planSchema,
  status: z.enum(['draft', 'pending', 'published', 'rejected']), featured: z.boolean(),
});
export type Company = z.infer<typeof companySchema>;
export const jobSchema = z.object({ details: workContentSchema.nullable().optional(), publishedAt: z.string().datetime().optional(), id: z.string().uuid(), slug: z.string(), companyId: z.string().uuid(), title: z.string(), municipality: z.string(), type: z.string(), description: z.string(), expiresAt: z.string().datetime(), status: z.enum(['draft', 'pending', 'published', 'closed']) });
export type Job = z.infer<typeof jobSchema>;
export const offerSchema = z.object({ id: z.string().uuid(), companyId: z.string().uuid(), title: z.string(), description: z.string(), expiresAt: z.string().datetime(), status: z.enum(['draft', 'pending', 'published', 'closed']) });
export type Offer = z.infer<typeof offerSchema>;
export const directoryQuerySchema = z.object({ q: z.string().trim().max(120).default(''), category: z.string().max(80).default(''), municipality: z.string().max(80).default('') });
export const categories = ['Ehitus', 'Teenused', 'Toitlustus ja majutus', 'Tootmine', 'Jaemüük'] as const;

export const planNames: Record<Plan, string> = { free: 'Tasuta', visibility: 'Nähtavus', employer: 'Tööandja' };
export type PublicData = { companies: Company[]; jobs: Job[]; offers: Offer[]; source: 'demo' | 'database' };
export function filterCompanies(companies: Company[], query: z.infer<typeof directoryQuerySchema>) {
  const q = query.q.toLocaleLowerCase('et');
  return companies.filter(c => c.status === 'published' && (!query.category || c.category === query.category) && (!query.municipality || c.municipality === query.municipality) && (!q || [c.name, c.brandName, c.tagline, c.description, ...c.services].join(' ').toLocaleLowerCase('et').includes(q)));
}

export const publicDataSchema = z.object({companies:z.array(companySchema),jobs:z.array(jobSchema),offers:z.array(offerSchema),source:z.enum(['demo','database'])});
export function publicProjection(data:PublicData, now=Date.now()):PublicData {
 const companies=data.companies.filter(c=>c.status==='published');
 const ids=new Set(companies.map(c=>c.id));
 const active=(x:{companyId:string;status:string;expiresAt:string})=>ids.has(x.companyId)&&x.status==='published'&&Date.parse(x.expiresAt)>now;
 return publicDataSchema.parse({companies,jobs:data.jobs.filter(active),offers:data.offers.filter(active),source:data.source});
}

export const employeeBands = ['1', '2–9', '10–49', '50–249', '250 või rohkem'] as const;
const phoneInput = z.string().trim().max(30).refine(value => !value || (/^[+\d\s()-]+$/.test(value) && value.replace(/\D/g, '').length >= 5), 'Kontrolli telefoninumbrit.');
const websiteInput = z.string().trim().max(500).refine(value => {
 if (!value) return true;
 try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) && url.hostname.includes('.') && !url.username && !url.password; } catch { return false; }
}, 'Kontrolli kodulehe aadressi.');
export const companySubmissionSchema = z.object({
 name:z.string().trim().min(2).max(200), registrationCode:z.string().trim().regex(/^\d{8}$/),
 category:z.enum(categories), additionalCategories:z.array(z.enum(categories)).max(4),
 municipality:z.string().trim().min(2).max(100), settlement:z.string().trim().min(2).max(100), address:z.string().trim().max(200),
 email:z.string().trim().email().max(254), phone:phoneInput, website:websiteInput,
 contactName:z.string().trim().min(2).max(100), contactRole:z.string().trim().max(100), contactEmail:z.string().trim().email().max(254), contactPhone:phoneInput,
 employees:z.enum(employeeBands), tagline:z.string().trim().min(10).max(160), description:z.string().trim().min(30).max(3000),
 regionConfirmed:z.literal(true), requestedPlan:planSchema.default('free'),
}).strict().refine(value => !value.additionalCategories.includes(value.category) && new Set(value.additionalCategories).size === value.additionalCategories.length, {path:['additionalCategories'],message:'Kontrolli lisakategooriaid.'});
export type CompanySubmission = z.infer<typeof companySubmissionSchema>;
export const privateCompanySchema = companySchema.extend({
 additionalCategories:z.array(z.string()), settlement:z.string(), employees:z.string(), requestedPlan:planSchema,
 createdAt:z.string(), reviewedAt:z.string().nullable(), reviewNote:z.string(),
 contact:z.object({name:z.string(),role:z.string(),email:z.string(),phone:z.string()}).nullable(),
});
export type PrivateCompany = z.infer<typeof privateCompanySchema>;
export const companySummarySchema = companySchema.pick({id:true,slug:true,name:true,category:true,municipality:true,status:true}).extend({requestedPlan:planSchema,createdAt:z.string()});
export type CompanySummary = z.infer<typeof companySummarySchema>;
export const companyListSchema = z.object({items:z.array(companySummarySchema),hasMore:z.boolean()});
export const reviewDecisionSchema = z.object({decision:z.enum(['approve','reject']),note:z.string().trim().max(1000).default('')}).strict().refine(value=>value.decision!=='reject'||value.note.length>=5,{path:['note'],message:'Lisa tagasilükkamise põhjus (vähemalt 5 märki).'});


export const publicProfileInputSchema = z.object({
  image: z.string().max(200).optional(), logo: z.string().max(200).optional(),
  name: z.string().trim().min(2).max(200),
  brandName: z.string().trim().max(120),
  category: z.enum(categories),
  additionalCategories: z.array(z.enum(categories)).max(4),
  municipality: z.string().trim().min(2).max(100),
  settlement: z.string().trim().min(2).max(100),
  address: z.string().trim().max(200),
  email: z.string().trim().email().max(254), phone: phoneInput, website: websiteInput,
  employees: z.enum(employeeBands),
  tagline: z.string().trim().min(10).max(160),
  description: z.string().trim().min(30).max(3000),
}).strict().refine(value => !value.additionalCategories.includes(value.category) && new Set(value.additionalCategories).size === value.additionalCategories.length, {path: ['additionalCategories'], message: 'Kontrolli lisakategooriaid.'});
export type PublicProfileInput = z.infer<typeof publicProfileInputSchema>;
export const profileContactInputSchema = z.object({
  name: z.string().trim().min(2).max(100), role: z.string().trim().max(100),
  email: z.string().trim().email().max(254), phone: phoneInput,
}).strict();
export const profileSaveSchema = z.object({
  version: z.number().int().min(0),
  publicProfile: publicProfileInputSchema,
  contact: profileContactInputSchema,
}).strict();
export type ProfileSave = z.infer<typeof profileSaveSchema>;
export const profileRevisionSchema = z.object({
  id: z.string().uuid(), status: z.enum(['pending','approved','rejected','superseded']),
  content: publicProfileInputSchema, note: z.string(), createdAt: z.string(),
});
export const ownProfileSchema = z.object({
  company: privateCompanySchema, revision: profileRevisionSchema.nullable(), version: z.number().int(),
});
export type OwnProfile = z.infer<typeof ownProfileSchema>;
export function companyDisplayName(company: { name: string; brandName?: string }) {
  return company.brandName?.trim() || company.name;
}

export const serviceCategories = ['Mööbel ja sisustus', 'Remont ja ehitus', 'Kodu ja aed', 'Muud teenused'] as const;
export const servicePricingLabels = { fixed: 'Kindel hind', quote: 'Pakkumise alusel' } as const;
const servicePricingSchema = z.enum(['quote', 'fixed']);
export const serviceCatalogFiltersSchema = catalogPriceRangeSchema.safeExtend({
 category: z.array(z.enum(serviceCategories)).max(serviceCategories.length).default([]),
 area: z.array(z.enum(municipalities)).max(municipalities.length).default([]),
 pricing: servicePricingSchema.optional(),
 sort: catalogSortSchema.default('recent'),
});
export type ServiceCatalogFilters = z.output<typeof serviceCatalogFiltersSchema>;
export const maxServicePackages = 5;
export const maxServicePriceCents = 100_000_000;
const servicePackageSchema = z.object({
 id: z.string().uuid(),
 title: z.string().trim().max(60),
 description: z.string().trim().max(300),
 priceCents: z.number().int().min(1).max(maxServicePriceCents).nullable(),
}).strict();
export type ServicePackage = z.infer<typeof servicePackageSchema>;

export const serviceContentSchema = z.object({
 title: z.string().trim().max(80),
 category: z.enum(serviceCategories),
 area: z.enum(municipalities),
 areas: z.array(z.enum(municipalities)).min(1).max(municipalities.length).optional(),
 description: z.string().trim().max(1000),
 pricing: servicePricingSchema,
 priceCents: z.number().int().min(1).max(maxServicePriceCents).nullable(),
 packages: z.array(servicePackageSchema).max(maxServicePackages).optional(),
 photo: z.union([z.literal(''), z.string().regex(/^\/api\/media\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i)]),
}).strict().refine(content => {
 const { area, areas, packages = [], pricing, priceCents } = content;
 if (areas && (areas[0] !== area || new Set(areas).size !== areas.length)) return false;
 if (new Set(packages.map(item => item.id)).size !== packages.length) return false;
 return pricing === 'quote'
  ? priceCents === null && packages.length === 0
  : packages.length === 0 || priceCents === null;
});
export type ServiceContent = z.infer<typeof serviceContentSchema>;

export const serviceSaveSchema = z.object({
 id: z.string().uuid(),
 version: z.number().int().min(0).nullable(),
 action: z.enum(['draft', 'submit', 'hide', 'show']),
 content: serviceContentSchema.optional(),
}).strict();
export type ServiceSave = z.infer<typeof serviceSaveSchema>;
export type CompanyService = {
 id: string;
 companyId: string;
 version: number;
 status: 'draft' | 'pending' | 'approved' | 'rejected';
 content: ServiceContent;
 published: ServiceContent | null;
 visible: boolean;
 note: string;
};
export type PublicService = ServiceContent & {
 id: string;
 company: { slug: string; name: string; brandName: string; email: string; logo: string };
};
export function formatServicePrice(cents: number) {
 return new Intl.NumberFormat('et-EE', { style: 'currency', currency: 'EUR' }).format(cents / 100);
}

export function getServiceAreas(service: Pick<ServiceContent, 'area' | 'areas'>) {
 return service.areas?.length ? service.areas : [service.area];
}

export function getServicePriceLabel(service: Pick<ServiceContent, 'pricing' | 'priceCents' | 'packages'>) {
 if (service.pricing === 'quote') return 'Pakkumise alusel';
 const prices = service.packages?.flatMap(item => item.priceCents === null ? [] : [item.priceCents]) ?? [];
 if (prices.length) return 'Alates ' + formatServicePrice(Math.min(...prices));
 return service.priceCents === null ? 'Hind määramata' : formatServicePrice(service.priceCents);
}

export * from "./catalog";
export * from "./products";

export * from "./inquiries";

export * from './site-content';
export * from './work';

export * from './work-catalog';

export * from './events';

export * from './activity';

export * from './reviews';

export type PortalNotification = {
 id: string;
 title: string;
 subject: string;
 href: string;
 createdAt: string;
 read: boolean;
};

export * from './pricing';
