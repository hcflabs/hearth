CREATE TABLE "pet_sitting_instruction_overrides" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pet_id" uuid NOT NULL,
	"content" text NOT NULL,
	"needs_review" boolean DEFAULT false NOT NULL,
	"reviewed_at" timestamp with time zone,
	"created_by" text,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "sitting_instruction_pets" (
	"instruction_id" uuid NOT NULL,
	"pet_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sitting_instruction_pets_pk" PRIMARY KEY("instruction_id","pet_id")
);
--> statement-breakpoint
CREATE TABLE "sitting_instructions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"content" text NOT NULL,
	"scope" text DEFAULT 'all_pets' NOT NULL,
	"created_by" text,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "pet_sitting_instruction_overrides" ADD CONSTRAINT "pet_sitting_instruction_overrides_pet_id_pets_id_fk" FOREIGN KEY ("pet_id") REFERENCES "public"."pets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_sitting_instruction_overrides" ADD CONSTRAINT "pet_sitting_instruction_overrides_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_sitting_instruction_overrides" ADD CONSTRAINT "pet_sitting_instruction_overrides_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sitting_instruction_pets" ADD CONSTRAINT "sitting_instruction_pets_instruction_id_sitting_instructions_id_fk" FOREIGN KEY ("instruction_id") REFERENCES "public"."sitting_instructions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sitting_instruction_pets" ADD CONSTRAINT "sitting_instruction_pets_pet_id_pets_id_fk" FOREIGN KEY ("pet_id") REFERENCES "public"."pets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sitting_instructions" ADD CONSTRAINT "sitting_instructions_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sitting_instructions" ADD CONSTRAINT "sitting_instructions_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pet_sitting_instruction_overrides_pet_idx" ON "pet_sitting_instruction_overrides" USING btree ("pet_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pet_sitting_instruction_overrides_one_active_unique" ON "pet_sitting_instruction_overrides" USING btree ("pet_id") WHERE archived_at IS NULL;--> statement-breakpoint
CREATE INDEX "sitting_instruction_pets_pet_idx" ON "sitting_instruction_pets" USING btree ("pet_id");--> statement-breakpoint
CREATE INDEX "sitting_instruction_pets_instruction_idx" ON "sitting_instruction_pets" USING btree ("instruction_id");--> statement-breakpoint
CREATE INDEX "sitting_instructions_kind_idx" ON "sitting_instructions" USING btree ("kind");--> statement-breakpoint
CREATE INDEX "sitting_instructions_archived_idx" ON "sitting_instructions" USING btree ("archived_at");--> statement-breakpoint
INSERT INTO "pet_sitting_instruction_overrides" ("id", "pet_id", "content", "needs_review", "created_at", "updated_at")
SELECT
	gen_random_uuid(),
	h."pet_id",
	concat_ws(E'\n\n',
		CASE WHEN h."care_notes" IS NOT NULL AND btrim(h."care_notes") <> '' THEN 'Care notes: ' || h."care_notes" END,
		CASE WHEN h."feeding_instructions" IS NOT NULL AND btrim(h."feeding_instructions") <> '' THEN 'Feeding instructions: ' || h."feeding_instructions" END,
		CASE WHEN h."medication_instructions" IS NOT NULL AND btrim(h."medication_instructions") <> '' THEN 'Medication instructions: ' || h."medication_instructions" END,
		CASE WHEN h."behavior_warnings" IS NOT NULL AND btrim(h."behavior_warnings") <> '' THEN 'Behavior warnings: ' || h."behavior_warnings" END,
		CASE WHEN h."sitter_contact_rules" IS NOT NULL AND btrim(h."sitter_contact_rules") <> '' THEN 'Sitter contact rules: ' || h."sitter_contact_rules" END
	),
	true,
	now(),
	now()
FROM "pet_handling_instructions" h
WHERE h."archived_at" IS NULL
	AND (
		(h."care_notes" IS NOT NULL AND btrim(h."care_notes") <> '')
		OR (h."feeding_instructions" IS NOT NULL AND btrim(h."feeding_instructions") <> '')
		OR (h."medication_instructions" IS NOT NULL AND btrim(h."medication_instructions") <> '')
		OR (h."behavior_warnings" IS NOT NULL AND btrim(h."behavior_warnings") <> '')
		OR (h."sitter_contact_rules" IS NOT NULL AND btrim(h."sitter_contact_rules") <> '')
	);