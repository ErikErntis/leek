WITH updated_site AS (
 SELECT settings.id, jsonb_object_agg(field.key,
  CASE
   WHEN jsonb_typeof(field.value) = 'string' AND field.key NOT IN ('heroImage', 'coastImage') AND field.key !~ 'Link$' THEN
    to_jsonb(
     regexp_replace(
      regexp_replace(
       regexp_replace(field.value #>> '{}', '\mleekiga\M', 'Loode24-ga', 'gi'),
       '\mleekis\M', 'Loode24-s', 'gi'),
      '\mleeki?\M', 'Loode24', 'gi')
    )
   ELSE field.value
  END
 ) AS content
 FROM site_settings AS settings
 CROSS JOIN LATERAL jsonb_each(settings.content) AS field
 WHERE settings.id = 'public'
 GROUP BY settings.id
)
UPDATE site_settings AS settings
SET content = updated_site.content, version = settings.version + 1, updated_at = now()
FROM updated_site
WHERE settings.id = updated_site.id AND settings.content IS DISTINCT FROM updated_site.content;
