ALTER TABLE "maintenance_plans" ADD COLUMN IF NOT EXISTS "trigger_type" text DEFAULT 'time' NOT NULL;--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'maintenance_plans_trigger_type_check'
      AND conrelid = '"maintenance_plans"'::regclass
  ) THEN
    ALTER TABLE "maintenance_plans"
      ADD CONSTRAINT "maintenance_plans_trigger_type_check"
      CHECK ("maintenance_plans"."trigger_type" in ('time', 'mileage', 'manual'));
  END IF;
END $$;
