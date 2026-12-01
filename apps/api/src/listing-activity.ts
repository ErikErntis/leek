import { and, eq, gt, gte, isNotNull, isNull, sql } from 'drizzle-orm';
import { companies, eventListings, inquiries, jobs, listingActivity, memberships, productListings, serviceListings, type createDatabase } from '@leek/db';
import { companyDisplayName, eventInstant, type ActivityCounts, type ActivityEvent, type ActivityFilters, type ActivityKind, type ActivityMetric, type ActivityReport } from '@leek/contracts';
import { CompanyError } from './company-service';

type Database = ReturnType<typeof createDatabase>['db'];
const dayFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Tallinn', dateStyle: 'short' });
const publicCompany = eq(companies.status, 'published');

function reportDays(length: number) {
 const today = new Date(dayFormat.format(new Date()) + 'T12:00:00Z');
 return Array.from({ length }, (_, index) => {
  const day = new Date(today);
  day.setUTCDate(day.getUTCDate() - length + index + 1);
  return day.toISOString().slice(0, 10);
 });
}

function add(counts: ActivityCounts, action: ActivityMetric, count: number) {
 counts[action] = (counts[action] ?? 0) + count;
}

export function createListingActivity(db: Database) {
 async function findListing({ kind, listingId }: ActivityEvent) {
  switch (kind) {
   case 'company': {
    const [company] = await db.select({ id: companies.id, name: companies.name, brandName: companies.brandName })
     .from(companies).where(and(eq(companies.id, listingId), publicCompany));
    return company ? { companyId: company.id, title: companyDisplayName(company) } : null;
   }
   case 'service': {
    const [row] = await db.select({ companyId: serviceListings.companyId, content: serviceListings.published })
     .from(serviceListings).innerJoin(companies, eq(serviceListings.companyId, companies.id))
     .where(and(eq(serviceListings.id, listingId), publicCompany, eq(serviceListings.visible, true), isNotNull(serviceListings.published)));
    return row?.content ? { companyId: row.companyId, title: row.content.title } : null;
   }
   case 'product': {
    const [row] = await db.select({ companyId: productListings.companyId, content: productListings.published })
     .from(productListings).innerJoin(companies, eq(productListings.companyId, companies.id))
     .where(and(eq(productListings.id, listingId), publicCompany, eq(productListings.visible, true), isNotNull(productListings.published)));
    return row?.content ? { companyId: row.companyId, title: row.content.title } : null;
   }
   case 'event': {
    const [row] = await db.select({ companyId: eventListings.companyId, content: eventListings.published })
     .from(eventListings).innerJoin(companies, eq(eventListings.companyId, companies.id))
     .where(and(eq(eventListings.id, listingId), publicCompany, isNull(eventListings.cancelledAt), isNotNull(eventListings.published)));
    if (!row?.content || (eventInstant(row.content.endsAt)?.getTime() ?? 0) <= Date.now()) return null;
    return { companyId: row.companyId, title: row.content.title };
   }
   case 'work': {
    const [row] = await db.select({ companyId: jobs.companyId, title: jobs.title }).from(jobs)
     .innerJoin(companies, eq(jobs.companyId, companies.id))
     .where(and(eq(jobs.id, listingId), publicCompany, eq(jobs.status, 'published'), gt(jobs.expiresAt, new Date())));
    return row ?? null;
   }
  }
 }

 return {
  async record(event: ActivityEvent) {
   const listing = await findListing(event);
   if (!listing) return;
   await db.insert(listingActivity).values({ ...event, ...listing, day: dayFormat.format(new Date()) })
    .onConflictDoUpdate({
     target: [listingActivity.companyId, listingActivity.day, listingActivity.kind, listingActivity.listingId, listingActivity.action],
     set: { total: sql`${listingActivity.total} + 1`, title: listing.title },
    });
  },

  async report(userId: string, companyId: string, filters: ActivityFilters): Promise<ActivityReport> {
   const [owner] = await db.select({ company: memberships.companyId }).from(memberships)
    .where(and(eq(memberships.userId, userId), eq(memberships.companyId, companyId), eq(memberships.role, 'owner')));
   if (!owner) throw new CompanyError(404, 'Ettevõtet ei leitud.');

   const length = Number(filters.days);
   const range = reportDays(length * 2);
   const days = range.slice(length);
   const previousDays = new Map(range.slice(0, length).map((day, index) => [day, index]));
   const from = range[0]!;
   const counts = and(eq(listingActivity.companyId, companyId), gte(listingActivity.day, from),
    filters.kind !== 'all' ? eq(listingActivity.kind, filters.kind) : undefined);
   const inquiryDay = sql<string>`to_char(${inquiries.createdAt} AT TIME ZONE 'Europe/Tallinn', 'YYYY-MM-DD')`;
   const inquiryKind = sql<ActivityKind>`CASE ${inquiries.kind} WHEN 'product' THEN 'product' WHEN 'work_application' THEN 'work' ELSE 'service' END`;
   const inquiryListingId = sql<string>`${inquiries.snapshot}->>'listingId'`;
   const inquiryTitle = sql<string>`${inquiries.snapshot}->>'title'`;
   const [activity, submissions] = await Promise.all([
    db.select({ kind: listingActivity.kind, listingId: listingActivity.listingId, title: listingActivity.title,
     action: listingActivity.action, day: listingActivity.day, total: listingActivity.total }).from(listingActivity).where(counts),
    db.select({ day: inquiryDay, kind: inquiryKind, listingId: inquiryListingId, title: sql<string>`max(${inquiryTitle})`, total: sql<number>`count(*)::int` })
     .from(inquiries).where(and(eq(inquiries.companyId, companyId),
      sql`${inquiries.createdAt} >= (${from}::date::timestamp AT TIME ZONE 'Europe/Tallinn')`,
      filters.kind !== 'all' ? sql`${inquiryKind} = ${filters.kind}` : undefined))
     .groupBy(inquiryDay, inquiryKind, inquiryListingId),
   ]);

   const report: ActivityReport = { totals: {}, daily: [], listings: [], previous: { totals: {}, applications: 0, views: Array<number>(length).fill(0) } };
   const daily = new Map(days.map(day => [day, {} as ActivityCounts]));
   const listings = new Map<string, ActivityReport['listings'][number] & { lastDay: string }>();
   for (const row of [...activity, ...submissions.map(row => ({ ...row, action: 'submitted' as const }))]) {
    if (!row.listingId) continue;
    const index = previousDays.get(row.day);
    if (index !== undefined) {
     add(report.previous.totals, row.action, row.total);
     if (row.action === 'view') report.previous.views[index] = (report.previous.views[index] ?? 0) + row.total;
     if (row.kind === 'work' && row.action === 'submitted') report.previous.applications += row.total;
     continue;
    }
    const day = daily.get(row.day);
    if (!day) continue;
    add(report.totals, row.action, row.total);
    add(day, row.action, row.total);
    const key = row.kind + ':' + row.listingId;
    const listing = listings.get(key) ?? { kind: row.kind, listingId: row.listingId, title: row.title, counts: {}, lastDay: row.day };
    if (row.day > listing.lastDay) { listing.title = row.title; listing.lastDay = row.day; }
    add(listing.counts, row.action, row.total);
    listings.set(key, listing);
   }
   report.daily = [...daily].map(([day, counts]) => ({ day, counts }));
   report.listings = [...listings.values()].map(({ lastDay, ...listing }) => listing)
    .sort((a, b) => (b.counts.view ?? 0) - (a.counts.view ?? 0) || a.title.localeCompare(b.title, 'et'));
   return report;
  },
 };
}
