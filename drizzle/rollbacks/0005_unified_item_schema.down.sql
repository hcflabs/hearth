DROP INDEX IF EXISTS "items_item_code_unique";--> statement-breakpoint
ALTER TABLE "items" DROP CONSTRAINT IF EXISTS "items_item_code_not_blank";--> statement-breakpoint
ALTER TABLE "items" DROP COLUMN IF EXISTS "metadata";--> statement-breakpoint
ALTER TABLE "items" DROP COLUMN IF EXISTS "type";--> statement-breakpoint
ALTER TABLE "items" DROP COLUMN IF EXISTS "item_code";--> statement-breakpoint
DROP SEQUENCE IF EXISTS "public"."item_code_seq";
