CREATE TABLE "migration_records" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"source_table" text NOT NULL,
	"source_id" text NOT NULL,
	"target_id" uuid,
	"skipped" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "migration_records_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "migration_records_once" UNIQUE("studio_id","source_table","source_id"),
	CONSTRAINT "migration_records_target_or_skip" CHECK (("migration_records"."target_id" is null) <> ("migration_records"."skipped" is null)),
	CONSTRAINT "migration_records_table_is_a_name" CHECK ("migration_records"."source_table" ~ '^[a-z][a-z0-9_]{0,62}$')
);
--> statement-breakpoint
CREATE TABLE "migration_runs" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"status" text NOT NULL,
	"requested_by" uuid NOT NULL,
	"survey" jsonb,
	"report" jsonb,
	"failure" text,
	"approval_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "migration_runs_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "migration_runs_status_is_known" CHECK ("migration_runs"."status" in ('surveying', 'surveyed', 'importing', 'done', 'failed')),
	CONSTRAINT "migration_runs_import_is_approved" CHECK ("migration_runs"."status" not in ('importing', 'done') or "migration_runs"."approval_id" is not null),
	CONSTRAINT "migration_runs_survey_is_an_object" CHECK ("migration_runs"."survey" is null or jsonb_typeof("migration_runs"."survey") = 'object'),
	CONSTRAINT "migration_runs_report_is_an_object" CHECK ("migration_runs"."report" is null or jsonb_typeof("migration_runs"."report") = 'object')
);
--> statement-breakpoint
ALTER TABLE "migration_records" ADD CONSTRAINT "migration_records_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "migration_records" ADD CONSTRAINT "migration_records_run_fk" FOREIGN KEY ("studio_id","run_id") REFERENCES "public"."migration_runs"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "migration_runs" ADD CONSTRAINT "migration_runs_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "migration_runs_newest" ON "migration_runs" USING btree ("studio_id","created_at");