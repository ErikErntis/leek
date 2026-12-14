import { and, eq, isNull, or, sql } from 'drizzle-orm';
import { companies, companyProfileRevisions as profiles, eventListings as events, jobs, serviceListings as services, type createDatabase } from '@leek/db';
import type { ReviewKind } from '@leek/contracts';

export const awaitingWorkReview = and(
 or(eq(jobs.reviewState, 'pending'), and(isNull(jobs.reviewState), eq(jobs.status, 'pending'))),
 or(eq(jobs.status, 'pending'), eq(jobs.status, 'published')),
);
export const awaitingEventReview = and(isNull(events.cancelledAt), eq(events.reviewState, 'pending'));

export function reviewQueue(db: ReturnType<typeof createDatabase>['db']) {
 const company = sql<string>`coalesce(nullif(${companies.brandName}, ''), ${companies.name})`.as('company');
 const kind = (value: ReviewKind) => sql<ReviewKind>`${value}::text`.as('kind');
 const applications = db.select({
  id: companies.id, kind: kind('company'), company, title: companies.name, submitted: sql<Date>`case when ${companies.profileVersion} > 0 then ${companies.updatedAt} else ${companies.createdAt} end`.mapWith(companies.createdAt).as('created_at'),
 }).from(companies).where(eq(companies.status, 'pending'));
 const revisions = db.select({
  id: profiles.id, kind: kind('profile'), company, title: companies.name, submitted: profiles.createdAt,
 }).from(profiles).innerJoin(companies, eq(companies.id, profiles.companyId)).where(eq(profiles.status, 'pending'));
 const offers = db.select({
  id: services.id, kind: kind('service'), company, title: sql<string>`${services.content}->>'title'`, submitted: services.updatedAt,
 }).from(services).innerJoin(companies, eq(companies.id, services.companyId)).where(eq(services.status, 'pending'));
 const work = db.select({
  id: jobs.id, kind: kind('work'), company, title: sql<string>`coalesce(${jobs.content}->>'title', ${jobs.title})`, submitted: jobs.updatedAt,
 }).from(jobs).innerJoin(companies, eq(companies.id, jobs.companyId)).where(awaitingWorkReview);
 const scheduled = db.select({
  id: events.id, kind: kind('event'), company, title: sql<string>`${events.content}->>'title'`,
  submitted: sql<Date>`coalesce(${events.submittedAt}, ${events.updatedAt})`,
 }).from(events).innerJoin(companies, eq(companies.id, events.companyId)).where(awaitingEventReview);
 return applications.unionAll(revisions).unionAll(offers).unionAll(work).unionAll(scheduled)
  .orderBy(companies.createdAt, companies.id);
}
