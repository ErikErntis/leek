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
