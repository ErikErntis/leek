import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import * as schema from '@leek/db/schema';
import { blankEvent, eventActionSchema, eventInstant, eventSubmitSchema, type EventContent } from '@leek/contracts';
import { billingMigration } from '../../../packages/db/src/migrate-billing';
import { createApp, type AuthHandler } from './app';
import { createCompanyService } from './company-service';
import { createEventListings } from './event-listings';

test('event times use Estonia time, handle daylight savings and validate registration requirements',()=>{
 assert.equal(eventInstant('2027-01-10T12:00')?.toISOString(),'2027-01-10T10:00:00.000Z');
 assert.equal(eventInstant('2027-07-10T12:00')?.toISOString(),'2027-07-10T09:00:00.000Z');
 assert.equal(eventInstant('2027-03-28T03:30'),null);
 assert.equal(eventInstant('2027-10-31T03:30')?.toISOString(),'2027-10-31T00:30:00.000Z');
 assert.equal(eventInstant('2027-02-30T12:00'),null);
 const content:EventContent={...blankEvent(),title:'Keraamika töötuba',description:'Õpime koos valmistama keraamilisi kausse.',startsAt:'2090-04-01T12:00',endsAt:'2090-04-01T14:00',municipality:'Keila linn',venue:'Stuudio'};
 assert.equal(eventSubmitSchema.safeParse(content).success,true);
 assert.equal(eventSubmitSchema.safeParse({...content,endsAt:content.startsAt}).success,false);
 assert.equal(eventSubmitSchema.safeParse({...content,participation:'registration'}).success,false);
 for(const externalUrl of ['javascript:alert(1)','http://example.ee','https://user:pass@example.ee'])assert.equal(eventSubmitSchema.safeParse({...content,externalUrl}).success,false);
 assert.equal(eventSubmitSchema.safeParse({...content,participation:'tickets',externalUrl:'https://example.ee/pilet'}).success,true);
 assert.equal(eventActionSchema.safeParse({id:randomUUID(),version:null,action:'draft',content,published:content}).success,false);
});

