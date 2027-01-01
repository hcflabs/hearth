CREATE TABLE "pet_emergency_vets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pet_id" uuid NOT NULL,
	"clinic_name" text NOT NULL,
	"address_line1" text,
	"address_line2" text,
	"city" text,
	"region" text,
	"postal_code" text,
	"country" text,
	"phone" text NOT NULL,
	"hours" text,
	"directions" text,
	"is_primary" boolean DEFAULT false NOT NULL,
	"created_by" text,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "pet_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pet_id" uuid NOT NULL,
	"health_record_id" uuid,
	"kind" text NOT NULL,
	"filename" text NOT NULL,
	"caption" text,
	"mime_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"storage_key" text NOT NULL,
	"thumbnail_storage_key" text,
	"is_primary" boolean DEFAULT false NOT NULL,
	"uploaded_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pet_handling_instructions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pet_id" uuid NOT NULL,
	"care_notes" text,
	"feeding_instructions" text,
	"medication_instructions" text,
	"behavior_warnings" text,
	"sitter_contact_rules" text,
	"owner_contact_name" text,
	"owner_contact_phone" text,
	"owner_contact_email" text,
	"backup_contact_name" text,
	"backup_contact_phone" text,
	"created_by" text,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "pet_health_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pet_id" uuid NOT NULL,
	"procedure_type" text NOT NULL,
	"procedure_name" text,
	"performed_on" date NOT NULL,
	"vet_name" text,
	"clinic_name" text,
	"notes" text,
	"created_by" text,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "pet_insurance_policies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pet_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"policy_number" text NOT NULL,
	"coverage_notes" text,
	"claim_contact" text,
	"is_primary" boolean DEFAULT true NOT NULL,
	"created_by" text,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "pet_vaccinations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pet_id" uuid NOT NULL,
	"vaccine_name" text NOT NULL,
	"administered_on" date,
	"due_on" date,
	"administered_by" text,
	"notes" text,
	"created_by" text,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "pet_weight_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pet_id" uuid NOT NULL,
	"measured_on" date NOT NULL,
	"weight_value" numeric(9, 3) NOT NULL,
	"weight_unit" text NOT NULL,
	"notes" text,
	"created_by" text,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "pets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"species" text NOT NULL,
	"breed" text,
	"sex" text DEFAULT 'unknown' NOT NULL,
	"birth_date" date,
	"birth_date_is_estimated" boolean DEFAULT false NOT NULL,
	"microchip_number" text,
	"color_markings" text,
	"created_by" text,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "pet_emergency_vets" ADD CONSTRAINT "pet_emergency_vets_pet_id_pets_id_fk" FOREIGN KEY ("pet_id") REFERENCES "public"."pets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_emergency_vets" ADD CONSTRAINT "pet_emergency_vets_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_emergency_vets" ADD CONSTRAINT "pet_emergency_vets_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_files" ADD CONSTRAINT "pet_files_pet_id_pets_id_fk" FOREIGN KEY ("pet_id") REFERENCES "public"."pets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_files" ADD CONSTRAINT "pet_files_health_record_id_pet_health_records_id_fk" FOREIGN KEY ("health_record_id") REFERENCES "public"."pet_health_records"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_files" ADD CONSTRAINT "pet_files_uploaded_by_user_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_handling_instructions" ADD CONSTRAINT "pet_handling_instructions_pet_id_pets_id_fk" FOREIGN KEY ("pet_id") REFERENCES "public"."pets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_handling_instructions" ADD CONSTRAINT "pet_handling_instructions_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_handling_instructions" ADD CONSTRAINT "pet_handling_instructions_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_health_records" ADD CONSTRAINT "pet_health_records_pet_id_pets_id_fk" FOREIGN KEY ("pet_id") REFERENCES "public"."pets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_health_records" ADD CONSTRAINT "pet_health_records_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_health_records" ADD CONSTRAINT "pet_health_records_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_insurance_policies" ADD CONSTRAINT "pet_insurance_policies_pet_id_pets_id_fk" FOREIGN KEY ("pet_id") REFERENCES "public"."pets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_insurance_policies" ADD CONSTRAINT "pet_insurance_policies_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_insurance_policies" ADD CONSTRAINT "pet_insurance_policies_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_vaccinations" ADD CONSTRAINT "pet_vaccinations_pet_id_pets_id_fk" FOREIGN KEY ("pet_id") REFERENCES "public"."pets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_vaccinations" ADD CONSTRAINT "pet_vaccinations_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_vaccinations" ADD CONSTRAINT "pet_vaccinations_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_weight_entries" ADD CONSTRAINT "pet_weight_entries_pet_id_pets_id_fk" FOREIGN KEY ("pet_id") REFERENCES "public"."pets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_weight_entries" ADD CONSTRAINT "pet_weight_entries_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pet_weight_entries" ADD CONSTRAINT "pet_weight_entries_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pets" ADD CONSTRAINT "pets_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pets" ADD CONSTRAINT "pets_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pet_emergency_vets_pet_idx" ON "pet_emergency_vets" USING btree ("pet_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pet_emergency_vets_one_primary_unique" ON "pet_emergency_vets" USING btree ("pet_id") WHERE is_primary AND archived_at IS NULL;--> statement-breakpoint
CREATE INDEX "pet_files_pet_health_idx" ON "pet_files" USING btree ("pet_id","health_record_id");--> statement-breakpoint
CREATE INDEX "pet_files_pet_kind_idx" ON "pet_files" USING btree ("pet_id","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "pet_files_storage_key_unique" ON "pet_files" USING btree ("storage_key");--> statement-breakpoint
CREATE UNIQUE INDEX "pet_files_one_primary_profile_photo_unique" ON "pet_files" USING btree ("pet_id") WHERE is_primary AND health_record_id IS NULL AND kind = 'photo';--> statement-breakpoint
CREATE UNIQUE INDEX "pet_handling_instructions_one_active_unique" ON "pet_handling_instructions" USING btree ("pet_id") WHERE archived_at IS NULL;--> statement-breakpoint
CREATE INDEX "pet_health_records_pet_date_idx" ON "pet_health_records" USING btree ("pet_id","performed_on");--> statement-breakpoint
CREATE INDEX "pet_insurance_policies_pet_idx" ON "pet_insurance_policies" USING btree ("pet_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pet_insurance_policies_one_primary_unique" ON "pet_insurance_policies" USING btree ("pet_id") WHERE is_primary AND archived_at IS NULL;--> statement-breakpoint
CREATE INDEX "pet_vaccinations_pet_due_idx" ON "pet_vaccinations" USING btree ("pet_id","due_on");--> statement-breakpoint
CREATE INDEX "pet_vaccinations_due_idx" ON "pet_vaccinations" USING btree ("due_on");--> statement-breakpoint
CREATE INDEX "pet_weight_entries_pet_date_idx" ON "pet_weight_entries" USING btree ("pet_id","measured_on");--> statement-breakpoint
CREATE INDEX "pets_archived_idx" ON "pets" USING btree ("archived_at");--> statement-breakpoint
CREATE INDEX "pets_name_idx" ON "pets" USING btree ("name");--> statement-breakpoint
CREATE UNIQUE INDEX "pets_microchip_number_unique" ON "pets" USING btree ("microchip_number") WHERE microchip_number IS NOT NULL;