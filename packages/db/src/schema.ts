import { sql } from 'drizzle-orm';
import type { ProductContent, PublicProfileInput, ServiceContent, ShopPlatform, SyncedProduct } from '@leek/contracts';
import type { InquiryKind, InquirySide, InquirySnapshot, InquiryStatus } from '@leek/contracts';
import { pgTable, uuid, text, timestamp, boolean, uniqueIndex, index, primaryKey, pgEnum, date, integer, bigint, jsonb, check, unique } from 'drizzle-orm/pg-core';
export const publicationStatus = pgEnum('publication_status', ['draft','pending','published','rejected']);
export const contentStatus = pgEnum('content_status', ['draft','pending','published','closed']);
export const plan = pgEnum('plan', ['free','visibility','employer']);
export const companyRole = pgEnum('company_role', ['owner','editor']);
export const platformRole = pgEnum('platform_role', ['member','admin']);
const created = () => timestamp('created_at', {withTimezone:true}).notNull().defaultNow();
export const users = pgTable('users', {id:uuid().primaryKey().defaultRandom(), name:text().notNull(), email:text().notNull(), role:platformRole().notNull().default('member'), emailVerified:boolean('email_verified').notNull().default(false), image:text(), updatedAt:timestamp('updated_at',{withTimezone:true}).notNull().defaultNow(), createdAt:created()}, t=>[uniqueIndex('users_email_unique').on(t.email)]);
export const companies = pgTable('companies', {
 id:uuid().primaryKey().defaultRandom(), slug:text().notNull(), name:text().notNull(), brandName:text('brand_name').notNull().default(''), profileVersion:integer('profile_version').notNull().default(0), registrationCode:text('registration_code').notNull(), category:text().notNull(), municipality:text().notNull(), tagline:text().notNull().default(''), description:text().notNull().default(''), email:text().notNull(), phone:text().notNull().default(''), website:text().notNull(), address:text().notNull().default(''), logo:text().notNull().default(''), image:text().notNull().default('/images/workshop.webp'), services:text().array().notNull().default([]), additionalCategories:text('additional_categories').array().notNull().default([]), settlement:text().notNull().default(''), employees:text().notNull().default(''), preferredSubscription:integer('preferred_subscription').notNull().default(1), currentSubscription:integer('current_subscription'), paidUntil:timestamp('paid_until',{withTimezone:true}), requestedPlan:plan('requested_plan').notNull().default('free'), submittedBy:uuid('submitted_by').references(()=>users.id,{onDelete:'set null'}), reviewedBy:uuid('reviewed_by').references(()=>users.id,{onDelete:'set null'}), reviewedAt:timestamp('reviewed_at',{withTimezone:true}), reviewNote:text('review_note').notNull().default(''), plan:plan().notNull().default('free'), status:publicationStatus().notNull().default('draft'), featured:boolean().notNull().default(false), createdAt:created(), updatedAt:timestamp('updated_at',{withTimezone:true}).notNull().defaultNow()
},t=>[uniqueIndex('companies_slug_unique').on(t.slug),uniqueIndex('companies_registration_unique').on(t.registrationCode),index('companies_directory_idx').on(t.status,t.category,t.municipality)]);
export const memberships = pgTable('company_memberships',{userId:uuid('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),companyId:uuid('company_id').notNull().references(()=>companies.id,{onDelete:'cascade'}),role:companyRole().notNull().default('editor'),createdAt:created()},t=>[primaryKey({columns:[t.userId,t.companyId]})]);
export const subscriptions = pgTable('subscriptions',{id:uuid().primaryKey().defaultRandom(),companyId:uuid('company_id').notNull().references(()=>companies.id,{onDelete:'cascade'}),plan:plan().notNull(),status:text().notNull().default('pending'),startsAt:timestamp('starts_at',{withTimezone:true}),expiresAt:timestamp('expires_at',{withTimezone:true}),createdAt:created()},t=>[index('subscriptions_company_idx').on(t.companyId)]);
export const jobs = pgTable('jobs', {
 id: uuid().primaryKey().defaultRandom(),
 slug: text().notNull().unique(),
 companyId: uuid('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
 title: text().notNull(),
 municipality: text().notNull(),
 type: text().notNull(),
 description: text().notNull(),
 expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
 status: contentStatus().notNull().default('draft'),
 content: jsonb().$type<import('@leek/contracts').WorkContent>(),
 publishedContent: jsonb('published_content').$type<import('@leek/contracts').WorkContent>(),
 publishedAt: timestamp('published_at', { withTimezone: true }),
 reviewState: text('review_state').$type<'draft' | 'pending' | 'returned' | 'approved'>(),
 note: text().notNull().default(''),
 version: integer().notNull().default(0),
 updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
 createdAt: created(),
}, table => [
 index('jobs_company_idx').on(table.companyId),
 index('jobs_public_idx').on(table.status, table.expiresAt),
]);
export const offers = pgTable('offers',{id:uuid().primaryKey().defaultRandom(),companyId:uuid('company_id').notNull().references(()=>companies.id,{onDelete:'cascade'}),title:text().notNull(),description:text().notNull(),expiresAt:timestamp('expires_at',{withTimezone:true}).notNull(),status:contentStatus().notNull().default('draft'),createdAt:created()},t=>[index('offers_public_idx').on(t.status,t.expiresAt)]);

// Better Auth core tables; existing users and company memberships retain their UUIDs.
export const authSessions = pgTable('auth_sessions', {
 id:uuid().primaryKey().defaultRandom(), token:text().notNull().unique(),
 userId:uuid('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),
 expiresAt:timestamp('expires_at',{withTimezone:true}).notNull(),
 ipAddress:text('ip_address'), userAgent:text('user_agent'), createdAt:created(),
 updatedAt:timestamp('updated_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[index('auth_sessions_user_idx').on(t.userId)]);
export const authAccounts = pgTable('auth_accounts', {
 id:uuid().primaryKey().defaultRandom(), accountId:text('account_id').notNull(), providerId:text('provider_id').notNull(),
 userId:uuid('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),
 accessToken:text('access_token'), refreshToken:text('refresh_token'), idToken:text('id_token'),
 accessTokenExpiresAt:timestamp('access_token_expires_at',{withTimezone:true}),
 refreshTokenExpiresAt:timestamp('refresh_token_expires_at',{withTimezone:true}),
 scope:text(), password:text(), createdAt:created(), updatedAt:timestamp('updated_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[index('auth_accounts_user_idx').on(t.userId),uniqueIndex('auth_accounts_provider_unique').on(t.providerId,t.accountId)]);
export const authVerifications = pgTable('auth_verifications', {
 id:uuid().primaryKey().defaultRandom(), identifier:text().notNull(), value:text().notNull(),
 expiresAt:timestamp('expires_at',{withTimezone:true}).notNull(), createdAt:created(),
 updatedAt:timestamp('updated_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[index('auth_verifications_identifier_idx').on(t.identifier)]);
export const authRateLimits = pgTable('auth_rate_limits', {
 id:uuid().primaryKey().defaultRandom(), key:text().notNull().unique(), count:integer().notNull(), lastRequest:bigint('last_request',{mode:'number'}).notNull(),
});

// Contact-person data never belongs in public company responses.
export const companyContacts = pgTable('company_contacts', {
 companyId:uuid('company_id').primaryKey().references(()=>companies.id,{onDelete:'cascade'}),
 name:text().notNull(), role:text().notNull().default(''), email:text().notNull(), phone:text().notNull().default(''),
});

export const billingCheckouts = pgTable('billing_checkouts', {
 id: uuid().primaryKey().defaultRandom(), companyId: uuid('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
 plan: plan().notNull(), amount: integer().notNull(), status: text().notNull().default('pending'),
 stripeSessionId: text('stripe_session_id').unique(), paidAt: timestamp('paid_at', { withTimezone: true }), createdAt: created(),
}, t => [index('billing_checkouts_company_idx').on(t.companyId)]);
export const portalTickets = pgTable('portal_tickets', {
 tokenHash: text('token_hash').primaryKey(), cookie: text().notNull(), expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});

export const companyProfileRevisions = pgTable('company_profile_revisions', {
 id: uuid().primaryKey().defaultRandom(), companyId: uuid('company_id').notNull().references(() => companies.id, {onDelete:'cascade'}),
 submittedBy: uuid('submitted_by').references(() => users.id, {onDelete:'set null'}),
 content: jsonb().$type<PublicProfileInput>().notNull(), status: text().notNull().default('pending'), note: text().notNull().default(''),
 reviewedBy: uuid('reviewed_by').references(() => users.id, {onDelete:'set null'}), reviewedAt: timestamp('reviewed_at',{withTimezone:true}), createdAt: created(),
}, table => [index('company_profile_revisions_queue_idx').on(table.status,table.createdAt), uniqueIndex('company_profile_one_pending_idx').on(table.companyId).where(sql`status = 'pending'`)]);

export const companyMedia = pgTable('company_media', {
 id:uuid().primaryKey().defaultRandom(), companyId:uuid('company_id').notNull().references(()=>companies.id,{onDelete:'cascade'}), kind:text().notNull(), key:text().notNull(), createdAt:created()
});

export const serviceListings = pgTable('service_listings', {
 id: uuid().primaryKey(),
 companyId: uuid('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
 content: jsonb().$type<ServiceContent>().notNull(),
 published: jsonb().$type<ServiceContent>(),
 status: text().$type<'draft' | 'pending' | 'approved' | 'rejected'>().notNull().default('draft'),
 version: integer().notNull().default(0),
 visible: boolean().notNull().default(true),
 note: text().notNull().default(''),
 updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, table => [index('service_listings_company_idx').on(table.companyId), index('service_listings_status_idx').on(table.status, table.updatedAt)]);

export const productShops = pgTable('product_shops', {
 id: uuid().primaryKey().defaultRandom(),
 companyId: uuid('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
 platform: text().$type<ShopPlatform>().notNull(),
 url: text().notNull(),
 wixSiteId: uuid('wix_site_id'),
 wixApiKey: text('wix_api_key'),
}, table => [uniqueIndex('product_shops_company_url_idx').on(table.companyId, table.platform, table.url)]);

export const customProductCategories = pgTable('custom_product_categories', {
 nameKey: text('name_key').primaryKey(),
 name: text().notNull(),
});

export const productListings = pgTable('product_listings', {
 id: uuid().primaryKey(),
 companyId: uuid('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
 shopId: uuid('shop_id').references(() => productShops.id, { onDelete: 'cascade' }),
 sourceId: text('source_id'),
 content: jsonb().$type<ProductContent>().notNull(),
 published: jsonb().$type<ProductContent>(),
 storeData: jsonb('store_data').$type<SyncedProduct>(),
 syncedAt: timestamp('synced_at', { withTimezone: true }),
 attemptedAt: timestamp('attempted_at', { withTimezone: true }),
 status: text().$type<'draft' | 'pending' | 'approved' | 'rejected'>().notNull().default('draft'),
 version: integer().notNull().default(0),
 note: text().notNull().default(''),
 visible: boolean().notNull().default(true),
 updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, table => [
 index('product_listings_company_idx').on(table.companyId),
 index('product_listings_status_idx').on(table.status, table.updatedAt),
 index('product_listings_sync_idx').on(table.attemptedAt).where(sql`${table.shopId} is not null and ${table.visible} and ${table.published} is not null`),
 uniqueIndex('product_listings_source_idx').on(table.shopId, table.sourceId),
]);

export const productHelpRequests = pgTable('product_help_requests', {
 id: uuid().primaryKey().defaultRandom(),
 companyId: uuid('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
 shopUrl: text('shop_url').notNull(),
 email: text().notNull(),
 message: text().notNull(),
 createdAt: created(),
 resolvedAt: timestamp('resolved_at', { withTimezone: true }),
});

export const inquiries = pgTable('inquiries', {
 id: uuid().primaryKey(),
 customerId: uuid('customer_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
 companyId: uuid('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
 kind: text().$type<InquiryKind>().notNull(),
 status: text().$type<InquiryStatus>().notNull().default('open'),
 snapshot: jsonb().$type<InquirySnapshot>().notNull(),
 location: text(),
 desiredDate: text('desired_date'),
 updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
 createdAt: created(),
}, table => [index('inquiries_customer_idx').on(table.customerId, table.updatedAt), index('inquiries_company_idx').on(table.companyId, table.updatedAt)]);

export const inquiryMessages = pgTable('inquiry_messages', {
 id: uuid().primaryKey(),
 inquiryId: uuid('inquiry_id').notNull().references(() => inquiries.id, { onDelete: 'cascade' }),
 side: text().$type<InquirySide>().notNull(),
 body: text().notNull(),
 createdAt: created(),
}, table => [index('inquiry_messages_thread_idx').on(table.inquiryId, table.createdAt, table.id)]);

export const inquiryEmailQueue = pgTable('inquiry_email_queue', {
 id: uuid().primaryKey().defaultRandom(),
 messageId: uuid('message_id').notNull().references(() => inquiryMessages.id, { onDelete: 'cascade' }),
 recipientId: uuid('recipient_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
 state: text().$type<'pending' | 'sent' | 'failed'>().notNull().default('pending'),
 attempts: integer().notNull().default(0),
 availableAt: timestamp('available_at', { withTimezone: true }).notNull().defaultNow(),
 firstAttemptAt: timestamp('first_attempt_at', { withTimezone: true }),
 createdAt: created(),
}, table => [
 check('inquiry_email_queue_state_check', sql`${table.state} in ('pending', 'sent', 'failed')`),
 unique('inquiry_email_queue_message_recipient').on(table.messageId, table.recipientId),
 index('inquiry_email_queue_pending_idx').on(table.availableAt, table.id).where(sql`${table.state} = 'pending'`),
]);

export const inquiryOffers = pgTable('inquiry_offers', {
 id: uuid().primaryKey(),
 inquiryId: uuid('inquiry_id').notNull().references(() => inquiries.id, { onDelete: 'cascade' }),
 priceCents: integer('price_cents').notNull(),
 proposedDate: text('proposed_date'),
 message: text().notNull(),
 status: text().$type<'pending' | 'accepted' | 'declined' | 'replaced'>().notNull().default('pending'),
 createdAt: created(),
}, table => [
 index('inquiry_offers_thread_idx').on(table.inquiryId, table.createdAt),
 uniqueIndex('inquiry_offers_one_pending_idx').on(table.inquiryId).where(sql`${table.status} = 'pending'`),
]);

export const siteSettings = pgTable('site_settings', {
 id: text().primaryKey(),
 content: jsonb().$type<import('@leek/contracts').SiteContent & { theme?: import('@leek/contracts').SiteTheme }>().notNull(),
 version: integer().notNull().default(1),
 updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
 updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
export const siteMedia = pgTable('site_media', {
 id: uuid().primaryKey(),
 key: text().notNull(),
 createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
 createdAt: created(),
});

export const eventListings = pgTable('event_listings', {
 id:uuid().primaryKey(), companyId:uuid('company_id').notNull().references(()=>companies.id,{onDelete:'cascade'}),
 content:jsonb().$type<import('@leek/contracts').EventContent>().notNull(),
 published:jsonb().$type<import('@leek/contracts').EventContent>(),
 reviewState:text('review_state').$type<'draft'|'pending'|'approved'|'returned'>().notNull().default('draft'),
 note:text().notNull().default(''), version:integer().notNull().default(0),
 cancellationReason:text('cancellation_reason').notNull().default(''), cancelledAt:timestamp('cancelled_at',{withTimezone:true}),
 submittedAt:timestamp('submitted_at',{withTimezone:true}), reviewedAt:timestamp('reviewed_at',{withTimezone:true}),
 reviewedBy:uuid('reviewed_by').references(()=>users.id,{onDelete:'set null'}),
 updatedAt:timestamp('updated_at',{withTimezone:true}).notNull().defaultNow(), createdAt:created(),
},table=>[index('event_listings_company_idx').on(table.companyId),index('event_listings_review_idx').on(table.reviewState,table.submittedAt)]);

export const listingActivity = pgTable('listing_activity', {
 companyId: uuid('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
 day: date().notNull(),
 kind: text().$type<import('@leek/contracts').ActivityKind>().notNull(),
 listingId: uuid('listing_id').notNull(),
 title: text().notNull(),
 action: text().$type<import('@leek/contracts').ActivityAction>().notNull(),
 total: integer().notNull().default(1),
}, table => [primaryKey({ columns: [table.companyId, table.day, table.kind, table.listingId, table.action] })]);

export const companyNotifications = pgTable('company_notifications', {
 id: uuid().primaryKey().defaultRandom(),
 companyId: uuid('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
 kind: text().notNull(),
 subject: text().notNull(),
 sourceEvent: text('source_event').unique(),
 inquiryId: uuid('inquiry_id').references(() => inquiries.id, { onDelete: 'cascade' }),
 createdAt: created(),
}, table => [index('company_notifications_feed').on(table.companyId, table.createdAt.desc())]);

export const notificationReads = pgTable('notification_reads', {
 userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
 notificationId: text('notification_id').notNull(),
 readAt: timestamp('read_at', { withTimezone: true }).notNull().defaultNow(),
}, table => [primaryKey({ columns: [table.userId, table.notificationId] })]);
