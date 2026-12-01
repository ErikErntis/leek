import { createDatabase } from './index';
import { sql } from 'drizzle-orm';
export const billingMigration = `
ALTER TABLE companies ADD COLUMN IF NOT EXISTS logo text NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS company_media (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('image','logo')), key text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS company_media_company_idx ON company_media(company_id);

ALTER TABLE companies ADD COLUMN IF NOT EXISTS paid_until timestamptz;
CREATE TABLE IF NOT EXISTS billing_checkouts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 plan plan NOT NULL, amount integer NOT NULL CHECK (amount > 0), status text NOT NULL DEFAULT 'pending',
 stripe_session_id text UNIQUE, paid_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS billing_checkouts_company_idx ON billing_checkouts(company_id);
DO $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='companies' AND column_name='preferred_subscription') THEN
  ALTER TABLE companies ADD COLUMN preferred_subscription integer NOT NULL DEFAULT 1 CHECK (preferred_subscription IN (1,2,3));
  UPDATE companies SET preferred_subscription=CASE requested_plan WHEN 'visibility' THEN 2 WHEN 'employer' THEN 3 ELSE 1 END;
 END IF;
 IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='companies' AND column_name='current_subscription') THEN
  ALTER TABLE companies ADD COLUMN current_subscription integer CHECK (current_subscription IN (1,2,3));
  UPDATE companies SET current_subscription=CASE plan WHEN 'visibility' THEN 2 WHEN 'employer' THEN 3 END WHERE plan <> 'free' AND paid_until IS NOT NULL;
 END IF;
END $$;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS brand_name text NOT NULL DEFAULT '';
ALTER TABLE companies ADD COLUMN IF NOT EXISTS profile_version integer NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS company_profile_revisions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 submitted_by uuid REFERENCES users(id) ON DELETE SET NULL, content jsonb NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','superseded')),
 note text NOT NULL DEFAULT '', reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
 reviewed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS company_profile_revisions_queue_idx ON company_profile_revisions(status,created_at);
CREATE UNIQUE INDEX IF NOT EXISTS company_profile_one_pending_idx ON company_profile_revisions(company_id) WHERE status='pending';
CREATE TABLE IF NOT EXISTS service_listings (
 id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 content jsonb NOT NULL, published jsonb, status text NOT NULL DEFAULT 'draft'
 CHECK(status IN ('draft','pending','approved','rejected')),
 version integer NOT NULL DEFAULT 0, visible boolean NOT NULL DEFAULT true,
 note text NOT NULL DEFAULT '', updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS service_listings_company_idx ON service_listings(company_id);
CREATE INDEX IF NOT EXISTS service_listings_status_idx ON service_listings(status,updated_at);
CREATE TABLE IF NOT EXISTS product_shops (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 platform text NOT NULL, url text NOT NULL
);
ALTER TABLE product_shops ADD COLUMN IF NOT EXISTS wix_site_id uuid;
ALTER TABLE product_shops ADD COLUMN IF NOT EXISTS wix_api_key text;
ALTER TABLE product_shops DROP CONSTRAINT IF EXISTS product_shops_platform_check;
ALTER TABLE product_shops ADD CONSTRAINT product_shops_platform_check CHECK(platform IN ('shopify','woocommerce','wix'));
CREATE UNIQUE INDEX IF NOT EXISTS product_shops_company_url_idx ON product_shops(company_id,platform,url);
CREATE TABLE IF NOT EXISTS custom_product_categories (
 name_key text PRIMARY KEY, name text NOT NULL
);
CREATE TABLE IF NOT EXISTS product_listings (
 id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 shop_id uuid REFERENCES product_shops(id) ON DELETE CASCADE, source_id text,
 content jsonb NOT NULL, published jsonb, store_data jsonb, synced_at timestamptz, attempted_at timestamptz,
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','pending','approved','rejected')),
 version integer NOT NULL DEFAULT 0, note text NOT NULL DEFAULT '', visible boolean NOT NULL DEFAULT true,
 updated_at timestamptz NOT NULL DEFAULT now(), CHECK ((shop_id IS NULL) = (source_id IS NULL))
);
CREATE INDEX IF NOT EXISTS product_listings_company_idx ON product_listings(company_id);
CREATE INDEX IF NOT EXISTS product_listings_status_idx ON product_listings(status,updated_at);
CREATE INDEX IF NOT EXISTS product_listings_sync_idx ON product_listings(attempted_at) WHERE shop_id IS NOT NULL AND visible AND published IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS product_listings_source_idx ON product_listings(shop_id,source_id);
CREATE TABLE IF NOT EXISTS product_help_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 shop_url text NOT NULL, email text NOT NULL, message text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz
);
CREATE TABLE IF NOT EXISTS inquiries (
 id uuid PRIMARY KEY, customer_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('product','fixed_service','service_quote','work_application')),
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','accepted','declined')),
 snapshot jsonb NOT NULL, location text, desired_date text,
 updated_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS inquiries_customer_idx ON inquiries(customer_id,updated_at);
CREATE INDEX IF NOT EXISTS inquiries_company_idx ON inquiries(company_id,updated_at);
CREATE TABLE IF NOT EXISTS inquiry_messages (
 id uuid PRIMARY KEY, inquiry_id uuid NOT NULL REFERENCES inquiries(id) ON DELETE CASCADE,
 side text NOT NULL CHECK(side IN ('customer','company')), body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS inquiry_messages_thread_idx ON inquiry_messages(inquiry_id,created_at,id);
CREATE TABLE IF NOT EXISTS inquiry_offers (
 id uuid PRIMARY KEY, inquiry_id uuid NOT NULL REFERENCES inquiries(id) ON DELETE CASCADE,
 price_cents integer NOT NULL CHECK(price_cents >= 0), proposed_date text, message text NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','declined','replaced')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS inquiry_offers_thread_idx ON inquiry_offers(inquiry_id,created_at);
CREATE UNIQUE INDEX IF NOT EXISTS inquiry_offers_one_pending_idx ON inquiry_offers(inquiry_id) WHERE status='pending';
CREATE TABLE IF NOT EXISTS site_settings (
 id text PRIMARY KEY, content jsonb NOT NULL, version integer NOT NULL DEFAULT 1,
 updated_by uuid REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS site_media (
 id uuid PRIMARY KEY, key text NOT NULL,
 created_by uuid REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS content jsonb;

ALTER TABLE jobs ADD COLUMN IF NOT EXISTS review_state text;

ALTER TABLE jobs ADD COLUMN IF NOT EXISTS note text NOT NULL DEFAULT '';

ALTER TABLE jobs ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 0;

ALTER TABLE jobs ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS jobs_company_idx ON jobs(company_id);
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS published_content jsonb;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS published_at timestamptz;
UPDATE jobs SET published_content = content, published_at = updated_at
WHERE status = 'published' AND review_state = 'approved' AND published_content IS NULL;
ALTER TABLE inquiries DROP CONSTRAINT IF EXISTS inquiries_kind_check;
ALTER TABLE inquiries ADD CONSTRAINT inquiries_kind_check CHECK(kind IN ('product','fixed_service','service_quote','work_application'));
CREATE TABLE IF NOT EXISTS event_listings (
 id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 content jsonb NOT NULL, published jsonb,
 review_state text NOT NULL DEFAULT 'draft' CHECK(review_state IN ('draft','pending','approved','returned')),
 note text NOT NULL DEFAULT '', version integer NOT NULL DEFAULT 0,
 cancellation_reason text NOT NULL DEFAULT '', cancelled_at timestamptz,
 submitted_at timestamptz, reviewed_at timestamptz, reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
 updated_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS event_listings_company_idx ON event_listings(company_id);
CREATE INDEX IF NOT EXISTS event_listings_review_idx ON event_listings(review_state,submitted_at);
CREATE TABLE IF NOT EXISTS listing_activity (
 company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 day date NOT NULL,
 kind text NOT NULL CHECK (kind IN ('service','product','event','work')),
 listing_id uuid NOT NULL,
 title text NOT NULL,
 action text NOT NULL,
 total integer NOT NULL DEFAULT 1 CHECK (total > 0),
 PRIMARY KEY (company_id, day, kind, listing_id, action)
);
ALTER TABLE listing_activity DROP CONSTRAINT IF EXISTS listing_activity_kind_check,
 ADD CONSTRAINT listing_activity_kind_check CHECK (kind IN ('company','service','product','event','work'));
CREATE TABLE IF NOT EXISTS portal_tickets (token_hash text PRIMARY KEY, cookie text NOT NULL, expires_at timestamptz NOT NULL);
`;
export async function migrateBilling() {
 if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
 const database = createDatabase(process.env.DATABASE_URL);
 try { await database.db.transaction(async tx => { await tx.execute(sql.raw(billingMigration)); }); console.log('Billing schema ready'); }
 finally { await database.close(); }
}
