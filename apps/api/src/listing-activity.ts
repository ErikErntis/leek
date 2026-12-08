import { and, eq, gt, gte, isNotNull, isNull, sql } from 'drizzle-orm';
import { companies, eventListings, inquiries, jobs, listingActivity, memberships, productListings, serviceListings, type createDatabase } from '@leek/db';
import { activityKinds, companyDisplayName, eventInstant, type AdminActivityMetrics, type AdminActivityReport, type ActivityCounts, type ActivityEvent, type ActivityFilters, type ActivityKind, type ActivityMetric, type ActivityReport } from '@leek/contracts';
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

function emptyMetrics(): AdminActivityMetrics {
 return { views: 0, clicks: 0, inquiries: 0, applications: 0, profileViews: 0, websiteClicks: 0 };
}

function accumulate(metrics: AdminActivityMetrics, kind: ActivityKind, action: ActivityMetric, count: number) {
 if (action === 'view') {
  metrics.views += count;
  if (kind === 'company') metrics.profileViews += count;
 } else if (action === 'submitted') {
  metrics[kind === 'work' ? 'applications' : 'inquiries'] += count;
 } else {
  metrics.clicks += count;
  if (action === 'website') metrics.websiteClicks += count;
 }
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

  async adminReport(filters: ActivityFilters): Promise<AdminActivityReport> {
   const length = Number(filters.days);
   const range = reportDays(length * 2);
   const from = range[0]!, start = range[length]!, end = range[range.length - 1]!;
   const currentActivity = sql<boolean>`${listingActivity.day} >= ${start}::date`;
   const midnight = (day: string) => sql`(${day}::date::timestamp AT TIME ZONE 'Europe/Tallinn')`;
   const currentInquiry = sql<boolean>`${inquiries.createdAt} >= ${midnight(start)}`;
   const inquiryKind = sql<ActivityKind>`CASE ${inquiries.kind} WHEN 'work_application' THEN 'work' WHEN 'product' THEN 'product' ELSE 'service' END`;
   const [events, forms, directory] = await Promise.all([
    db.select({ id: listingActivity.companyId, kind: listingActivity.kind, action: listingActivity.action,
     current: currentActivity, count: sql<number>`sum(${listingActivity.total})`.mapWith(Number) })
     .from(listingActivity).where(and(gte(listingActivity.day, from), sql`${listingActivity.day} <= ${end}::date`,
      filters.kind === 'all' ? undefined : eq(listingActivity.kind, filters.kind)))
     .groupBy(listingActivity.companyId, listingActivity.kind, listingActivity.action, sql`4`),
    db.select({ id: inquiries.companyId, kind: inquiryKind, current: currentInquiry, count: sql<number>`count(*)`.mapWith(Number) })
     .from(inquiries).where(and(sql`${inquiries.createdAt} >= ${midnight(from)}`,
      sql`${inquiries.createdAt} < ((${end}::date + 1)::timestamp AT TIME ZONE 'Europe/Tallinn')`,
      filters.kind === 'all' ? undefined : sql`${inquiryKind} = ${filters.kind}`))
     .groupBy(inquiries.companyId, inquiryKind, sql`3`),
    db.select({ id: companies.id, name: companies.name, brandName: companies.brandName, status: companies.status }).from(companies),
   ]);
   const byKind = Object.fromEntries(activityKinds.map(kind => [kind, emptyMetrics()])) as AdminActivityReport['byKind'];
   const current = emptyMetrics(), previous = emptyMetrics();
   const byCompany = new Map<string, AdminActivityMetrics>();
   for (const row of [...events, ...forms.map(row => ({ ...row, action: 'submitted' as const }))]) {
    accumulate(row.current ? current : previous, row.kind, row.action, row.count);
    if (!row.current) continue;
    accumulate(byKind[row.kind], row.kind, row.action, row.count);
    const metrics = byCompany.get(row.id) ?? emptyMetrics();
    accumulate(metrics, row.kind, row.action, row.count);
    byCompany.set(row.id, metrics);
   }
   return { start, end, current, previous, byKind,
    companies: directory.filter(row => row.status === 'published' || byCompany.has(row.id))
     .map(row => ({ id: row.id, name: companyDisplayName(row), metrics: byCompany.get(row.id) ?? emptyMetrics() }))
     .sort((a,b) => b.metrics.views - a.metrics.views || a.name.localeCompare(b.name, 'et')),
   };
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
