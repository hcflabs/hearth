-- Normalize legacy coarse scopes to canonical v2 scope strings.
UPDATE "api_tokens" AS t
SET "scopes" = ARRAY(
  SELECT DISTINCT CASE s
    WHEN 'read'  THEN 'read:all'
    WHEN 'write' THEN 'write:all'
    ELSE s
  END
  FROM unnest(t."scopes") AS s
  ORDER BY 1
)
WHERE t."scopes" && ARRAY['read', 'write']::text[];
--> statement-breakpoint
ALTER TABLE "api_tokens"
  ADD CONSTRAINT "api_tokens_scopes_nonempty_check"
  CHECK (cardinality("scopes") > 0);
--> statement-breakpoint
ALTER TABLE "api_tokens"
  ADD CONSTRAINT "api_tokens_scopes_not_legacy_check"
  CHECK (NOT ("scopes" && ARRAY['read', 'write']::text[]));
