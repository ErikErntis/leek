CREATE TABLE IF NOT EXISTS event_listings (
 id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
 content jsonb NOT NULL, published jsonb,
 review_state text NOT NULL DEFAULT 'draft' CHECK(review_state IN ('draft','pending','approved','returned')),
 note text NOT NULL DEFAULT '', version integer NOT NULL DEFAULT 0,
 cancellation_reason text NOT NULL DEFAULT '', cancelled_at timestamptz,
 submitted_at timestamptz, reviewed_at timestamptz, reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
 updated_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS event_listings_company_idx ON event_listings(company_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS event_listings_review_idx ON event_listings(review_state,submitted_at);
