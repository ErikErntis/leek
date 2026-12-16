import type { createListingActivity } from './listing-activity';
import { activityEventSchema } from '@leek/contracts';
import type { createEventListings } from './event-listings';
import type { createWorkListings } from './work-listings';
import type { createSiteContent } from './site-content';
import { defaultPackageSettings, defaultSiteContent, defaultSiteTheme } from '@leek/contracts';
import type { createInquiries } from './inquiries';
import type { createProductListings } from './product-listings';
import type { createServiceListings } from './service-listings';
import type { createProfileService } from './company-profile';
import { logError } from './log-error';
import { verifyStripeSignature, type createBilling } from './billing';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { bodyLimit } from 'hono/body-limit';
import { companySchema, eventCatalogFiltersSchema, publicProjection, productCatalogFiltersSchema, serviceCatalogFiltersSchema, directoryQuerySchema, filterCompanies, type PublicData } from '@leek/contracts';
export type Repository = { readPublic: () => Promise<PublicData>; check: () => Promise<void> };
import type { createAuth } from '@leek/auth/server';
import { companyRoutes } from './company-routes';
import type { createCompanyService } from './company-service';
export type AuthHandler = Pick<ReturnType<typeof createAuth>, 'handler' | 'api'>;
export function createApp(repository: Repository, origins: string[] = [], auth?: AuthHandler, companyService?: ReturnType<typeof createCompanyService>, billing?: ReturnType<typeof createBilling>, profiles?: ReturnType<typeof createProfileService>, media?: Hono, listings?: ReturnType<typeof createServiceListings>, products?: ReturnType<typeof createProductListings>, inbox?: ReturnType<typeof createInquiries>, site?: ReturnType<typeof createSiteContent>, work?: ReturnType<typeof createWorkListings>, events?: ReturnType<typeof createEventListings>, activity?: ReturnType<typeof createListingActivity>) {
 const app = new Hono();
 app.use('*',secureHeaders());
 app.use('/api/auth/*', bodyLimit({ maxSize: 16384, onError: c => c.json({ error: 'Liiga suur päring' }, 413) }));
 // Auth is consumed through the web's same-origin proxy. Do not enable CORS on it.
 app.on(['GET','POST'], '/api/auth/*', async c => {
  const routes: Record<string,string> = { '/api/auth/sign-up/email': 'POST', '/api/auth/sign-in/email': 'POST', '/api/auth/sign-out': 'POST', '/api/auth/get-session': 'GET', '/api/auth/request-password-reset': 'POST', '/api/auth/reset-password': 'POST' };
  const path = new URL(c.req.url).pathname;
  if (routes[path] !== c.req.method) return c.json({ error: 'Ressurssi ei leitud' }, 404);
  if (!auth) return c.json({ error: 'Autentimine pole seadistatud' }, 503);
  const headers = new Headers(c.req.raw.headers);
  // Conservative shared bucket until an edge-verified client IP is wired.
  // A supplied X-Forwarded-For/X-Leek-Auth-IP cannot bypass the limiter.
  headers.set('x-leek-auth-ip', '127.0.0.1');
  return auth.handler(new Request(c.req.raw, { headers }));
 });
 app.post('/v1/stripe/webhook', bodyLimit({ maxSize: 262144 }), async c => {
  if (!billing || !process.env.STRIPE_WEBHOOK_SECRET) return c.json({error:'Payments unavailable'},503);
  const raw = await c.req.text();
  if (!verifyStripeSignature(raw,c.req.header('stripe-signature')??'',process.env.STRIPE_WEBHOOK_SECRET)) return c.json({error:'Invalid signature'},400);
  let event; try { event=JSON.parse(raw); } catch { return c.json({error:'Invalid JSON'},400); }
  if (!event || typeof event.type!=='string' || typeof event.data?.object?.id!=='string') return c.json({error:'Invalid event'},400);
  await billing.webhook(event);
  return c.json({received:true});
 });
 app.use('*',cors({origin:origin=>origins.includes(origin)?origin:undefined,allowMethods:['GET','OPTIONS']}));
 if(media)app.route('/',media);
 app.route('/', companyRoutes(auth, companyService, origins, billing, profiles, listings, products, inbox, site, work, events, activity));
 app.post('/v1/listing-activity', bodyLimit({ maxSize: 1024 }), async c => {
  c.header('Cache-Control', 'no-store');
  if (!origins.includes(c.req.header('origin') ?? '')) return c.body(null, 403);
  if (c.req.header('content-type')?.split(';')[0] !== 'application/json') return c.body(null, 415);
  const input = activityEventSchema.safeParse(await c.req.json().catch(() => null));
  if (!input.success) return c.body(null, 400);
  await activity?.record(input.data);
  return c.body(null, 204);
 });
 app.get('/health',async c=>{try {await repository.check();return c.json({status:'ok'});}catch{return c.json({status:'unavailable'},503);}});
 app.get('/v1/packages', async c => {
  c.header('Cache-Control', 'no-store');
  return c.json(billing ? await billing.packageSettings() : { version: 0, plans: defaultPackageSettings });
 });
 app.get('/v1/site-content', async c => {
  c.header('Cache-Control', 'no-store');
  return c.json(site ? await site.read() : { version: 0, content: defaultSiteContent, theme: defaultSiteTheme });
 });
 app.get('/v1/public',async c=>c.json(publicProjection(await repository.readPublic())));
 app.get('/v1/companies',async c=>{const q=directoryQuerySchema.safeParse(c.req.query());if(!q.success)return c.json({error:'Vigased otsinguparameetrid'},400);const data=publicProjection(await repository.readPublic());return c.json({items:filterCompanies(data.companies,q.data),source:data.source});});
 app.get('/v1/companies/:slug',async c=>{const data=publicProjection(await repository.readPublic());const company=data.companies.find(x=>x.status==='published'&&x.slug===c.req.param('slug'));if(!company)return c.json({error:'Ettevõtet ei leitud'},404);return c.json({company:companySchema.parse(company),jobs:data.jobs.filter(j=>j.companyId===company.id),offers:data.offers.filter(o=>o.companyId===company.id),source:data.source});});
 app.get('/v1/events', async c => {
  c.header('Cache-Control', 'no-store');
  const filters = eventCatalogFiltersSchema.parse(c.req.query());
  return c.json(events ? await events.catalog(filters) : { items: [], hasMore: false });
 });
 app.get('/v1/events/:id', async c => {
  c.header('Cache-Control', 'no-store');
  const id = c.req.param('id');
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return c.notFound();
  const event = await events?.detail(id);
  return event ? c.json(event) : c.notFound();
 });
 app.get('/v1/services', async c => {
  const query = (c.req.query('q') ?? '').trim();
  const slug = c.req.query('company');
  const offset = Number(c.req.query('offset') ?? 0);
  const filters = serviceCatalogFiltersSchema.safeParse({
   category: c.req.queries('category'),
   area: c.req.queries('area'),
   pricing: c.req.query('pricing') || undefined,
   min: c.req.query('min') || undefined,
   max: c.req.query('max') || undefined,
   sort: c.req.query('sort') || undefined,
  });
  if (!filters.success || query.length > 120 || (slug && slug.length > 160) || !Number.isSafeInteger(offset) || offset < 0 || offset > 100000) {
   return c.json({ error: 'Vigased otsinguparameetrid.' }, 400);
  }
  return c.json(listings ? await listings.list(query, slug, offset, filters.data, c.req.query('includeCompanies') === '1') : { items: [], hasMore: false });
 });
 app.get('/v1/services/:id', async c => {
  const id = c.req.param('id');
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return c.notFound();
  const listing = await listings?.detail(id);
  return listing ? c.json(listing) : c.notFound();
 });
 app.get('/v1/products', async c => {
  const query = (c.req.query('q') ?? '').trim();
  const slug = c.req.query('company');
  const offset = Number(c.req.query('offset') ?? 0);
  const filters = productCatalogFiltersSchema.safeParse({
   category: c.req.queries('category'),
   availability: c.req.queries('availability'),
   min: c.req.query('min') || undefined,
   max: c.req.query('max') || undefined,
   sort: c.req.query('sort') || undefined,
  });
  if (!filters.success || query.length > 120 || (slug && slug.length > 160) || !Number.isSafeInteger(offset) || offset < 0 || offset > 100000) {
   return c.json({ error: 'Vigased otsinguparameetrid.' }, 400);
  }
  return c.json(products ? await products.list(query, slug, offset, filters.data, c.req.query('includeCompanies') === '1') : { items: [], hasMore: false, companies: [] });
 });
 app.get('/v1/products/:id', async c => {
  const id = c.req.param('id');
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return c.notFound();
  const product = await products?.detail(id);
  return product ? c.json(product) : c.notFound();
 });
 app.onError((err,c)=>{logError('API request failed', err);return c.json({error:'Teenuse ajutine tõrge'},503);});
 app.notFound(c=>c.json({error:'Ressurssi ei leitud'},404));
 return app;
}
