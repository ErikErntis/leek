ALTER TABLE listing_activity DROP CONSTRAINT IF EXISTS listing_activity_kind_check,
 ADD CONSTRAINT listing_activity_kind_check CHECK (kind IN ('company','service','product','event','work'));
