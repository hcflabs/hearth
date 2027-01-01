DROP INDEX "item_field_definitions_property_key_unique";--> statement-breakpoint
ALTER TABLE "item_field_definitions" ADD COLUMN "scope" text;--> statement-breakpoint
ALTER TABLE "item_field_definitions" ADD COLUMN "default_value" jsonb;--> statement-breakpoint
ALTER TABLE "item_field_definitions" ADD COLUMN "validation_rules" jsonb;--> statement-breakpoint
CREATE UNIQUE INDEX "item_field_definitions_property_key_global_unique" ON "item_field_definitions" USING btree ("property_id","key") WHERE "item_field_definitions"."scope" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "item_field_definitions_property_scope_key_unique" ON "item_field_definitions" USING btree ("property_id","scope","key") WHERE "item_field_definitions"."scope" is not null;