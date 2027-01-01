CREATE SEQUENCE "public"."item_code_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "item_code" text DEFAULT 'ITM-' || lpad(nextval('item_code_seq')::text, 6, '0') NOT NULL;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "type" text DEFAULT 'general' NOT NULL;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "items_item_code_unique" ON "items" USING btree ("item_code");--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_item_code_not_blank" CHECK ("items"."item_code" <> '');