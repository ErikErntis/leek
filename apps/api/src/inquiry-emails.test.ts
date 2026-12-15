import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import * as schema from '@leek/db/schema';
import { billingMigration } from '../../../packages/db/src/migrate-billing';
import { sendBrevoEmail, type BrevoEmail } from './brevo-email';
import { createInquiryEmailWorker } from './inquiry-emails';

test('inquiry mail queues new messages, keeps private content in the portal and retries with a stable key', async () => {
  const client = new PGlite();
  try {
    const directory = new URL('../../../packages/db/migrations/', import.meta.url);
    const migrations = (await readdir(directory)).filter(name => name.endsWith('.sql')).sort();
    for (const file of migrations.filter(name => !name.startsWith('0012_'))) {
      if (file.startsWith('0010_')) await client.exec(billingMigration);
      await client.exec(await readFile(new URL(file, directory), 'utf8'));
    }
    const db = drizzle(client, { schema }) as unknown as Parameters<typeof createInquiryEmailWorker>[0];
    const [owner, formerOwner, editor, customer] = await db.insert(schema.users)
      .values(['owner', 'former', 'editor', 'customer'].map(name => ({ name, email: name + '@loode24.test' }))).returning();
    assert.ok(owner && formerOwner && editor && customer);

    const [company] = await db.insert(schema.companies).values({
      slug: 'test', name: 'Testettevõte', registrationCode: '12345678', category: 'Teenused',
      municipality: 'Keila linn', email: 'public@loode24.test', website: '', status: 'published',
    }).returning();
    assert.ok(company);
    await db.insert(schema.memberships).values([
      { companyId: company.id, userId: owner.id, role: 'owner' },
      { companyId: company.id, userId: formerOwner.id, role: 'owner' },
      { companyId: company.id, userId: editor.id, role: 'editor' },
    ]);

    async function inquiry(kind: 'product' | 'work_application') {
      const id = randomUUID();
      await db.transaction(async tx => {
        await tx.insert(schema.inquiries).values({
          id, kind, companyId: company!.id, customerId: customer!.id,
          snapshot: { listingId: randomUUID(), title: 'Privaatne töö', quantity: 1, optionTitle: null, priceCents: null },
        });
        await tx.insert(schema.inquiryMessages).values({ id, inquiryId: id, side: 'customer', body: 'Privaatne sisu' });
      });
      return id;
    }

    await inquiry('product');
    await client.exec(await readFile(new URL('0012_inquiry_email_queue.sql', directory), 'utf8'));
    const queue = schema.inquiryEmailQueue;
    assert.equal((await db.select().from(queue)).length, 0);

    const productId = await inquiry('product');
    await db.insert(schema.inquiryMessages).values({
      id: productId, inquiryId: productId, side: 'customer', body: 'Privaatne sisu',
    }).onConflictDoNothing();
    const applicationId = await inquiry('work_application');
    const replyId = randomUUID();
    await db.insert(schema.inquiryMessages).values([
      { id: replyId, inquiryId: applicationId, side: 'company', body: 'Salajane vastus' },
      { id: randomUUID(), inquiryId: applicationId, side: 'company', body: 'Järgmine vastus' },
      { id: randomUUID(), inquiryId: productId, side: 'customer', body: 'Lisaküsimus' },
    ]);
    const queued = await db.select().from(queue);
    assert.equal(queued.length, 5);
    assert.equal(queued.filter(row => row.recipientId === editor.id).length, 0);
    assert.equal(queued.filter(row => row.recipientId === customer.id).length, 1);
    await db.delete(schema.memberships).where(eq(schema.memberships.userId, formerOwner.id));

    const deliveries: BrevoEmail[] = [];
    const worker = createInquiryEmailWorker(db, 'https://loode24.ee', async mail => {
      const firstTry = !deliveries.some(item => item.idempotencyKey === mail.idempotencyKey);
      deliveries.push(mail);
      if (firstTry && mail.subject.endsWith('ettevõte vastas sulle')) return { ok: false, status: 503 };
      return { ok: true, status: 201 };
    });

    await Promise.all([worker.run(), worker.run()]);
    assert.equal(deliveries.length, 3);
    assert.equal(deliveries.filter(item => item.email === owner.email).length, 2);
    const companyMail = deliveries.find(item => item.subject.endsWith('uus kandideerimine'));
    assert.ok(companyMail);
    const ownerLink = new URL(companyMail.textContent.split('\n').at(-1)!);
    assert.equal(ownerLink.pathname, '/logi-sisse');
    assert.equal(ownerLink.searchParams.get('next'), `/portaal/paringud/${applicationId}?company=${company.id}`);
    const replyMail = deliveries.find(item => item.email === customer.email);
    assert.ok(replyMail?.textContent.includes(`https://loode24.ee/minu-paringud/${applicationId}`));
    assert.doesNotMatch(JSON.stringify(deliveries), /privaatne|salajane/i);

    const [retry] = await db.select().from(queue).where(eq(queue.messageId, replyId));
    assert.ok(retry);
    assert.equal(retry.state, 'pending');
    assert.equal(retry.attempts, 1);
    await db.update(queue).set({ availableAt: new Date() }).where(eq(queue.id, retry.id));
    await worker.run();
    await worker.run();
    assert.equal(deliveries.length, 4);
    assert.equal(deliveries.at(-1)?.idempotencyKey, replyMail?.idempotencyKey);
    const states = (await db.select().from(queue)).map(row => row.state).sort();
    assert.deepEqual(states, ['failed', 'failed', 'sent', 'sent', 'sent']);
  } finally {
    await client.close();
  }
});

test('Brevo receives the queue key and a duplicate acknowledgement completes the retry', async t => {
  const key = randomUUID();
  const fetchMock = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://api.brevo.com/v3/smtp/email');
    assert.equal(new Headers(init.headers).get('api-key'), 'local-test-key');
    const body = JSON.parse(String(init.body));
    assert.equal(body.headers.idempotencyKey, key);
    assert.equal(body.sender.email, 'no-reply@loode24.ee');
    assert.equal(body.to[0].email, 'recipient@loode24.test');
    return Response.json({ code: 'duplicate_parameter' }, { status: 400 });
  });
  const result = await sendBrevoEmail('local-test-key', {
    email: 'recipient@loode24.test', subject: 'Teavitus', textContent: 'Vaata vestlust', idempotencyKey: key,
  });
  assert.equal(result.ok, true);
  assert.equal(fetchMock.mock.callCount(), 1);
});
