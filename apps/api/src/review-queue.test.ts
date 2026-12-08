import { eq } from 'drizzle-orm';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from '@leek/db/schema';
import { blankEvent, type ReviewItem } from '@leek/contracts';
import { billingMigration } from '../../../packages/db/src/migrate-billing';
import { createApp, type AuthHandler } from './app';
import { createCompanyService } from './company-service';


test('admin review queue combines pending content in chronological order', async () => {
 const database = new PGlite();
 try {
  for (const name of ['0000_stormy_paibok', '0001_flaky_nebula', '0002_moaning_zarda', '0003_product_categories', '0004_site_content']) {
   await database.exec(await readFile(new URL(`../../../packages/db/migrations/${name}.sql`, import.meta.url), 'utf8'));
  }
  await database.exec(billingMigration);
  await database.exec(await readFile(new URL('../../../packages/db/migrations/0008_listing_activity.sql', import.meta.url), 'utf8'));
  await database.exec(await readFile(new URL('../../../packages/db/migrations/0009_company_activity.sql', import.meta.url), 'utf8'));
  const db = drizzle(database, { schema }) as unknown as Parameters<typeof createCompanyService>[0];
  const [admin] = await db.insert(schema.users).values({ name: 'Admin', email: 'admin@queue.test', role: 'admin' }).returning();
  const [company] = await db.insert(schema.companies).values({
   name: 'Test', slug: 'test', registrationCode: '12345678', category: 'Teenused', municipality: 'Keila linn',
   website: '', email: 'test@queue.test', status: 'pending', createdAt: new Date('2026-01-01'),
  }).returning();
  const companyId = company!.id;
  await database.query("INSERT INTO company_profile_revisions (company_id,content,created_at) VALUES ($1,'{}','2026-01-02')", [companyId]);
  await database.query("INSERT INTO service_listings (id,company_id,content,status,updated_at) VALUES ($1,$2,$3,'pending','2026-01-03')",
   [randomUUID(), companyId, JSON.stringify({ title: 'Teenus' })]);
  await db.insert(schema.jobs).values({
   companyId, title: 'Töö', municipality: 'Keila linn', type: 'Täistööaeg', description: '', slug: 'too',
   expiresAt: new Date('2090-01-01'), status: 'pending', updatedAt: new Date('2026-01-04'),
  });
  const event = { companyId, content: { ...blankEvent(), title: 'Laat' }, reviewState: 'pending' as const, submittedAt: new Date('2026-01-05') };
  await db.insert(schema.eventListings).values([
   { ...event, id: randomUUID() }, { ...event, id: randomUUID(), cancelledAt: new Date() },
  ]);
  const auth = { api: { getSession: async ({ headers }: { headers: Headers }) =>
   headers.get('cookie') === 'admin' ? { user: admin } : { user: { id: randomUUID() } } } } as unknown as AuthHandler;
  const service = createCompanyService(db);
  const app = createApp({ check: async () => {}, readPublic: async () => ({ companies: [], jobs: [], offers: [], source: 'database' }) }, [], auth, service);
  const path = '/v1/admin/reviews';
  assert.equal((await app.request(path)).status, 403);
  const response = await app.request(path, { headers: { cookie: 'admin' } });
  assert.equal(response.status, 200, await response.clone().text());
  const items: ReviewItem[] = await response.json();
  assert.deepEqual(items.map(item => item.kind), ['company','profile','service','work','event']);
  assert.equal(items[4]!.title, 'Laat');
  await db.update(schema.jobs).set({ status: 'closed' }).where(eq(schema.jobs.companyId, companyId));
  assert.equal((await service.reviewQueue()).length, 4);
 } finally {
  await database.close();
 }
});
