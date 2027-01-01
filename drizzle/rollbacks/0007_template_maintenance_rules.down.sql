ALTER TABLE "maintenance_plans" DROP CONSTRAINT IF EXISTS "maintenance_plans_trigger_type_check";--> statement-breakpoint
ALTER TABLE "maintenance_plans" DROP COLUMN IF EXISTS "trigger_type";
