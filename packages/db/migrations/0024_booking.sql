CREATE TABLE "appointments" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"booking_type_id" uuid,
	"client_id" uuid,
	"lead_id" uuid,
	"title" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"location" text,
	"notes" text,
	"status" text DEFAULT 'confirmed' NOT NULL,
	"source" text NOT NULL,
	"manage_token_hash" text,
	"confirmation_sent_at" timestamp with time zone,
	"reminder_sent_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancelled_by_type" text,
	"created_by_type" text NOT NULL,
	"created_by_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "appointments_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "appointments_title_is_not_empty" CHECK (length(btrim("appointments"."title")) > 0),
	CONSTRAINT "appointments_ends_after_start" CHECK ("appointments"."ends_at" > "appointments"."starts_at"),
	CONSTRAINT "appointments_status_is_known" CHECK ("appointments"."status" in ('confirmed', 'cancelled')),
	CONSTRAINT "appointments_source_is_known" CHECK ("appointments"."source" in ('booking', 'manual')),
	CONSTRAINT "appointments_cancelled_says_when" CHECK (("appointments"."status" = 'cancelled') = ("appointments"."cancelled_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "blocked_times" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "blocked_times_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "blocked_times_ends_after_start" CHECK ("blocked_times"."ends_at" > "blocked_times"."starts_at")
);
--> statement-breakpoint
CREATE TABLE "booking_types" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"duration_minutes" integer NOT NULL,
	"buffer_before_minutes" integer DEFAULT 0 NOT NULL,
	"buffer_after_minutes" integer DEFAULT 0 NOT NULL,
	"notice_minutes" integer DEFAULT 1440 NOT NULL,
	"horizon_days" integer DEFAULT 90 NOT NULL,
	"daily_cap" integer,
	"step_minutes" integer DEFAULT 60 NOT NULL,
	"location" text,
	"amount_minor" integer,
	"currency" text,
	"cancel_until_hours" integer DEFAULT 48 NOT NULL,
	"bookable" boolean DEFAULT true NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "booking_types_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "booking_types_name_is_not_empty" CHECK (length(btrim("booking_types"."name")) > 0),
	CONSTRAINT "booking_types_duration" CHECK ("booking_types"."duration_minutes" between 5 and 1440),
	CONSTRAINT "booking_types_buffers" CHECK ("booking_types"."buffer_before_minutes" between 0 and 480 and "booking_types"."buffer_after_minutes" between 0 and 480),
	CONSTRAINT "booking_types_notice" CHECK ("booking_types"."notice_minutes" between 0 and 43200),
	CONSTRAINT "booking_types_horizon" CHECK ("booking_types"."horizon_days" between 1 and 730),
	CONSTRAINT "booking_types_cap" CHECK ("booking_types"."daily_cap" is null or "booking_types"."daily_cap" between 1 and 50),
	CONSTRAINT "booking_types_step" CHECK ("booking_types"."step_minutes" between 5 and 240),
	CONSTRAINT "booking_types_cancel_until" CHECK ("booking_types"."cancel_until_hours" between 0 and 720),
	CONSTRAINT "booking_types_price_is_whole" CHECK (("booking_types"."amount_minor" is null and "booking_types"."currency" is null) or (coalesce("booking_types"."amount_minor", 0) > 0 and coalesce("booking_types"."currency", '') ~ '^[A-Z]{3}$'))
);
--> statement-breakpoint
CREATE TABLE "opening_hours" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"weekday" integer NOT NULL,
	"start_minute" integer NOT NULL,
	"end_minute" integer NOT NULL,
	CONSTRAINT "opening_hours_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "opening_hours_weekday" CHECK ("opening_hours"."weekday" between 1 and 7),
	CONSTRAINT "opening_hours_window" CHECK ("opening_hours"."start_minute" >= 0 and "opening_hours"."end_minute" <= 1440 and "opening_hours"."start_minute" < "opening_hours"."end_minute")
);
--> statement-breakpoint
ALTER TABLE "leads" DROP CONSTRAINT "leads_form_is_known";--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_booking_type_fk" FOREIGN KEY ("studio_id","booking_type_id") REFERENCES "public"."booking_types"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_client_fk" FOREIGN KEY ("studio_id","client_id") REFERENCES "public"."clients"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_lead_fk" FOREIGN KEY ("studio_id","lead_id") REFERENCES "public"."leads"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blocked_times" ADD CONSTRAINT "blocked_times_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_types" ADD CONSTRAINT "booking_types_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opening_hours" ADD CONSTRAINT "opening_hours_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "appointments_manage_token" ON "appointments" USING btree ("manage_token_hash");--> statement-breakpoint
CREATE INDEX "appointments_when_idx" ON "appointments" USING btree ("studio_id","starts_at");--> statement-breakpoint
CREATE INDEX "blocked_times_when_idx" ON "blocked_times" USING btree ("studio_id","starts_at");--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_form_is_known" CHECK ("leads"."form" in ('contact', 'waiting-list', 'booking', 'manual'));