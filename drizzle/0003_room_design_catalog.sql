CREATE TABLE "room_media_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"property_id" uuid NOT NULL,
	"room_id" uuid NOT NULL,
	"category" text DEFAULT 'other' NOT NULL,
	"filename" text NOT NULL,
	"caption" text,
	"mime_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"storage_key" text NOT NULL,
	"thumbnail_storage_key" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"uploaded_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "room_media_assets_category_check" CHECK (category IN ('inspiration', 'other'))
);
--> statement-breakpoint
ALTER TABLE "room_projects" ALTER COLUMN "project_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "room_projects" ADD COLUMN "url" text;--> statement-breakpoint
ALTER TABLE "room_projects" ADD COLUMN "title" text;--> statement-breakpoint
ALTER TABLE "room_media_assets" ADD CONSTRAINT "room_media_assets_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."properties"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_media_assets" ADD CONSTRAINT "room_media_assets_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_media_assets" ADD CONSTRAINT "room_media_assets_uploaded_by_user_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "room_media_assets_storage_key_unique" ON "room_media_assets" USING btree ("storage_key");--> statement-breakpoint
CREATE INDEX "room_media_assets_property_idx" ON "room_media_assets" USING btree ("property_id");--> statement-breakpoint
CREATE INDEX "room_media_assets_room_category_idx" ON "room_media_assets" USING btree ("room_id","category","archived_at");--> statement-breakpoint
CREATE INDEX "room_changes_property_archived_idx" ON "room_changes" USING btree ("property_id","archived_at");--> statement-breakpoint
CREATE INDEX "room_changes_room_archived_idx" ON "room_changes" USING btree ("room_id","archived_at");--> statement-breakpoint
CREATE UNIQUE INDEX "room_projects_room_url_unique" ON "room_projects" USING btree ("room_id","url") WHERE url IS NOT NULL;--> statement-breakpoint
CREATE INDEX "room_projects_room_idx" ON "room_projects" USING btree ("room_id");--> statement-breakpoint
CREATE INDEX "rooms_property_archived_idx" ON "rooms" USING btree ("property_id","archived_at");--> statement-breakpoint
ALTER TABLE "room_projects" ADD CONSTRAINT "room_projects_one_target_check" CHECK ((project_id IS NOT NULL AND url IS NULL) OR (project_id IS NULL AND url IS NOT NULL));