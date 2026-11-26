CREATE TABLE "automation_runs" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"automation_id" uuid NOT NULL,
	"trigger_key" text NOT NULL,
	"task_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "automation_runs_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "automation_runs_once" UNIQUE("studio_id","automation_id","trigger_key")
);
--> statement-breakpoint
CREATE TABLE "automations" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"name" text NOT NULL,
	"trigger" text NOT NULL,
	"action" jsonb NOT NULL,
	"enabled" text DEFAULT 'on' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "automations_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "automations_name_is_not_empty" CHECK (length(btrim("automations"."name")) > 0),
	CONSTRAINT "automations_trigger_is_known" CHECK ("automations"."trigger" in ('booking-confirmed', 'enquiry-received', 'contract-executed')),
	CONSTRAINT "automations_enabled_is_known" CHECK ("automations"."enabled" in ('on', 'off'))
);
--> statement-breakpoint
CREATE TABLE "client_messages" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"client_id" uuid,
	"direction" text NOT NULL,
	"from_address" text NOT NULL,
	"to_address" text NOT NULL,
	"subject" text NOT NULL,
	"text" text NOT NULL,
	"provider_id" text,
	"send_id" uuid,
	"at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_messages_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "client_messages_received_once" UNIQUE("studio_id","provider_id"),
	CONSTRAINT "client_messages_direction_is_known" CHECK ("client_messages"."direction" in ('in', 'out')),
	CONSTRAINT "client_messages_fit" CHECK (length("client_messages"."subject") <= 500 and length("client_messages"."text") <= 100000)
);
--> statement-breakpoint
CREATE TABLE "email_templates" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"name" text NOT NULL,
	"locale" text NOT NULL,
	"kind" text NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_templates_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "email_templates_name_is_not_empty" CHECK (length(btrim("email_templates"."name")) > 0),
	CONSTRAINT "email_templates_locale_is_known" CHECK ("email_templates"."locale" in ('de', 'en')),
	CONSTRAINT "email_templates_kind_is_known" CHECK ("email_templates"."kind" in ('service', 'marketing')),
	CONSTRAINT "email_templates_fit" CHECK (length(btrim("email_templates"."subject")) between 1 and 200 and length("email_templates"."body") <= 20000)
);
--> statement-breakpoint
CREATE TABLE "mail_addresses" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mail_addresses_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "mail_addresses_one_per_client" UNIQUE("studio_id","client_id"),
	CONSTRAINT "mail_addresses_token_once" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "sending_domains" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"domain" text NOT NULL,
	"provider_id" text,
	"status" text NOT NULL,
	"records" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"checked_at" timestamp with time zone,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sending_domains_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "sending_domains_one_per_studio" UNIQUE("studio_id"),
	CONSTRAINT "sending_domains_domain_once" UNIQUE("domain"),
	CONSTRAINT "sending_domains_status_is_known" CHECK ("sending_domains"."status" in ('requested', 'pending', 'verified', 'failed')),
	CONSTRAINT "sending_domains_domain_is_one" CHECK ("sending_domains"."domain" ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$')
);
--> statement-breakpoint
CREATE TABLE "sequence_enrollments" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"sequence_id" uuid NOT NULL,
	"client_id" uuid,
	"lead_id" uuid,
	"appointment_id" uuid,
	"trigger_key" text NOT NULL,
	"triggered_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sequence_enrollments_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "sequence_enrollments_once" UNIQUE("studio_id","sequence_id","trigger_key"),
	CONSTRAINT "sequence_enrollments_someone" CHECK ("sequence_enrollments"."client_id" is not null or "sequence_enrollments"."lead_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "sequence_sends" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"enrollment_id" uuid NOT NULL,
	"step_key" text NOT NULL,
	"template_id" uuid NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"outcome" text,
	"settled_at" timestamp with time zone,
	"unsubscribe_token_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sequence_sends_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "sequence_sends_once_per_step" UNIQUE("studio_id","enrollment_id","step_key"),
	CONSTRAINT "sequence_sends_unsubscribe_token" UNIQUE("unsubscribe_token_hash"),
	CONSTRAINT "sequence_sends_settled_has_its_outcome" CHECK (("sequence_sends"."outcome" is null) = ("sequence_sends"."settled_at" is null))
);
--> statement-breakpoint
CREATE TABLE "sequences" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"name" text NOT NULL,
	"trigger" text NOT NULL,
	"steps" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"enabled_approval_id" uuid,
	"enabled_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sequences_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "sequences_name_is_not_empty" CHECK (length(btrim("sequences"."name")) > 0),
	CONSTRAINT "sequences_trigger_is_known" CHECK ("sequences"."trigger" in ('booking-confirmed', 'enquiry-received')),
	CONSTRAINT "sequences_enabled_has_its_approval" CHECK (("sequences"."enabled_approval_id" is null) = ("sequences"."enabled_at" is null))
);
--> statement-breakpoint
CREATE TABLE "tasks" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"title" text NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"due_on" date,
	"assignee_id" uuid,
	"client_id" uuid,
	"automation_id" uuid,
	"done_at" timestamp with time zone,
	"created_by_type" text NOT NULL,
	"created_by_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tasks_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "tasks_title_fits" CHECK (length(btrim("tasks"."title")) between 1 and 200),
	CONSTRAINT "tasks_notes_fit" CHECK (length("tasks"."notes") <= 4000)
);
--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "marketing_opt_out_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "automation_runs" ADD CONSTRAINT "automation_runs_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "automation_runs" ADD CONSTRAINT "automation_runs_automation_fk" FOREIGN KEY ("studio_id","automation_id") REFERENCES "public"."automations"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "automation_runs" ADD CONSTRAINT "automation_runs_task_fk" FOREIGN KEY ("studio_id","task_id") REFERENCES "public"."tasks"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "automations" ADD CONSTRAINT "automations_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_messages" ADD CONSTRAINT "client_messages_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_messages" ADD CONSTRAINT "client_messages_client_fk" FOREIGN KEY ("studio_id","client_id") REFERENCES "public"."clients"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_templates" ADD CONSTRAINT "email_templates_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mail_addresses" ADD CONSTRAINT "mail_addresses_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mail_addresses" ADD CONSTRAINT "mail_addresses_client_fk" FOREIGN KEY ("studio_id","client_id") REFERENCES "public"."clients"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sending_domains" ADD CONSTRAINT "sending_domains_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sequence_enrollments" ADD CONSTRAINT "sequence_enrollments_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sequence_enrollments" ADD CONSTRAINT "sequence_enrollments_sequence_fk" FOREIGN KEY ("studio_id","sequence_id") REFERENCES "public"."sequences"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sequence_enrollments" ADD CONSTRAINT "sequence_enrollments_client_fk" FOREIGN KEY ("studio_id","client_id") REFERENCES "public"."clients"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sequence_enrollments" ADD CONSTRAINT "sequence_enrollments_lead_fk" FOREIGN KEY ("studio_id","lead_id") REFERENCES "public"."leads"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sequence_enrollments" ADD CONSTRAINT "sequence_enrollments_appointment_fk" FOREIGN KEY ("studio_id","appointment_id") REFERENCES "public"."appointments"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sequence_sends" ADD CONSTRAINT "sequence_sends_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sequence_sends" ADD CONSTRAINT "sequence_sends_enrollment_fk" FOREIGN KEY ("studio_id","enrollment_id") REFERENCES "public"."sequence_enrollments"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sequence_sends" ADD CONSTRAINT "sequence_sends_template_fk" FOREIGN KEY ("studio_id","template_id") REFERENCES "public"."email_templates"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sequences" ADD CONSTRAINT "sequences_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_client_fk" FOREIGN KEY ("studio_id","client_id") REFERENCES "public"."clients"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "client_messages_client_idx" ON "client_messages" USING btree ("studio_id","client_id","at");--> statement-breakpoint
CREATE INDEX "sequence_sends_due_idx" ON "sequence_sends" USING btree ("due_at");--> statement-breakpoint
CREATE INDEX "tasks_open_idx" ON "tasks" USING btree ("studio_id","done_at","due_on");