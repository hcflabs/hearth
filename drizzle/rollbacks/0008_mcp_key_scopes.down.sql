ALTER TABLE "api_tokens" DROP CONSTRAINT IF EXISTS "api_tokens_scopes_not_legacy_check";
--> statement-breakpoint
ALTER TABLE "api_tokens" DROP CONSTRAINT IF EXISTS "api_tokens_scopes_nonempty_check";
--> statement-breakpoint
UPDATE "api_tokens" AS t
SET "scopes" = ARRAY(
  SELECT DISTINCT CASE
    WHEN s LIKE 'write:%' OR s = 'write' THEN 'write'
    WHEN s LIKE 'read:%' OR s = 'read' THEN 'read'
    ELSE s
  END
  FROM unnest(t."scopes") AS s
  ORDER BY 1
)
WHERE EXISTS (SELECT 1 FROM unnest(t."scopes") AS s WHERE s LIKE '%:%')
   OR t."scopes" && ARRAY['read', 'write']::text[];
