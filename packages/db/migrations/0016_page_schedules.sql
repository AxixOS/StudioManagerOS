CREATE TABLE "page_schedules" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"page_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"publish_at" timestamp with time zone NOT NULL,
	"created_by_type" text NOT NULL,
	"created_by_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "page_schedules_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "page_schedules_one_per_page" UNIQUE("studio_id","page_id")
);
--> statement-breakpoint
ALTER TABLE "page_schedules" ADD CONSTRAINT "page_schedules_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_schedules" ADD CONSTRAINT "page_schedules_page_fk" FOREIGN KEY ("studio_id","page_id") REFERENCES "public"."pages"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_schedules" ADD CONSTRAINT "page_schedules_version_fk" FOREIGN KEY ("studio_id","page_id","version_id") REFERENCES "public"."page_versions"("studio_id","page_id","id") ON DELETE no action ON UPDATE no action;