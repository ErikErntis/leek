import { and, desc, eq } from 'drizzle-orm';
import { companies, companyMedia, eventListings, memberships, type createDatabase } from '@leek/db';
import { canManageEvents, eventInstant, eventSubmitSchema, type CompanyEvent, type EventAction } from '@leek/contracts';
import { CompanyError } from './company-service';
type Database = ReturnType<typeof createDatabase>['db'];
type Row = typeof eventListings.$inferSelect;
function ownEvent(row:Row):CompanyEvent {
 const ended = row.published && (eventInstant(row.published.endsAt)?.getTime() ?? Infinity) <= Date.now();
 const status = row.cancelledAt ? 'cancelled' : row.reviewState === 'pending' ? 'pending' : row.reviewState === 'returned' ? 'returned' : row.reviewState === 'draft' ? 'draft' : ended ? 'ended' : 'published';
 return {id:row.id,version:row.version,content:row.content,published:row.published,status,note:row.note,cancellationReason:row.cancellationReason,cancelledAt:row.cancelledAt?.toISOString()??null,updatedAt:row.updatedAt.toISOString()};
}
export function createEventListings(db:Database) {
 const ownership = (userId:string,companyId:string) => db.select({company:companies}).from(companies).innerJoin(memberships,eq(companies.id,memberships.companyId))
  .where(and(eq(companies.id,companyId),eq(memberships.userId,userId),eq(memberships.role,'owner')));
 return {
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
      ...(action.action==='cancel'?{cancelledAt:now,cancellationReason:action.reason,reviewState:'draft' as const}:{reviewState:'draft' as const,submittedAt:null}),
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
