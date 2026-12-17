import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHmac} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {drizzle} from 'drizzle-orm/pglite';
import * as schema from '@leek/db/schema';
import { createApp, type AuthHandler } from './app';
import { createCompanyService } from './company-service';
import {createBilling,verifyStripeSignature} from './billing';
import {createPortalTransfer} from './portal-transfer';
import {billingMigration} from '../../../packages/db/src/migrate-billing';

test('package ownership, approval, checkout reuse, verified payment, replay, free switch and SSO expiry',async()=>{
 const client=new PGlite();
 const original={key:process.env.STRIPE_SECRET_KEY,secret:process.env.STRIPE_WEBHOOK_SECRET,portal:process.env.BETTER_AUTH_URL};
 process.env.STRIPE_SECRET_KEY='sk_test_local';process.env.STRIPE_WEBHOOK_SECRET='whsec_test';process.env.BETTER_AUTH_URL='https://web.test';
 try{
  for(const name of ['0000_stormy_paibok.sql','0001_flaky_nebula.sql','0002_moaning_zarda.sql','0004_site_content.sql'])await client.exec(await readFile(new URL(`../../../packages/db/migrations/${name}`,import.meta.url),'utf8'));
  await client.exec(billingMigration);await client.exec(billingMigration);
  const db=drizzle(client,{schema}) as unknown as Parameters<typeof createBilling>[0];
  const [user]=await db.insert(schema.users).values({name:'Owner',email:'owner@test.ee'}).returning();
  const [company]=await db.insert(schema.companies).values({name:'Firma',slug:'firma',registrationCode:'12345678',category:'Teenused',municipality:'Harku vald',email:'firma@test.ee',website:'',requestedPlan:'visibility',preferredSubscription:2,status:'pending'}).returning();
  await db.insert(schema.memberships).values({userId:user!.id,companyId:company!.id,role:'owner'});
  const sessions=new Map<string,{id:string;url:string;status:string;success_url:string}>();let requests=0;
  const quotes: { amount: string | null; name: string | null }[] = [];
  let rejectCheckout: 'parameter' | 'generic' | null = null;
  const transport:typeof fetch=async(url,init)=>{
   const path=String(url).split('/v1/')[1]!;
   if(path==='checkout/sessions'){
    if (rejectCheckout) return Response.json({
     error: rejectCheckout === 'parameter'
      ? { type: 'invalid_request_error', code: 'parameter_invalid_integer', param: 'line_items[0][price_data][unit_amount]', message: 'customer@example.test' }
      : { type: 'invalid_request_error', message: 'No compatible payment method. See https://example.test/payment?token=private for acct_Test123.\nEmail customer@example.test.' },
    }, { status: 400, headers: { 'Request-Id': 'req_Test123' } });
    const body = new URLSearchParams(String(init?.body));
    assert.equal([...body.keys()].some(key => key.startsWith('payment_method_types') || key.startsWith('automatic_payment_methods')), false);
    quotes.push({ amount: body.get('line_items[0][price_data][unit_amount]'), name: body.get('line_items[0][price_data][product_data][name]') });assert.ok(body.get('success_url')?.startsWith('https://web.test/portaal/pakett?'));assert.ok(body.get('cancel_url')?.startsWith('https://web.test/portaal/pakett?'));
    const id=`cs_test_${++requests}`;const session={id,url:`https://checkout.stripe.com/c/pay/${id}`,status:'open',success_url:body.get('success_url')!};sessions.set(id,session);return Response.json(session);
   }
   const id=path.split('/')[2]!;const session=sessions.get(id)!;if(path.endsWith('/expire'))session.status='expired';return Response.json(session);
  };
  const billing=createBilling(db,transport);const id=company!.id;const uid=user!.id;
  assert.equal((await billing.overview(uid)).companies[0]!.currentSubscription,null);assert.equal((await billing.overview(uid)).companies[0]!.preferredSubscription,2);
  await assert.rejects(billing.checkout(uid,id),/kinnitamist/);
  await client.query("UPDATE companies SET status='published' WHERE id=$1",[id]);
  await assert.rejects(billing.checkout('00000000-0000-4000-8000-000000000000',id),/ei leitud/);
  rejectCheckout = 'parameter';
  await assert.rejects(billing.checkout(uid, id), {
   message: 'Stripe request failed: 400 (checkout.create) invalid_request_error parameter_invalid_integer line_items[0][price_data][unit_amount] req_Test123',
  });
  rejectCheckout = 'generic';
  await assert.rejects(billing.checkout(uid, id), {
   message: 'Stripe request failed: 400 (checkout.create) invalid_request_error req_Test123 — No compatible payment method. See [URL] for [Stripe value]. Email [email]',
  });
  assert.equal((await db.select().from(schema.billingCheckouts)).length, 0);
  rejectCheckout = null;
  const checkout=await billing.checkout(uid,id);assert.match(checkout.url,/checkout.stripe.com/);assert.equal((await billing.overview(uid)).companies[0]!.plan,'free');
  assert.deepEqual(await billing.checkout(uid,id),checkout);assert.equal(requests,1);
  await billing.choose(uid,id,'free');assert.equal(sessions.get('cs_test_1')!.status,'expired');assert.equal((await billing.overview(uid)).companies[0]!.requestedPlan,'free');assert.equal((await billing.overview(uid)).companies[0]!.currentSubscription,1);assert.equal((await billing.overview(uid)).companies[0]!.preferredSubscription,2);await client.exec(billingMigration);assert.equal((await billing.overview(uid)).companies[0]!.currentSubscription,1);assert.equal((await billing.overview(uid)).companies[0]!.preferredSubscription,2);
  await assert.rejects(billing.checkout(uid,id),/Tasuta/);
  await billing.choose(uid,id,'visibility');await client.query('UPDATE companies SET preferred_subscription=1 WHERE id=$1',[id]);await assert.rejects(billing.checkout(uid,id,'employer'),/muutunud/);await billing.checkout(uid,id,'visibility');
  const [record]=await db.select().from(schema.billingCheckouts).where((await import('drizzle-orm')).eq(schema.billingCheckouts.stripeSessionId,'cs_test_2'));
  const event={type:'checkout.session.completed',data:{object:{id:'cs_test_2',payment_status:'paid',amount_total:5000,currency:'eur',client_reference_id:record!.id}}};
  await assert.rejects(billing.webhook({...event,data:{object:{...event.data.object,amount_total:1}}}),/mismatch/);
  await billing.webhook({...event,data:{object:{...event.data.object,payment_status:'unpaid'}}});assert.equal((await billing.overview(uid)).companies[0]!.plan,'free');
  await billing.webhook(event);const activated=(await billing.overview(uid)).companies[0]!;assert.equal(activated.plan,'visibility');assert.equal(activated.currentSubscription,2);assert.equal(activated.preferredSubscription,1);
  await billing.webhook(event);assert.equal((await billing.overview(uid)).companies[0]!.paidUntil,activated.paidUntil);
  await assert.rejects(billing.choose(uid,id,'free'),/Aktiivse/);
  await client.query("UPDATE companies SET paid_until=now()-interval '1 second' WHERE id=$1",[id]);assert.equal((await billing.overview(uid)).companies[0]!.plan,'free');
  await billing.checkout(uid,id);const stale=sessions.get('cs_test_3')!;stale.success_url='https://retired-portal.test/pakett';await billing.checkout(uid,id);assert.equal(stale.status,'expired');assert.equal(requests,4);
  const [admin] = await db.insert(schema.users).values({ name: 'Admin', email: 'admin@test.ee', role: 'admin' }).returning();
  const auth = {
   api: { getSession: async ({ headers }: { headers: Headers }) => {
    const userForRequest = headers.get('cookie') === 'admin' ? admin : headers.get('cookie') === 'owner' ? user : null;
    return userForRequest ? { user: userForRequest } : null;
   } },
  } as unknown as AuthHandler;
  const origin = 'https://admin.test';
  const app = createApp(
   { check: async () => {}, readPublic: async () => ({ companies: [], jobs: [], offers: [], source: 'database' }) },
   [origin], auth, createCompanyService(db), billing,
  );
  const defaults = await billing.packageSettings();
  assert.equal(defaults.version, 0);
  const plans = { ...defaults.plans, visibility: { ...defaults.plans.visibility, amount: 6490, name: 'Kasvupakett' } };
  const save = (body: unknown, cookie = 'admin') => app.request('/v1/admin/packages', {
   method: 'POST', headers: { cookie, origin, 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  assert.equal((await app.request('/v1/admin/packages')).status, 401);
  assert.equal((await save({ version: 0, plans }, 'owner')).status, 403);
  assert.equal((await save({ version: 0, plans: { ...plans, free: { ...plans.free, amount: 100 } } })).status, 400);
  const saves = await Promise.all([save({ version: 0, plans }), save({ version: 0, plans })]);
  assert.deepEqual(saves.map(response => response.status).sort(), [200, 409]);
  assert.deepEqual(await (await app.request('/v1/packages')).json(), { version: 1, plans });
  assert.equal((await billing.overview(uid)).plans.find(plan => plan.id === 'visibility')?.amount, 6490);
  await assert.rejects(billing.checkout(uid, id, 'visibility', 5000), /hind on muutunud/);
  assert.equal(sessions.get('cs_test_4')!.status, 'open');
  const updated = await billing.checkout(uid, id, 'visibility', 6490);
  assert.match(updated.url, /cs_test_5/);
  assert.equal(sessions.get('cs_test_4')!.status, 'expired');
  assert.deepEqual(quotes[0], { amount: '5000', name: 'Loode24 Edendaja – 1 aasta' });
  assert.deepEqual(quotes[4], { amount: '6490', name: 'Loode24 Kasvupakett – 1 aasta' });
  const revised = { ...plans, visibility: { ...plans.visibility, amount: 6990 } };
  assert.equal((await save({ version: 1, plans: revised })).status, 200);
  assert.equal((await billing.packageSettings()).version, 2);
  const [quotedCheckout] = await db.select().from(schema.billingCheckouts)
   .where((await import('drizzle-orm')).eq(schema.billingCheckouts.stripeSessionId, 'cs_test_5'));
  const deferredSession = { id: 'cs_test_5', amount_total: 6490, currency: 'eur', client_reference_id: quotedCheckout!.id };
  await billing.webhook({ type: 'checkout.session.completed', data: { object: { ...deferredSession, payment_status: 'unpaid' } } });
  assert.equal((await billing.overview(uid)).companies[0]!.plan, 'free');
  await billing.webhook({ type: 'checkout.session.async_payment_succeeded', data: { object: { ...deferredSession, payment_status: 'paid' } } });
  assert.equal((await billing.overview(uid)).companies[0]!.plan, 'visibility');
  const assignmentPath = `/v1/admin/companies/${id}`;
  const readAssignment = async () => {
   const { plan, requestedPlan, paidUntil } = await (await app.request(assignmentPath, { headers: { cookie: 'admin' } })).json();
   return { plan, requestedPlan, paidUntil };
  };
  const assign = (expected: Awaited<ReturnType<typeof readAssignment>>, plan: string, paidUntil: string | null, cookie = 'admin') =>
   app.request(`${assignmentPath}/plan`, {
    method: 'POST', headers: { cookie, origin, 'content-type': 'application/json' },
    body: JSON.stringify({ expected, plan, paidUntil }),
   });
  const paidAssignment = await readAssignment();
  const expiry = new Date(Date.now() + 90 * 86400000).toISOString();
  assert.equal((await assign(paidAssignment, 'employer', expiry, '')).status, 401);
  assert.equal((await assign(paidAssignment, 'employer', expiry, 'owner')).status, 403);
  assert.equal((await assign(paidAssignment, 'employer', null)).status, 400);
  assert.equal((await assign(paidAssignment, 'employer', new Date(0).toISOString())).status, 400);
  assert.equal((await assign(paidAssignment, 'employer', expiry)).status, 200);
  const upgraded = await readAssignment();
  assert.deepEqual(upgraded, { plan: 'employer', requestedPlan: 'employer', paidUntil: expiry });
  assert.equal((await billing.overview(uid)).companies[0]!.currentSubscription, 3);
  assert.equal((await db.select().from(schema.companies))[0]!.featured, true);
  assert.equal((await assign(paidAssignment, 'free', null)).status, 409);
  assert.equal((await assign(upgraded, 'free', null)).status, 200);
  assert.deepEqual(await readAssignment(), { plan: 'free', requestedPlan: 'free', paidUntil: null });
  assert.equal((await billing.overview(uid)).companies[0]!.currentSubscription, 1);
  assert.equal((await db.select().from(schema.companies))[0]!.featured, false);
  assert.equal(requests, 5);

  await client.query("UPDATE companies SET status='pending' WHERE id=$1", [id]);
  assert.equal((await assign(await readAssignment(), 'employer', expiry)).status, 409);
  await client.query("UPDATE companies SET status='published' WHERE id=$1", [id]);
  await billing.choose(uid, id, 'visibility');
  await billing.checkout(uid, id, 'visibility');
  assert.equal((await assign(await readAssignment(), 'employer', expiry)).status, 200);
  assert.equal(sessions.get('cs_test_6')!.status, 'expired');
  assert.equal((await readAssignment()).plan, 'employer');

  assert.equal((await assign(await readAssignment(), 'free', null)).status, 200);
  await billing.choose(uid, id, 'visibility');
  await billing.checkout(uid, id, 'visibility');
  const [settled] = await db.select().from(schema.billingCheckouts)
   .where((await import('drizzle-orm')).eq(schema.billingCheckouts.stripeSessionId, 'cs_test_7'));
  Object.assign(sessions.get('cs_test_7')!, {
   status: 'complete', payment_status: 'paid', amount_total: settled!.amount,
   currency: 'eur', client_reference_id: settled!.id,
  });
  assert.equal((await assign(await readAssignment(), 'employer', expiry)).status, 409);
  assert.equal((await readAssignment()).plan, 'visibility');
  const paid = await db.select().from(schema.billingCheckouts)
   .where((await import('drizzle-orm')).eq(schema.billingCheckouts.status, 'paid'));
  assert.equal(paid.length, 3);
  const transfer=createPortalTransfer(db);const {code}=await transfer.issue('__Secure-leek.session_token=signed; other=secret');assert.match(code,/^[a-f0-9]{64}$/);assert.equal(await transfer.redeem(code),'__Secure-leek.session_token=signed');assert.equal(await transfer.redeem(code),undefined);
  const expired=await transfer.issue('leek.session_token=signed');await client.exec("UPDATE portal_tickets SET expires_at=now()-interval '1 second'");assert.equal(await transfer.redeem(expired.code),undefined);
  const raw=JSON.stringify(event);const timestamp=Math.floor(Date.now()/1000);const signature=createHmac('sha256','secret').update(`${timestamp}.${raw}`).digest('hex');
  assert.equal(verifyStripeSignature(raw,`t=${timestamp},v1=${signature}`,'secret'),true);assert.equal(verifyStripeSignature(raw+'x',`t=${timestamp},v1=${signature}`,'secret'),false);assert.equal(verifyStripeSignature(raw,`t=${timestamp},v1=${signature}`,'secret',Date.now()+400000),false);
 }finally{await client.close();for(const [key,value]of Object.entries({STRIPE_SECRET_KEY:original.key,STRIPE_WEBHOOK_SECRET:original.secret,BETTER_AUTH_URL:original.portal})){if(value===undefined)delete process.env[key];else process.env[key]=value;}}
});

test('subscription migration preserves paid accounts and backfills preferences only once', async () => {
 const client = new PGlite();
 try {
  for (const name of ['0000_stormy_paibok.sql', '0001_flaky_nebula.sql', '0002_moaning_zarda.sql']) await client.exec(await readFile(new URL(`../../../packages/db/migrations/${name}`, import.meta.url), 'utf8'));
  // Legacy installations already had paid_until before subscription migration.
  await client.exec('ALTER TABLE companies ADD COLUMN paid_until timestamptz');
  await client.exec(`INSERT INTO companies (name,slug,registration_code,category,municipality,email,website,requested_plan,plan,status,paid_until) VALUES
   ('Paid','paid','98765431','Teenused','Harku vald','paid@test.ee','','visibility','visibility','published',now()+interval '1 year'),
   ('Waiting','waiting','98765432','Teenused','Harku vald','waiting@test.ee','','employer','free','published',null),
   ('Free','free','98765433','Teenused','Harku vald','free@test.ee','','free','free','published',null)`);
  await client.exec(billingMigration);
  const rows = (await client.query<{slug:string;preferred_subscription:number;current_subscription:number|null}>('SELECT slug,preferred_subscription,current_subscription FROM companies ORDER BY slug')).rows;
  assert.deepEqual(rows.map(row => [row.slug,row.preferred_subscription,row.current_subscription]), [['free',1,null],['paid',2,2],['waiting',3,null]]);
  await client.exec("UPDATE companies SET current_subscription=1 WHERE slug='waiting'");
  await client.exec(billingMigration);
  const [after] = (await client.query<{preferred_subscription:number;current_subscription:number}>('SELECT preferred_subscription,current_subscription FROM companies WHERE slug=\'waiting\'')).rows;
  assert.equal(after!.preferred_subscription,3); assert.equal(after!.current_subscription,1);
  await assert.rejects(client.exec("UPDATE companies SET current_subscription=0 WHERE slug='free'"));
 } finally { await client.close(); }
});

test('paid checkouts recover without webhooks, remain idempotent and never charge again', async () => {
 const client = new PGlite();
 const original = { STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET, BETTER_AUTH_URL: process.env.BETTER_AUTH_URL };
 Object.assign(process.env, { STRIPE_SECRET_KEY: 'sk_test_local', STRIPE_WEBHOOK_SECRET: 'whsec_test', BETTER_AUTH_URL: 'https://web.test' });
 try {
  for (const name of ['0000_stormy_paibok.sql','0001_flaky_nebula.sql','0002_moaning_zarda.sql','0004_site_content.sql']) await client.exec(await readFile(new URL(`../../../packages/db/migrations/${name}`, import.meta.url), 'utf8'));
  await client.exec(billingMigration);
  const db = drizzle(client, { schema }) as unknown as Parameters<typeof createBilling>[0];
  const [user] = await db.insert(schema.users).values({ name: 'Owner', email: 'recovery@test.ee' }).returning();
  const [stranger] = await db.insert(schema.users).values({ name: 'Other', email: 'stranger@test.ee' }).returning();
  type Session = { id: string; url: string; status: string; success_url: string; payment_status: string; amount_total: number; currency: string; client_reference_id: string };
  const sessions = new Map<string, Session>();
  let created = 0, reads = 0, offline = false;
  const transport: typeof fetch = async (url, init) => {
   const path = String(url).split('/v1/')[1]!;
   if (offline) return new Response('', { status: 503 });
   if (path === 'checkout/sessions') {
    const body = new URLSearchParams(String(init?.body));
    const id = `cs_recovery_${++created}`;
    const session: Session = { id, url: `https://checkout.stripe.com/c/pay/${id}`, status: 'open', success_url: body.get('success_url')!, payment_status: 'unpaid', amount_total: Number(body.get('line_items[0][price_data][unit_amount]')), currency: 'eur', client_reference_id: body.get('client_reference_id')! };
    sessions.set(id, session);
    return Response.json(session);
   }
   reads++;
   const session = sessions.get(path.split('/')[2]!)!;
   if (path.endsWith('/expire')) session.status = 'expired';
   return Response.json(session);
  };
  const billing = createBilling(db, transport);
  async function checkout(slug: string) {
   const [company] = await db.insert(schema.companies).values({ name: slug, slug, registrationCode: String(12345000 + created), category: 'Teenused', municipality: 'Harku vald', email: `${slug}@test.ee`, website: '', requestedPlan: 'employer', status: 'published' }).returning();
   await db.insert(schema.memberships).values({ userId: user!.id, companyId: company!.id, role: 'owner' });
   await billing.checkout(user!.id, company!.id, 'employer');
   return { id: company!.id, session: sessions.get(`cs_recovery_${created}`)! };
  }
  const first = await checkout('overview-recovery');
  // The success query alone cannot activate an unpaid or still processing payment.
  first.session.status = 'complete';
  assert.equal((await billing.overview(user!.id)).companies[0]!.plan, 'free');
  await assert.rejects(billing.checkout(user!.id, first.id), /töötlemisel/);
  await assert.rejects(billing.choose(user!.id, first.id, 'free'), /töötlemisel/);
  const before = reads;
  assert.deepEqual((await billing.overview(stranger!.id)).companies, []);
  assert.equal(reads, before);
  await assert.rejects(billing.checkout(stranger!.id, first.id), /ei leitud/);
  first.session.payment_status = 'paid';
  first.session.currency = 'usd';
  let state = (await billing.overview(user!.id)).companies[0]!;
  assert.equal(state.plan, 'free'); assert.equal(state.paymentCheckFailed, true);
  first.session.currency = 'eur';
  offline = true;
  state = (await billing.overview(user!.id)).companies[0]!;
  assert.equal(state.plan, 'free'); assert.equal(state.paymentCheckFailed, true);
  offline = false;
  state = (await billing.overview(user!.id)).companies[0]!;
  assert.equal(state.plan, 'employer'); assert.equal(state.currentSubscription, 3); assert.equal(state.paymentCheckFailed, false);
  const until = state.paidUntil;
  assert.ok(until && new Date(until).getTime() > Date.now() + 364 * 86400000);
  assert.equal((await db.select().from(schema.companies))[0]!.featured, true);
  await billing.webhook({ type: 'checkout.session.completed', data: { object: first.session } });
  await billing.webhook({ type: 'checkout.session.async_payment_succeeded', data: { object: first.session } });
  assert.equal((await billing.overview(user!.id)).companies[0]!.paidUntil, until);
  assert.equal((await billing.checkout(user!.id, first.id)).activated, true);
  assert.equal((await billing.choose(user!.id, first.id, 'employer')).activated, true);
  assert.equal(created, 1);
  // Recovery must also commit when a user attempts a free switch after paying.
  const second = await checkout('free-switch-recovery');
  Object.assign(second.session, { status: 'complete', payment_status: 'paid' });
  assert.equal((await billing.choose(user!.id, second.id, 'free')).activated, true);
  state = (await billing.overview(user!.id)).companies.find(c => c.id === second.id)!;
  assert.equal(state.plan, 'employer'); assert.equal(state.requestedPlan, 'employer');
  // A repeated checkout attempt recognizes payment rather than creating a charge.
  const third = await checkout('checkout-recovery');
  Object.assign(third.session, { status: 'complete', payment_status: 'paid' });
  const recovered = await billing.checkout(user!.id, third.id);
  assert.equal(recovered.activated, true);
  assert.equal(recovered.url, `https://web.test/portaal/pakett?company=${third.id}&payment=success`);
  assert.equal(created, 3);
  assert.equal((await billing.overview(user!.id)).companies.find(c => c.id === third.id)!.plan, 'employer');
 } finally {
  await client.close();
  for (const [key, value] of Object.entries(original)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
 }
});
