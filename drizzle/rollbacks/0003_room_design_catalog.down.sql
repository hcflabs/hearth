DROP TABLE IF EXISTS "room_media_assets";--> statement-breakpoint
ALTER TABLE "room_projects" DROP CONSTRAINT IF EXISTS "room_projects_one_target_check";--> statement-breakpoint
DROP INDEX IF EXISTS "room_projects_room_url_unique";--> statement-breakpoint
DROP INDEX IF EXISTS "room_projects_room_idx";--> statement-breakpoint
DELETE FROM "room_projects" WHERE "project_id" IS NULL;--> statement-breakpoint
ALTER TABLE "room_projects" DROP COLUMN IF EXISTS "url";--> statement-breakpoint
ALTER TABLE "room_projects" DROP COLUMN IF EXISTS "title";--> statement-breakpoint
ALTER TABLE "room_projects" ALTER COLUMN "project_id" SET NOT NULL;--> statement-breakpoint
DROP INDEX IF EXISTS "room_changes_property_archived_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "room_changes_room_archived_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "rooms_property_archived_idx";
