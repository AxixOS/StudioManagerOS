CREATE TABLE "data_exports" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"requested_by" uuid NOT NULL,
	"approval_id" uuid NOT NULL,
	"status" text DEFAULT 'building' NOT NULL,
	"object_key" text,
	"byte_size" bigint,
	"ready_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "data_exports_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "data_exports_status_is_known" CHECK ("data_exports"."status" in ('building', 'ready', 'failed')),
	CONSTRAINT "data_exports_ready_has_its_file" CHECK (("data_exports"."status" = 'ready') = ("data_exports"."object_key" is not null and "data_exports"."ready_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "erased_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "data_exports" ADD CONSTRAINT "data_exports_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;