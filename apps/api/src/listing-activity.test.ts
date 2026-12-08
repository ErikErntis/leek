import { eq } from 'drizzle-orm';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from '@leek/db/schema';
import { blankEvent } from '@leek/contracts';
import { billingMigration } from '../../../packages/db/src/migrate-billing';
import { createApp, type AuthHandler } from './app';
import { createCompanyService } from './company-service';
import { createListingActivity } from './listing-activity';

test('listing activity stores only counters and reports them to the correct company owner', async () => {
 const database = new PGlite();
 try {
  for (const name of ['0000_stormy_paibok', '0001_flaky_nebula', '0002_moaning_zarda', '0003_product_categories', '0004_site_content']) {
   await database.exec(await readFile(new URL(`../../../packages/db/migrations/${name}.sql`, import.meta.url), 'utf8'));
  }
  await database.exec(billingMigration);
  await database.exec(await readFile(new URL('../../../packages/db/migrations/0008_listing_activity.sql', import.meta.url), 'utf8'));
  await database.exec(await readFile(new URL('../../../packages/db/migrations/0009_company_activity.sql', import.meta.url), 'utf8'));
  const db = drizzle(database, { schema }) as unknown as Parameters<typeof createListingActivity>[0];
  const [owner, other] = await db.insert(schema.users).values([
   { name: 'Owner', email: 'owner@activity.test' }, { name: 'Visitor', email: 'unrelated@activity.test' },
  ]).returning();
  const company = { category: 'Teenused', municipality: 'Keila linn', website: '', email: 'public@activity.test', status: 'published' as const };
  const [first, second] = await db.insert(schema.companies).values([
   { ...company, name: 'Esimene', slug: 'first-act', registrationCode: '12345678' },
   { ...company, name: 'Teine', slug: 'second-act', registrationCode: '12345679' },
  ]).returning();
  await db.insert(schema.memberships).values([
   { userId: owner!.id, companyId: first!.id, role: 'owner' }, { userId: other!.id, companyId: second!.id, role: 'owner' },
  ]);
  const listingId = randomUUID(), endedId = randomUUID(), workId = randomUUID();
  const event = { ...blankEvent(), title: 'Kevadlaat', endsAt: '2090-04-01T14:00' };
  const ended = { ...event, endsAt: '2020-04-01T14:00' };
  await db.insert(schema.eventListings).values([
   { id: listingId, companyId: first!.id, content: event, published: event }, { id: endedId, companyId: first!.id, content: ended, published: ended },
  ]);
  await db.insert(schema.jobs).values({
   id: workId, companyId: first!.id, slug: 'sepa-otsing', title: 'Sepp', municipality: 'Keila linn', type: 'Täistööaeg',
   description: 'Otsime meeskonda seppa', status: 'published', expiresAt: new Date('2090-01-01'),
  });
  await db.insert(schema.inquiries).values({
   id: randomUUID(), customerId: other!.id, companyId: first!.id, kind: 'work_application',
   snapshot: { listingId: workId, title: 'Sepp', optionTitle: null, priceCents: null, quantity: 1 },
  });
  const auth = { api: { getSession: async ({ headers }: { headers: Headers }) =>
   headers.get('cookie') === 'other' ? { user: other } : headers.get('cookie') === 'owner' ? { user: owner } : null } } as unknown as AuthHandler;
  const service = createListingActivity(db);
  const app = createApp({ check: async () => {}, readPublic: async () => ({ companies: [], jobs: [], offers: [], source: 'database' }) },
   ['https://site.test'], auth, createCompanyService(db), undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, service);
  const send = (body: unknown, origin = 'https://site.test') => app.request('/v1/listing-activity', {
   method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const view = { kind: 'event', listingId, action: 'view' };
  assert.equal((await send({ ...view, email: other!.email })).status, 400);
  assert.equal((await send({ ...view, action: 'shop' })).status, 400);
  assert.equal((await send(view, 'https://other.test')).status, 403);
  for (const result of await Promise.all([send(view), send(view), send({ ...view, action: 'register' }), send({ ...view, listingId: endedId })])) {
   assert.equal(result.status, 204);
  }
  const route = `/v1/my/companies/${first!.id}/activity`;
  assert.equal((await app.request(route)).status, 401);
  assert.equal((await app.request(route, { headers: { cookie: 'other' } })).status, 404);
  const response = await app.request(route, { headers: { cookie: 'owner' } });
  assert.equal(response.status, 200, await response.clone().text());
  const report = await response.json();
  assert.deepEqual(report.totals, { view: 2, register: 1, submitted: 1 });
  assert.equal(report.daily.length, 30);
  assert.equal(report.listings.length, 2);
  assert.deepEqual(report.listings[0], { kind: 'event', listingId, title: 'Kevadlaat', counts: { view: 2, register: 1 } });
  assert.doesNotMatch(JSON.stringify(report), /unrelated@|customerId/);
  const filtered = await (await app.request(route + '?kind=work&days=7', { headers: { cookie: 'owner' } })).json();
  assert.equal(filtered.daily.length, 7);
  assert.deepEqual(filtered.totals, { submitted: 1 });
  const buckets = await db.select().from(schema.listingActivity);
  assert.equal(buckets.length, 2);
  assert.deepEqual(Object.keys(buckets[0]!).sort(), ['action', 'companyId', 'day', 'kind', 'listingId', 'title', 'total']);
  const lastPeriod = new Date(report.daily[0].day + 'T12:00:00Z');
  lastPeriod.setUTCDate(lastPeriod.getUTCDate() - 1);
  await db.insert(schema.listingActivity).values({
   kind: 'event', companyId: first!.id, listingId, action: 'view', title: 'Kevadlaat',
   total: 11, day: lastPeriod.toISOString().slice(0, 10),
  });
  const compared = await service.report(owner!.id, first!.id, { days: '30', kind: 'all' });
  assert.equal(compared.previous.views.length, 30);
  assert.equal(compared.previous.views.at(-1), 11);
  assert.deepEqual(compared.previous.totals, { view: 11 });
  assert.deepEqual(compared.totals, report.totals);
  assert.deepEqual(compared.listings, report.listings);
  const profile = { kind: 'company', listingId: first!.id };
  for (const action of ['view', 'website', 'phone', 'email', 'open_work']) {
   assert.equal((await send({ ...profile, action })).status, 204);
  }
  await send({ kind: 'company', listingId: second!.id, action: 'website' });
  assert.equal((await send({ ...profile, action: 'tickets' })).status, 400);
  const profileReport = await (await app.request(route + '?kind=company', { headers: { cookie: 'owner' } })).json();
  assert.deepEqual(profileReport.totals, { view: 1, website: 1, phone: 1, email: 1, open_work: 1 });
  assert.equal(profileReport.listings.length, 1);
  assert.equal(profileReport.listings[0].listingId, first!.id);
  const combined = await service.report(owner!.id, first!.id, { days: '30', kind: 'all' });
  assert.equal(combined.totals.view, 3);
  const adminRoute = '/v1/admin/activity';
  const session = { headers: { cookie: 'owner' } };
  assert.equal((await app.request(adminRoute)).status, 401);
  assert.equal((await app.request(adminRoute, session)).status, 403);
  await db.update(schema.users).set({ role: 'admin' }).where(eq(schema.users.id, owner!.id));
  const adminResponse = await app.request(adminRoute, session);
  assert.equal(adminResponse.status, 200, await adminResponse.clone().text());
  const admin = await adminResponse.json();
  assert.deepEqual(admin.current, { views: 3, clicks: 6, profileViews: 1, websiteClicks: 2, inquiries: 0, applications: 1 });
  assert.equal(admin.previous.views, 11);
  assert.equal(admin.byKind.event.views, 2);
  assert.equal(admin.byKind.work.applications, 1);
  assert.equal(admin.companies.length, 2);
  assert.equal(admin.companies[0].metrics.websiteClicks, 1);
  assert.doesNotMatch(JSON.stringify(admin), /customerId|unrelated@|snapshot/);
  const eventsOnly = await (await app.request(adminRoute + '?days=7&kind=event', session)).json();
  assert.equal(eventsOnly.current.views, 2);
  assert.equal(eventsOnly.current.applications, 0);
  assert.equal(eventsOnly.previous.views, 0);
 } finally {
  await database.close();
 }
});
