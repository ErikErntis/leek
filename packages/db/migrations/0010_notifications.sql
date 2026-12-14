-- Fresh installations also need the portal tables previously created by migrate-portal.
CREATE TABLE IF NOT EXISTS billing_checkouts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 plan plan NOT NULL, amount integer NOT NULL CHECK (amount > 0), status text NOT NULL DEFAULT 'pending',
 stripe_session_id text UNIQUE, paid_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS billing_checkouts_company_idx ON billing_checkouts(company_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS company_profile_revisions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 submitted_by uuid REFERENCES users(id) ON DELETE SET NULL, content jsonb NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','superseded')),
 note text NOT NULL DEFAULT '', reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
 reviewed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS company_profile_revisions_queue_idx ON company_profile_revisions(status,created_at);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS company_profile_one_pending_idx ON company_profile_revisions(company_id) WHERE status='pending';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS service_listings (
 id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 content jsonb NOT NULL, published jsonb, status text NOT NULL DEFAULT 'draft'
 CHECK(status IN ('draft','pending','approved','rejected')),
 version integer NOT NULL DEFAULT 0, visible boolean NOT NULL DEFAULT true,
 note text NOT NULL DEFAULT '', updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS service_listings_company_idx ON service_listings(company_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS service_listings_status_idx ON service_listings(status,updated_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS inquiries (
 id uuid PRIMARY KEY, customer_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('product','fixed_service','service_quote','work_application')),
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','accepted','declined')),
 snapshot jsonb NOT NULL, location text, desired_date text,
 updated_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS inquiries_customer_idx ON inquiries(customer_id,updated_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS inquiries_company_idx ON inquiries(company_id,updated_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS inquiry_messages (
 id uuid PRIMARY KEY, inquiry_id uuid NOT NULL REFERENCES inquiries(id) ON DELETE CASCADE,
 side text NOT NULL CHECK(side IN ('customer','company')), body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS inquiry_messages_thread_idx ON inquiry_messages(inquiry_id,created_at,id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS inquiry_offers (
 id uuid PRIMARY KEY, inquiry_id uuid NOT NULL REFERENCES inquiries(id) ON DELETE CASCADE,
 price_cents integer NOT NULL CHECK(price_cents >= 0), proposed_date text, message text NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','declined','replaced')),
 created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS inquiry_offers_thread_idx ON inquiry_offers(inquiry_id,created_at);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS inquiry_offers_one_pending_idx ON inquiry_offers(inquiry_id) WHERE status='pending';
--> statement-breakpoint
ALTER TABLE inquiries DROP CONSTRAINT IF EXISTS inquiries_kind_check;
--> statement-breakpoint
ALTER TABLE inquiries ADD CONSTRAINT inquiries_kind_check CHECK(kind IN ('product','fixed_service','service_quote','work_application'));
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS company_notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 kind text NOT NULL,
 subject text NOT NULL,
 source_event text UNIQUE,
 inquiry_id uuid REFERENCES inquiries(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS company_notifications_feed ON company_notifications(company_id, created_at DESC);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS notification_reads (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 notification_id text NOT NULL,
 read_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id, notification_id)
);
--> statement-breakpoint

CREATE OR REPLACE FUNCTION leek_review_notice() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 old_state text;
 new_state text;
 owner_company uuid;
 heading text;
 result text;
BEGIN
 old_state := to_jsonb(OLD)->>TG_ARGV[1];
 new_state := to_jsonb(NEW)->>TG_ARGV[1];
 IF TG_TABLE_NAME = 'jobs' THEN
  old_state := coalesce(old_state, OLD.status::text);
 END IF;
 IF old_state IS DISTINCT FROM 'pending' OR new_state NOT IN ('approved','published','returned','rejected') OR new_state IS NULL THEN
  RETURN NEW;
 END IF;
 IF TG_TABLE_NAME = 'companies' THEN
  owner_company := NEW.id;
  heading := NEW.name;
 ELSE
  owner_company := NEW.company_id;
  heading := coalesce(NEW.content->>'title', NEW.content->>'name', to_jsonb(NEW)->>'title', '');
 END IF;
 result := CASE WHEN new_state IN ('approved','published') THEN 'approved' ELSE 'returned' END;
 INSERT INTO company_notifications(company_id,kind,subject) VALUES(owner_company,TG_ARGV[0] || '.' || result,heading);
 RETURN NEW;
END $$;
--> statement-breakpoint

CREATE OR REPLACE TRIGGER company_notice AFTER UPDATE OF status ON companies
 FOR EACH ROW EXECUTE FUNCTION leek_review_notice('company','status');
--> statement-breakpoint
CREATE OR REPLACE TRIGGER profile_notice AFTER UPDATE OF status ON company_profile_revisions
 FOR EACH ROW EXECUTE FUNCTION leek_review_notice('profile','status');
--> statement-breakpoint
CREATE OR REPLACE TRIGGER service_notice AFTER UPDATE OF status ON service_listings
 FOR EACH ROW EXECUTE FUNCTION leek_review_notice('service','status');
--> statement-breakpoint
CREATE OR REPLACE TRIGGER work_notice AFTER UPDATE OF review_state ON jobs
 FOR EACH ROW EXECUTE FUNCTION leek_review_notice('work','review_state');
--> statement-breakpoint
CREATE OR REPLACE TRIGGER event_notice AFTER UPDATE OF review_state ON event_listings
 FOR EACH ROW EXECUTE FUNCTION leek_review_notice('event','review_state');
--> statement-breakpoint

CREATE OR REPLACE FUNCTION leek_message_notice() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO company_notifications(company_id,kind,subject,inquiry_id)
 SELECT company_id, CASE WHEN NEW.id <> NEW.inquiry_id THEN 'message'
  WHEN kind = 'work_application' THEN 'application' ELSE 'inquiry' END,
  coalesce(snapshot->>'title',''),id FROM inquiries WHERE id=NEW.inquiry_id;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER message_notice AFTER INSERT ON inquiry_messages
 FOR EACH ROW WHEN (NEW.side = 'customer') EXECUTE FUNCTION leek_message_notice();
--> statement-breakpoint

CREATE OR REPLACE FUNCTION leek_payment_notice() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO company_notifications(company_id,kind,subject) VALUES(NEW.company_id,'payment.' || NEW.status,
  CASE NEW.plan WHEN 'employer' THEN 'Eestvedaja' WHEN 'visibility' THEN 'Edendaja' ELSE 'Alustaja' END);
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER payment_notice AFTER UPDATE OF status ON billing_checkouts
 FOR EACH ROW WHEN (NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('paid','failed','expired'))
 EXECUTE FUNCTION leek_payment_notice();