test('company event portal enforces packages and ownership, saves drafts, submits, withdraws and cancels without losing published data',async()=>{
 const client=new PGlite();
 try{
  for(const name of ['0000_stormy_paibok','0001_flaky_nebula','0002_moaning_zarda'])await client.exec(await readFile(new URL(`../../../packages/db/migrations/${name}.sql`,import.meta.url),'utf8'));
  await client.exec(billingMigration);
  await client.exec(await readFile(new URL('../../../packages/db/migrations/0007_company_events.sql',import.meta.url),'utf8'));
  const db=drizzle(client,{schema}) as unknown as Parameters<typeof createEventListings>[0];
  const [owner,other,editor,admin]=await db.insert(schema.users).values([{name:'Owner',email:'owner@event.test'},{name:'Other',email:'other@event.test'},{name:'Editor',email:'editor@event.test'},{name:'Admin',email:'admin@event.test',role:'admin'}]).returning();
  const [company,otherCompany]=await db.insert(schema.companies).values([
   {name:'Stuudio',slug:'stuudio',registrationCode:'12345678',category:'Teenused',municipality:'Keila linn',website:'',email:'hello@event.test',status:'published',currentSubscription:2,paidUntil:new Date(Date.now()+86400000)},
   {name:'Teine',slug:'teine',registrationCode:'12345679',category:'Teenused',municipality:'Keila linn',website:'',email:'other@event.test',status:'published',currentSubscription:3,paidUntil:new Date(Date.now()+86400000)},
  ]).returning();
  await db.insert(schema.memberships).values([{companyId:company!.id,userId:owner!.id,role:'owner'},{companyId:otherCompany!.id,userId:other!.id,role:'owner'},{companyId:company!.id,userId:editor!.id,role:'editor'}]);
  const auth={api:{getSession:async({headers}:{headers:Headers})=>{const user=headers.get('cookie')==='owner'?owner:headers.get('cookie')==='other'?other:headers.get('cookie')==='editor'?editor:headers.get('cookie')==='admin'?admin:null;return user?{user}:null;}}} as unknown as AuthHandler;
  const events=createEventListings(db);
  const app=createApp({check:async()=>{},readPublic:async()=>({companies:[],jobs:[],offers:[],source:'database'})},['https://web.test'],auth,createCompanyService(db),undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,events);
  const url=`/v1/my/companies/${company!.id}/events`;
  const req=(body?:unknown,cookie='owner',origin='https://web.test',path=url)=>app.request(path,{method:body?'POST':'GET',headers:{cookie,origin,'content-type':'application/json'},body:body?JSON.stringify(body):undefined});
  const queue = '/v1/admin/events';
 const review = (id: string, version: number, decision = 'approve', note = '', user = 'admin') =>
  req({ version, decision, note }, user, 'https://web.test', `/v1/admin/events/${id}/review`);
 const catalog = (query = '') => app.request(`/v1/events${query}`);
 const publicDetail = (id: string) => app.request(`/v1/events/${id}`);
 const okay=async(response:Response)=>{assert.equal(response.status,200,await response.clone().text());return response.json();};
  const id=randomUUID(),draft={id,version:null,action:'draft',content:blankEvent()};
  assert.equal((await req(undefined,'')).status,401);
  assert.equal((await req(undefined,'other')).status,404);
  assert.equal((await req(undefined,'editor')).status,404);
  assert.equal((await req(draft,'owner','https://evil.test')).status,403);
  assert.equal((await req(draft,'other')).status,404);
  const saved=await okay(await req(draft));assert.equal(saved.status,'draft');assert.equal(saved.version,0);
  assert.equal((await req({...draft,version:0,action:'submit'})).status,400);
  for(const currentSubscription of [null,1]){
   await db.update(schema.companies).set({currentSubscription}).where(eq(schema.companies.id,company!.id));
   assert.equal((await req({...draft,version:0})).status,403);
   assert.equal((await okay(await req())).canManage,false);
  }
  await db.update(schema.companies).set({currentSubscription:3,paidUntil:new Date(0)}).where(eq(schema.companies.id,company!.id));
  assert.equal((await req({...draft,version:0})).status,403);
  await db.update(schema.companies).set({currentSubscription:2,paidUntil:new Date(Date.now()+86400000),status:'pending'}).where(eq(schema.companies.id,company!.id));
  assert.equal((await req({...draft,version:0})).status,403);
  await db.update(schema.companies).set({status:'published'}).where(eq(schema.companies.id,company!.id));
  const content:EventContent={...blankEvent(),title:'Keraamika töötuba',description:'Õpime koos valmistama keraamilisi kausse.',startsAt:'2090-04-01T12:00',endsAt:'2090-04-01T14:00',municipality:'Keila linn',venue:'Stuudio',participation:'registration',externalUrl:'https://example.ee/registreeru'};
  const submit={id,version:0,action:'submit',content};
  const submitted=await okay(await req(submit));assert.equal(submitted.status,'pending');assert.equal(submitted.published,null);
  assert.equal((await req(undefined, 'owner', 'https://web.test', queue)).status, 403);
  assert.equal((await req(undefined, '', 'https://web.test', queue)).status, 401);
  const waiting = await okay(await req(undefined, 'admin', 'https://web.test', queue));
  assert.equal(waiting.items[0].listing.id, id);
  assert.deepEqual((await okay(await catalog())).items, []);
  assert.equal((await publicDetail(id)).status, 404);
  assert.equal((await review(id, submitted.version, 'approve', '', 'owner')).status, 403);
  assert.equal((await review(id, submitted.version - 1)).status, 409);
  assert.equal((await req({...draft,version:submitted.version})).status,409);
  assert.equal((await req(submit)).status,409);
  // Package expiry must not prevent withdrawal or cancellation.
  await db.update(schema.companies).set({paidUntil:new Date(0)}).where(eq(schema.companies.id,company!.id));
  assert.equal((await review(id, submitted.version)).status, 403);
  const withdrawn=await okay(await req({id,version:submitted.version,action:'withdraw'}));assert.equal(withdrawn.status,'draft');
  assert.equal((await req({id,version:withdrawn.version,action:'withdraw'})).status,409);
  await db.update(schema.companies).set({paidUntil:new Date(Date.now()+86400000)}).where(eq(schema.companies.id,company!.id));
  const resubmitted = await okay(await req({ ...submit, version: withdrawn.version }));
  const published = await okay(await review(id, resubmitted.version));
  assert.equal(published.status, 'published');
  const [moderated] = await db.select().from(schema.eventListings).where(eq(schema.eventListings.id, id));
  assert.equal(moderated?.reviewedBy, admin!.id);
  assert.ok(moderated?.reviewedAt);
  assert.deepEqual((await okay(await req(undefined, 'admin', 'https://web.test', queue))).items, []);
  assert.equal((await okay(await catalog('?q=KERAAMIKA&municipality=Keila+linn&category=Muu'))).items[0].id, id);
  assert.deepEqual((await okay(await catalog('?category=Sport+ja+liikumine'))).items, []);
  assert.deepEqual((await okay(await catalog('?q=%25'))).items, []);
  assert.equal((await okay(await publicDetail(id))).content.externalUrl, content.externalUrl);
  const edited=await okay(await req({id,version:published.version,action:'draft',content:{...content,title:'Muudetud üritus'}}));
  assert.equal(edited.content.title,'Muudetud üritus');assert.equal(edited.published.title,content.title);
  const pending=await okay(await req({id,version:edited.version,action:'submit',content:edited.content}));
  assert.equal(pending.published.title,content.title);
  assert.equal((await okay(await publicDetail(id))).content.title, content.title);
  assert.equal((await review(id, pending.version, 'reject', 'no')).status, 400);
  const returned = await okay(await review(id, pending.version, 'reject', 'Täpsusta pealkirja.'));
  assert.equal(returned.status, 'returned');
  assert.equal(returned.note, 'Täpsusta pealkirja.');
  assert.equal((await okay(await publicDetail(id))).content.title, content.title);
  const changed = await okay(await req({ ...submit, version: returned.version, content: edited.content }));
  const liveUpdate = await okay(await review(id, changed.version));
  assert.equal((await okay(await catalog())).items[0].content.title, edited.content.title);
  const next = await okay(await req({ ...submit, version: liveUpdate.version, content: edited.content }));
  await db.update(schema.companies).set({paidUntil:new Date(0)}).where(eq(schema.companies.id,company!.id));
  assert.equal((await req({id,version:next.version,action:'cancel',reason:'no'})).status,400);
  const cancelled=await okay(await req({id,version:next.version,action:'cancel',reason:'Korraldaja haigestus.'}));
  assert.equal(cancelled.status,'cancelled');assert.equal(cancelled.cancellationReason,'Korraldaja haigestus.');assert.ok(cancelled.cancelledAt);assert.equal(cancelled.published.title,edited.content.title);
  assert.equal((await req({id,version:cancelled.version,action:'withdraw'})).status,409);
  // Eestvedaja can also create; a competing owner cannot claim an existing UUID.
  const foreign=await req({id,version:null,action:'draft',content},'other','https://web.test',`/v1/my/companies/${otherCompany!.id}/events`);assert.equal(foreign.status,409);
  const employerEvent=await req({id:randomUUID(),version:null,action:'draft',content},'other','https://web.test',`/v1/my/companies/${otherCompany!.id}/events`);assert.equal(employerEvent.status,200);
  const foreignPhoto=randomUUID();await db.insert(schema.companyMedia).values({id:foreignPhoto,companyId:otherCompany!.id,kind:'image',key:'other/image.webp'});
  await db.update(schema.companies).set({paidUntil:new Date(Date.now()+86400000)}).where(eq(schema.companies.id,company!.id));
  assert.equal((await req({id:randomUUID(),version:null,action:'draft',content:{...content,photo:`/api/media/${foreignPhoto}`}})).status,400);
  const photo=randomUUID();await db.insert(schema.companyMedia).values({id:photo,companyId:company!.id,kind:'image',key:'own/image.webp'});
  const concurrentId=randomUUID();const concurrent={id:concurrentId,version:null,action:'draft',content:{...content,photo:`/api/media/${photo}`}};
  const responses=await Promise.all([req(concurrent),req(concurrent)]);assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
  const mine=(await okay(await req())).items.find((e:{id:string})=>e.id===concurrentId);assert.equal(mine.content.photo,`/api/media/${photo}`);
  await client.exec(billingMigration);
  const retained=(await okay(await req())).items.find((e:{id:string})=>e.id===id);assert.equal(retained.cancellationReason,'Korraldaja haigestus.');
  assert.equal((await review(id, next.version)).status, 409);
  assert.deepEqual((await okay(await catalog())).items, []);
  const cancelledPage = await okay(await publicDetail(id));
  assert.equal(cancelledPage.status, 'cancelled');
  assert.equal(cancelledPage.content.externalUrl, '');
  assert.equal(cancelledPage.cancellationReason, undefined);
  const pastId = randomUUID();
  const past = { ...content, startsAt: '2020-11-01T12:00', endsAt: '2020-11-01T14:00' };
  await db.insert(schema.eventListings).values({ id: pastId, companyId: company!.id, content: past, published: past, reviewState: 'approved' });
  assert.deepEqual((await okay(await catalog())).items, []);
  assert.equal((await okay(await publicDetail(pastId))).status, 'ended');
  await db.update(schema.companies).set({ status: 'draft' }).where(eq(schema.companies.id, company!.id));
  assert.equal((await publicDetail(pastId)).status, 404);
 }finally{await client.close();}
});
