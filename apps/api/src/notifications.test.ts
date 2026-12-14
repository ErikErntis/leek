import { eq } from 'drizzle-orm';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from '@leek/db/schema';
import { type PortalNotification } from '@leek/contracts';
import { billingMigration } from '../../../packages/db/src/migrate-billing';
import { createApp, type AuthHandler } from './app';
import { createBilling } from './billing';
import { createCompanyService } from './company-service';


test('notifications respect ownership, individual reads, pending reviews and expirations', async () => {
 const database = new PGlite();
 try {
  for (const name of ['0000_stormy_paibok', '0001_flaky_nebula', '0002_moaning_zarda', '0003_product_categories', '0004_site_content']) {
   await database.exec(await readFile(new URL(`../../../packages/db/migrations/${name}.sql`, import.meta.url), 'utf8'));
  }
  for (const name of ['0005_company_work', '0006_public_work', '0007_company_events']) {
   await database.exec(await readFile(new URL(`../../../packages/db/migrations/${name}.sql`, import.meta.url), 'utf8'));
  }
  await database.exec(await readFile(new URL('../../../packages/db/migrations/0008_listing_activity.sql', import.meta.url), 'utf8'));
  await database.exec(await readFile(new URL('../../../packages/db/migrations/0009_company_activity.sql', import.meta.url), 'utf8'));
  await database.exec(billingMigration);
  const db = drizzle(database, { schema }) as unknown as Parameters<typeof createCompanyService>[0];
  await database.exec(await readFile(new URL('../../../packages/db/migrations/0010_notifications.sql', import.meta.url), 'utf8'));
  const [owner, other, admin] = await db.insert(schema.users).values([
   { name: 'Owner', email: 'owner@notice.test' }, { name: 'Other', email: 'other@notice.test' },
   { name: 'Admin', email: 'admin@notice.test', role: 'admin' },
  ]).returning();
  const [company] = await db.insert(schema.companies).values({
   name: 'Firma', slug: 'firma', registrationCode: '12345678', category: 'Teenused', municipality: 'Keila linn',
   website: '', email: 'test@notice.test', status: 'pending',
  }).returning();
  const companyId = company!.id;
  await db.insert(schema.memberships).values({ companyId, userId: owner!.id, role: 'owner' });
  const auth = { api: { getSession: async ({ headers }: { headers: Headers }) => {
   const user = [owner, other, admin].find(row => row!.id === headers.get('cookie'));
   return user ? { user } : null;
  } } } as unknown as AuthHandler;
  const service = createCompanyService(db);
  const origin = 'https://leek.test';
  const app = createApp({ check: async () => {}, readPublic: async () => ({ companies: [], jobs: [], offers: [], source: 'database' }) }, [origin], auth, service);
  const path = '/v1/my/notifications', adminPath = '/v1/admin/notifications';
  const request = (cookie: string, url = path, ids?: string[]) => app.request(url, {
   headers: { cookie, origin, 'content-type': 'application/json' }, method: ids ? 'POST' : 'GET', body: ids ? JSON.stringify({ ids }) : undefined,
  });
  assert.equal((await request('')).status, 401);
  assert.equal((await request(owner!.id, adminPath)).status, 403);
  const pending: PortalNotification[] = await (await request(admin!.id, adminPath)).json();
  assert.equal(pending.length, 1);
  assert.equal((await (await request(admin!.id, adminPath, [pending[0]!.id])).json())[0].read, true);
  await service.review(admin!.id, companyId, 'approve', '');
  assert.deepEqual(await (await request(admin!.id, adminPath)).json(), []);
  const inquiryId = randomUUID();
  await db.insert(schema.inquiries).values({ id: inquiryId, customerId: other!.id, companyId, kind: 'work_application',
   snapshot: { listingId: randomUUID(), title: 'Tisler', quantity: 1, optionTitle: null, priceCents: null } });
  await db.insert(schema.inquiryMessages).values([
   { id: inquiryId, inquiryId, side: 'customer', body: 'private' },
   { id: randomUUID(), inquiryId, side: 'company', body: 'private' },
   { id: randomUUID(), inquiryId, side: 'customer', body: 'private' },
  ]);
  await db.update(schema.companies).set({ currentSubscription: 2, paidUntil: new Date(Date.now()+86400000) }).where(eq(schema.companies.id, companyId));
  const feed: PortalNotification[] = await (await request(owner!.id)).json();
  assert.equal(feed.length, 4);
  assert.ok(feed.some(item => item.title === 'Uus kandideerimine'));
  assert.ok(feed.some(item => item.title === 'Uus sõnum'));
  assert.doesNotMatch(JSON.stringify(feed), /private/);
  const ids = feed.map(item => item.id);
  assert.deepEqual(await (await request(other!.id, path, ids)).json(), []);
  await request(owner!.id, path, ids);
  await request(owner!.id, path, ids);
  await db.insert(schema.memberships).values({ companyId, userId: other!.id, role: 'owner' });
  assert.ok((await service.notifications(owner!.id, false)).every(item => item.read));
  assert.ok((await service.notifications(other!.id, false)).every(item => !item.read));
  await db.update(schema.companies).set({ paidUntil: new Date(Date.now()+30*86400000) }).where(eq(schema.companies.id, companyId));
  assert.equal((await service.notifications(owner!.id, false)).length, 3);
  const [checkout] = await db.insert(schema.billingCheckouts).values({ companyId, amount: 5000, plan: 'visibility' }).returning();
  const billing = createBilling(db);
  const event = { id: 'evt_failed', type: 'payment_intent.payment_failed', data: { object: {
   id: 'pi_test', metadata: { leekCheckoutId: checkout!.id },
  } } };
  await billing.webhook(event);
  await billing.webhook(event);
  const afterRetry = await service.notifications(owner!.id, false);
  assert.equal(afterRetry.filter(item => item.title === 'Makse ebaõnnestus').length, 1);
  assert.equal((await db.select().from(schema.billingCheckouts))[0]!.status, 'pending');
 } finally {
  await database.close();
 }
});
