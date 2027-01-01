CREATE TABLE "item_room_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"property_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"room_id" uuid NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "item_room_links" ADD CONSTRAINT "item_room_links_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."properties"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_room_links" ADD CONSTRAINT "item_room_links_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_room_links" ADD CONSTRAINT "item_room_links_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_room_links" ADD CONSTRAINT "item_room_links_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "item_room_links_item_room_unique" ON "item_room_links" USING btree ("item_id","room_id");--> statement-breakpoint
CREATE INDEX "item_room_links_property_idx" ON "item_room_links" USING btree ("property_id");--> statement-breakpoint
CREATE INDEX "item_room_links_item_idx" ON "item_room_links" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "item_room_links_room_idx" ON "item_room_links" USING btree ("room_id");