CREATE TABLE "calendar_busy" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	CONSTRAINT "calendar_busy_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "calendar_busy_ends_after_start" CHECK ("calendar_busy"."ends_at" > "calendar_busy"."starts_at")
);
--> statement-breakpoint
CREATE TABLE "calendar_connections" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"status" text DEFAULT 'connecting' NOT NULL,
	"sealed_code" text,
	"sealed_token" text,
	"redirect_uri" text NOT NULL,
	"last_read_at" timestamp with time zone,
	"failure" text,
	"connected_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "calendar_connections_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "calendar_connections_one_per_studio" UNIQUE("studio_id"),
	CONSTRAINT "calendar_connections_status_is_known" CHECK ("calendar_connections"."status" in ('connecting', 'connected', 'failing'))
);
--> statement-breakpoint
ALTER TABLE "calendar_busy" ADD CONSTRAINT "calendar_busy_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_connections" ADD CONSTRAINT "calendar_connections_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "calendar_busy_when_idx" ON "calendar_busy" USING btree ("studio_id","starts_at");