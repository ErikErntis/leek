import { createListingActivity } from './listing-activity';
import { createEventListings } from './event-listings';
import { createWorkListings } from './work-listings';
import { createSiteContent } from './site-content';
import { createInquiries } from './inquiries';
import { createProductListings } from './product-listings';
import { logError } from './log-error';
import { createServiceListings } from './service-listings';
import { createMediaRoutes } from './media';
import { createProfileService } from './company-profile';
import { createBilling } from './billing';
import { serve } from '@hono/node-server';
import { createDatabase, companies, jobs, offers } from '@leek/db';
import { demoData } from '@leek/contracts/demo';
import type { PublicData } from '@leek/contracts';
import { createApp, type Repository } from './app';
import { createAuth } from '@leek/auth/server';
import { createBrevoPasswordResetSender } from './brevo-password-reset';
import { sendBrevoEmail } from './brevo-email';
import { createInquiryEmailWorker } from './inquiry-emails';
import { createCompanyService } from './company-service';
const demo = process.env.DEMO_MODE === 'true';
if (!demo && !process.env.DATABASE_URL) throw new Error('Set DATABASE_URL or explicitly enable DEMO_MODE=true');
const database = !demo && process.env.DATABASE_URL ? createDatabase(process.env.DATABASE_URL) : null;
const secret = process.env.BETTER_AUTH_SECRET;
const publicURL = process.env.BETTER_AUTH_URL;
if (!demo && (!secret || !publicURL)) throw new Error('BETTER_AUTH_SECRET and BETTER_AUTH_URL are required outside demo mode');
const brevoApiKey = process.env.BREVO_API_KEY?.trim();
const inquiryEmailWorker = database && brevoApiKey && publicURL
 ? createInquiryEmailWorker(database.db, publicURL, mail => sendBrevoEmail(brevoApiKey, mail))
 : undefined;
const resetTestUserId = process.env.PASSWORD_RESET_TEST_USER_ID;
const resetTestKey = process.env.PASSWORD_RESET_TEST_KEY;
if (!brevoApiKey && Boolean(resetTestUserId) !== Boolean(resetTestKey)) throw new Error('Configure both password reset test settings or leave both empty');
const auth = database && secret && publicURL ? createAuth(database.db, {
 secret, publicURL, adminURL: process.env.ADMIN_URL,
 sendPasswordResetEmail: brevoApiKey ? createBrevoPasswordResetSender(brevoApiKey) : undefined,
 passwordResetTest: resetTestUserId && resetTestKey ? { userId: resetTestUserId, key: resetTestKey } : undefined,
}) : undefined;
const repository: Repository = {
 check:async()=>{if(database)await database.db.execute('select 1');},
 readPublic:async()=>{
  let data: PublicData;
  if(demo)data=structuredClone(demoData);
  else {
   const db=database!.db;
   const [allCompanies,allJobs,allOffers]=await Promise.all([db.select().from(companies),db.select().from(jobs),db.select().from(offers)]);
   data={companies:allCompanies.map(company => ({...company, plan: company.currentSubscription !== null && company.paidUntil && company.paidUntil > new Date() ? (company.currentSubscription === 3 ? 'employer' as const : company.currentSubscription === 2 ? 'visibility' as const : 'free' as const) : 'free' as const, featured: company.currentSubscription === 3 && company.featured && Boolean(company.paidUntil && company.paidUntil > new Date())})),jobs:allJobs.map(j=>({...j,details:j.publishedContent,publishedAt:(j.publishedAt??j.createdAt).toISOString(),expiresAt:j.expiresAt.toISOString()})),offers:allOffers.map(o=>({...o,expiresAt:o.expiresAt.toISOString()})),source:'database'};
  }
  return data;
 }
};
const port=Number(process.env.PORT??3003);
if(!Number.isInteger(port)||port<1||port>65535)throw new Error('PORT must be a valid port');
const origins = Array.from(new Set([...(process.env.ALLOWED_ORIGINS ?? '').split(',').map(x=>x.trim()).filter(Boolean), ...(publicURL ? [new URL(publicURL).origin] : []), ...[process.env.ADMIN_URL].filter((x): x is string => Boolean(x)).map(x => new URL(x).origin)]));
const products = database ? createProductListings(database.db) : undefined;
const server=serve({fetch:createApp(repository,origins,auth,database ? createCompanyService(database.db) : undefined, database ? createBilling(database.db) : undefined, database ? createProfileService(database.db) : undefined, database && auth ? createMediaRoutes(database.db,auth,origins) : undefined, database ? createServiceListings(database.db) : undefined, products, database ? createInquiries(database.db) : undefined, database ? createSiteContent(database.db) : undefined, database ? createWorkListings(database.db) : undefined, database ? createEventListings(database.db) : undefined, database ? createListingActivity(database.db) : undefined).fetch,port,hostname:'0.0.0.0'});
console.log(`Loode24 API listening on ${port} (${demo?'DEMO':'database'})`);
let syncing = false;
const syncTimer = products ? setInterval(async () => {
 if (syncing) return;
 syncing = true;
 try { await products.sync(); } catch (error) { logError('Product sync failed', error); }
 finally { syncing = false; }
}, 30_000) : undefined;
syncTimer?.unref();
let closing=false;
let inquiryEmailRun: Promise<void> | undefined;
function sendInquiryEmails() {
 if (closing || inquiryEmailRun || !inquiryEmailWorker) return;
 inquiryEmailRun = inquiryEmailWorker.run()
  .catch(error => logError('Inquiry email queue failed', error))
  .finally(() => { inquiryEmailRun = undefined; });
}
const inquiryEmailTimer = inquiryEmailWorker ? setInterval(sendInquiryEmails, 15_000) : undefined;
inquiryEmailTimer?.unref();

async function shutdown(){
 if(closing)return;
 closing=true;
 clearInterval(syncTimer);
 clearInterval(inquiryEmailTimer);
 server.close();
 await inquiryEmailRun;
 await database?.close();
 process.exit(0);
}
process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
