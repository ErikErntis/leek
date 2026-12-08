import { awaitingEventReview } from './review-queue';
import { and, asc, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { companies, companyMedia, eventListings, memberships, type createDatabase } from '@leek/db';
import { adminEventPageSize, canManageEvents, companyDisplayName, eventCatalogPageSize, eventInstant, eventSubmitSchema, type CompanyEvent, type EventAction, type EventCatalogFilters, type AdminEventFilters, type AdminEventList, type PublicEvent, type PublicEventCatalog } from '@leek/contracts';
import { CompanyError } from './company-service';
type Database = ReturnType<typeof createDatabase>['db'];
type Row = typeof eventListings.$inferSelect;
function ownEvent(row:Row):CompanyEvent {
 const ended = row.published && (eventInstant(row.published.endsAt)?.getTime() ?? Infinity) <= Date.now();
 const status = row.cancelledAt ? 'cancelled' : row.reviewState === 'pending' ? 'pending' : row.reviewState === 'returned' ? 'returned' : row.reviewState === 'draft' ? 'draft' : ended ? 'ended' : 'published';
 return {id:row.id,version:row.version,content:row.content,published:row.published,status,note:row.note,cancellationReason:row.cancellationReason,cancelledAt:row.cancelledAt?.toISOString()??null,updatedAt:row.updatedAt.toISOString()};
}
const publicEventCompany = { slug: companies.slug, name: companies.name, brandName: companies.brandName };
const publishedEvent = and(eq(companies.status, 'published'), isNotNull(eventListings.published));
const start = sql`${eventListings.published}->>'startsAt'`;
const endLocal = sql`(${eventListings.published}->>'endsAt')::timestamp`;
const endStandard = sql`(${endLocal} AT TIME ZONE 'Europe/Tallinn')`;
const endEarlier = sql`(${endStandard} - INTERVAL '1 hour')`;
// PostgreSQL picks standard time in the autumn overlap. Use the first occurrence, as in eventInstant.
const end = sql`CASE WHEN (${endEarlier} AT TIME ZONE 'Europe/Tallinn') = ${endLocal} THEN ${endEarlier} ELSE ${endStandard} END`;

const notCancelled = isNull(eventListings.cancelledAt);
const activeEvent = sql`${end} > CURRENT_TIMESTAMP`;
const liveEvent = sql<boolean>`coalesce((${publishedEvent} AND ${notCancelled} AND ${activeEvent}), false)`;
const adminEventConditions = {
 pending: awaitingEventReview,
 published: liveEvent,
 returned: and(notCancelled, eq(eventListings.reviewState, 'returned')),
 draft: and(notCancelled, eq(eventListings.reviewState, 'draft')),
 ended: and(notCancelled, sql`${end} <= CURRENT_TIMESTAMP`),
 cancelled: isNotNull(eventListings.cancelledAt),
 all: undefined,
};
const eventCancellation = (now: Date, reason: string) => ({
 cancelledAt: now, cancellationReason: reason, reviewState: 'draft' as const, submittedAt: null,
});

export function createEventListings(db:Database) {
 const ownership = (userId:string,companyId:string) => db.select({company:companies}).from(companies).innerJoin(memberships,eq(companies.id,memberships.companyId))
  .where(and(eq(companies.id,companyId),eq(memberships.userId,userId),eq(memberships.role,'owner')));
 const publicSelection = () => db.select({
  id: eventListings.id,
  content: eventListings.published,
  cancelledAt: eventListings.cancelledAt,
  company: publicEventCompany,
 }).from(eventListings).innerJoin(companies, eq(companies.id, eventListings.companyId));

 return {
  async catalog(filters: EventCatalogFilters): Promise<PublicEventCatalog> {
   const rows = await publicSelection().where(and(
    liveEvent,
    filters.category ? sql`${eventListings.published}->>'category' = ${filters.category}` : undefined,
    filters.municipality ? sql`${eventListings.published}->>'municipality' = ${filters.municipality}` : undefined,
    filters.q ? sql`strpos(lower(concat_ws(' ',
     ${eventListings.published}->>'title', ${eventListings.published}->>'description',
     ${eventListings.published}->>'venue', ${eventListings.published}->>'municipality',
     ${companies.name}, ${companies.brandName})), lower(${filters.q})) > 0` : undefined,
   )).orderBy(asc(start), asc(eventListings.id))
    .limit(eventCatalogPageSize + 1).offset((filters.page - 1) * eventCatalogPageSize);
   return {
    items: rows.slice(0, eventCatalogPageSize).map(row => ({
     id: row.id, content: row.content!, company: { slug: row.company.slug, name: companyDisplayName(row.company) }, status: 'upcoming',
    })),
    hasMore: rows.length > eventCatalogPageSize,
   };
  },
  async detail(id: string): Promise<PublicEvent | null> {
   const [row] = await publicSelection().where(and(publishedEvent, eq(eventListings.id, id)));
   if (!row?.content) return null;
   const ended = (eventInstant(row.content.endsAt)?.getTime() ?? 0) <= Date.now();
   const status = row.cancelledAt ? 'cancelled' : ended ? 'ended' : 'upcoming';
   const content = status === 'upcoming' ? row.content : {
    ...row.content, externalUrl: '', contactEmail: '', contactPhone: '',
    photo: status === 'cancelled' ? '' : row.content.photo,
   };
   return { id: row.id, content, company: { slug: row.company.slug, name: companyDisplayName(row.company) }, status };
  },
  async adminList({ status, q, offset }: AdminEventFilters, id?: string): Promise<AdminEventList> {
   const rows = await db.select({ listing: eventListings, company: publicEventCompany, isPublic: liveEvent })
    .from(eventListings).innerJoin(companies, eq(companies.id, eventListings.companyId))
    .where(and(
     adminEventConditions[status],
     id ? eq(eventListings.id, id) : undefined,
     q ? sql`strpos(lower(concat_ws(' ', ${eventListings.content}->>'title',
      ${eventListings.published}->>'title', ${companies.name}, ${companies.brandName})), lower(${q})) > 0` : undefined,
    ))
    .orderBy(status === 'pending' ? asc(eventListings.submittedAt) : desc(eventListings.updatedAt), asc(eventListings.id))
    .limit(adminEventPageSize + 1).offset(offset);
   return {
    items: rows.slice(0, adminEventPageSize).map(({ listing, company, isPublic }) => ({
     listing: ownEvent(listing), companyName: companyDisplayName(company), companyId: listing.companyId, isPublic,
    })),
    hasMore: rows.length > adminEventPageSize,
   };
  },
  async cancelPublished(id: string, version: number, reason: string) {
   const now = new Date();
   const [updated] = await db.update(eventListings).set({
    ...eventCancellation(now, reason), updatedAt: now, version: version + 1,
   }).where(and(
    eq(eventListings.id, id), eq(eventListings.version, version), notCancelled,
    isNotNull(eventListings.published), activeEvent,
   )).returning();
   if (!updated) throw new CompanyError(409, 'Üritus on vahepeal muutunud või seda ei saa tühistada. Värskenda nimekirja.');
   return ownEvent(updated);
  },
  async review(id: string, version: number, reviewerId: string, decision: 'approve' | 'reject', note: string) {
   return db.transaction(async tx => {
    const [reference] = await tx.select({ companyId: eventListings.companyId }).from(eventListings).where(eq(eventListings.id, id));
    if (!reference) throw new CompanyError(404, 'Üritust ei leitud.');
    // Match the company-first lock order in save.
    const [company] = await tx.select().from(companies).where(eq(companies.id, reference.companyId)).for('update');
    const [current] = await tx.select().from(eventListings).where(eq(eventListings.id, id)).for('update');
    if (!current || current.cancelledAt || current.reviewState !== 'pending' || current.version !== version) {
     throw new CompanyError(409, 'Üritus on vahepeal muutunud või juba üle vaadatud. Värskenda järjekorda.');
    }
    if (decision === 'approve') {
     if (!company || !canManageEvents(company)) {
      throw new CompanyError(403, 'Avaldamiseks on vajalik kinnitatud ettevõte ning aktiivne Edendaja või Eestvedaja pakett.');
     }
     const valid = eventSubmitSchema.safeParse(current.content);
     if (!valid.success) throw new CompanyError(400, valid.error.issues[0]!.message);
    }
    const now = new Date();
    const [updated] = await tx.update(eventListings).set({
     ...(decision === 'approve' ? { published: current.content } : {}),
     reviewState: decision === 'approve' ? 'approved' : 'returned',
     note, reviewedAt: now, reviewedBy: reviewerId, updatedAt: now, version: current.version + 1,
    }).where(eq(eventListings.id, id)).returning();
    return ownEvent(updated!);
   });
  },
  async own(userId:string,companyId:string) {
   const [row] = await ownership(userId,companyId); if(!row)throw new CompanyError(404,'Ettevõtet ei leitud.');
   const rows = await db.select().from(eventListings).where(eq(eventListings.companyId,companyId)).orderBy(desc(eventListings.updatedAt),desc(eventListings.id));
   return {items:rows.map(ownEvent),canManage:canManageEvents(row.company)};
  },
  async save(userId:string,companyId:string,action:EventAction) {
   return db.transaction(async tx=>{
    const [owner] = await tx.select({company:companies}).from(companies).innerJoin(memberships,eq(companies.id,memberships.companyId))
     .where(and(eq(companies.id,companyId),eq(memberships.userId,userId),eq(memberships.role,'owner'))).for('update');
    if(!owner)throw new CompanyError(404,'Ettevõtet ei leitud.');
    const match = and(eq(eventListings.id,action.id),eq(eventListings.companyId,companyId));
    const [current] = await tx.select().from(eventListings).where(match).for('update');
    if((current?.version??null)!==action.version)throw new CompanyError(409,'Üritust on vahepeal muudetud. Laadi nimekiri uuesti.');
    if(current?.cancelledAt)throw new CompanyError(409,'Tühistatud üritust ei saa uuesti avada. Lisa uus üritus.');
    const now = new Date();
    if(action.action==='cancel'||action.action==='withdraw') {
     if(!current)throw new CompanyError(404,'Üritust ei leitud.');
     if(action.action==='withdraw'&&current.reviewState!=='pending')throw new CompanyError(409,'Tagasi saab võtta ainult ülevaatusel oleva ürituse.');
     const [updated] = await tx.update(eventListings).set({version:current.version+1,updatedAt:now,
      ...(action.action==='cancel'?eventCancellation(now, action.reason):{reviewState:'draft' as const,submittedAt:null}),
     }).where(match).returning();
     return ownEvent(updated!);
    }
    if(!canManageEvents(owner.company))throw new CompanyError(403,'Ürituste lisamiseks ja muutmiseks on vajalik kinnitatud ettevõte ning aktiivne Edendaja või Eestvedaja pakett.');
    if(current?.reviewState==='pending')throw new CompanyError(409,'Võta üritus enne muutmist ülevaatuselt tagasi.');
    if(action.action==='submit') {
     const valid=eventSubmitSchema.safeParse(action.content);
     if(!valid.success)throw new CompanyError(400,valid.error.issues[0]!.message);
    }
    const content={...action.content,priceCents:action.content.admission==='free'?null:action.content.priceCents,externalUrl:action.content.participation==='none'?'':action.content.externalUrl};
    if(content.photo) {
     const id=content.photo.split('/').pop()!;
     const [photo]=await tx.select({id:companyMedia.id}).from(companyMedia).where(and(eq(companyMedia.id,id),eq(companyMedia.companyId,companyId),eq(companyMedia.kind,'image')));
     if(!photo)throw new CompanyError(400,'Vali selle ettevõtte üleslaaditud kaanepilt.');
    }
    const values={content,reviewState:action.action==='submit'?'pending' as const:'draft' as const,note:'',submittedAt:action.action==='submit'?now:null,updatedAt:now};
    const [saved]=current?await tx.update(eventListings).set({...values,version:current.version+1}).where(match).returning():
     await tx.insert(eventListings).values({id:action.id,companyId,...values}).onConflictDoNothing().returning();
    if(!saved)throw new CompanyError(409,'Üritus on juba olemas. Laadi nimekiri uuesti.');
    return ownEvent(saved);
   });
  },
 };
}
