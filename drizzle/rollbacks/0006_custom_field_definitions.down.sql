DROP INDEX IF EXISTS "item_field_definitions_property_scope_key_unique";--> statement-breakpoint
DROP INDEX IF EXISTS "item_field_definitions_property_key_global_unique";--> statement-breakpoint
ALTER TABLE "item_field_definitions" DROP COLUMN IF EXISTS "validation_rules";--> statement-breakpoint
ALTER TABLE "item_field_definitions" DROP COLUMN IF EXISTS "default_value";--> statement-breakpoint
ALTER TABLE "item_field_definitions" DROP COLUMN IF EXISTS "scope";--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "item_field_definitions_property_key_unique" ON "item_field_definitions" USING btree ("property_id","key");
