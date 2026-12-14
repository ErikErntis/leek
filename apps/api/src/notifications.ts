import { and, sql, desc, eq, gt, inArray, isNull, lte } from 'drizzle-orm';
import { companies, companyNotifications as notices, jobs, memberships, notificationReads as reads, type createDatabase } from '@leek/db';
import { reviewHref, reviewLabels, type PortalNotification } from '@leek/contracts';
import { reviewQueue } from './review-queue';

type Database = ReturnType<typeof createDatabase>['db'];
type Entry = Omit<PortalNotification, 'read'>;
const destinations: Record<string, string> = {
 company: 'profiil', profile: 'profiil', service: 'teenused', work: 'tookuulutused', event: 'uritused', payment: 'pakett',
};
const titles: Record<string, string> = {
 'company.approved': 'Ettevõte on kinnitatud', 'company.returned': 'Ettevõtte taotlus lükati tagasi',
 'profile.approved': 'Profiilimuudatus on kinnitatud', 'profile.returned': 'Profiilimuudatus lükati tagasi',
 'service.approved': 'Teenus on kinnitatud', 'service.returned': 'Teenus saadeti parandusse',
 'work.approved': 'Töökuulutus on kinnitatud', 'work.returned': 'Töökuulutus saadeti parandusse',
 'event.approved': 'Üritus on kinnitatud', 'event.returned': 'Üritus saadeti parandusse',
 'payment.paid': 'Makse õnnestus', 'payment.failed': 'Makse ebaõnnestus', 'payment.expired': 'Makselink aegus',
 inquiry: 'Uus päring', application: 'Uus kandideerimine', message: 'Uus sõnum',
};
const day = 86400000;
const deadline = new Intl.DateTimeFormat('et-EE', { timeZone: 'Europe/Tallinn', dateStyle: 'medium' });

async function adminEntries(db: Database): Promise<Entry[]> {
 const rows = await reviewQueue(db);
 return rows.map(row => ({
  id: ['review', row.kind, row.id, row.submitted.toISOString()].join(':'),
  title: reviewLabels[row.kind] + ' ootab ülevaatust',
  subject: row.title && row.title !== row.company ? row.company + ' · ' + row.title : row.company,
  createdAt: row.submitted.toISOString(), href: reviewHref(row),
 }));
}

async function ownerEntries(db: Database, userId: string): Promise<Entry[]> {
 const owner = and(eq(memberships.userId, userId), eq(memberships.role, 'owner'));
 const now = new Date();
 const feed = () => db.select({ notice: notices, name: companies.name }).from(notices)
  .innerJoin(companies, eq(companies.id, notices.companyId))
  .innerJoin(memberships, eq(memberships.companyId, notices.companyId));
 const [recent, unread, plans, listings] = await Promise.all([
  feed().where(owner).orderBy(desc(notices.createdAt), desc(notices.id)).limit(30),
  feed().leftJoin(reads, and(eq(reads.userId, userId), eq(reads.notificationId, sql`${notices.id}::text`)))
   .where(and(owner, isNull(reads.readAt))),
  db.select({ id: companies.id, name: companies.name, until: companies.paidUntil }).from(companies)
   .innerJoin(memberships, eq(memberships.companyId, companies.id))
   .where(and(owner, gt(companies.currentSubscription, 1), gt(companies.paidUntil, now), lte(companies.paidUntil, new Date(+now + 7 * day)))),
  db.select({ id: jobs.id, company: jobs.companyId, title: jobs.title, until: jobs.expiresAt }).from(jobs)
   .innerJoin(memberships, eq(memberships.companyId, jobs.companyId))
   .where(and(owner, eq(jobs.status, 'published'), gt(jobs.expiresAt, now), lte(jobs.expiresAt, new Date(+now + 3 * day)))),
 ]);
 const entries = new Map<string, Entry>();
 for (const { notice, name } of [...recent, ...unread]) {
  const section = notice.inquiryId ? 'paringud/' + notice.inquiryId : destinations[notice.kind.split('.')[0]!] ?? '';
  entries.set(notice.id, {
   id: notice.id, title: titles[notice.kind] ?? 'Teavitus',
   subject: notice.subject && notice.subject !== name ? name + ' · ' + notice.subject : name,
   href: '/portaal/' + section + '?company=' + notice.companyId, createdAt: notice.createdAt.toISOString(),
  });
 }
 for (const plan of plans) {
  if (!plan.until) continue;
  const id = 'plan:' + plan.id + ':' + plan.until.toISOString();
  entries.set(id, { id, title: 'Pakett aegub ' + deadline.format(plan.until), subject: plan.name,
   href: '/portaal/pakett?company=' + plan.id, createdAt: new Date(+plan.until - 7 * day).toISOString() });
 }
 for (const listing of listings) {
  const id = 'job:' + listing.id + ':' + listing.until.toISOString();
  entries.set(id, { id, title: 'Töökuulutus aegub ' + deadline.format(listing.until), subject: listing.title,
   href: '/portaal/tookuulutused?company=' + listing.company, createdAt: new Date(+listing.until - 3 * day).toISOString() });
 }
 return [...entries.values()];
}

export async function notifications(db: Database, userId: string, admin: boolean, mark: string[] = []): Promise<PortalNotification[]> {
 const entries = await (admin ? adminEntries(db) : ownerEntries(db, userId));
 if (!entries.length) return [];
 const ids = new Set(entries.map(item => item.id));
 const allowed = mark.filter(id => ids.has(id));
 if (allowed.length) {
  await db.insert(reads).values(allowed.map(notificationId => ({ userId, notificationId }))).onConflictDoNothing();
 }
 const seen = await db.select({ id: reads.notificationId }).from(reads)
  .where(and(eq(reads.userId, userId), inArray(reads.notificationId, [...ids])));
 const read = new Set(seen.map(row => row.id));
 return entries.map(item => ({ ...item, read: read.has(item.id) }))
  .sort((a,b) => b.createdAt.localeCompare(a.createdAt));
}
