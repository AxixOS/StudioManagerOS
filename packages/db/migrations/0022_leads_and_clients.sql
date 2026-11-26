CREATE TABLE "client_imports" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"counts" jsonb NOT NULL,
	"imported_by_type" text NOT NULL,
	"imported_by_id" text NOT NULL,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	"undone_at" timestamp with time zone,
	CONSTRAINT "client_imports_studio_id_id_key" UNIQUE("studio_id","id")
);
--> statement-breakpoint
CREATE TABLE "client_merges" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"survivor_id" uuid NOT NULL,
	"merged_id" uuid NOT NULL,
	"survivor_before" jsonb NOT NULL,
	"moved" jsonb NOT NULL,
	"merged_by_type" text NOT NULL,
	"merged_by_id" text NOT NULL,
	"merged_at" timestamp with time zone DEFAULT now() NOT NULL,
	"undone_at" timestamp with time zone,
	CONSTRAINT "client_merges_studio_id_id_key" UNIQUE("studio_id","id")
);
--> statement-breakpoint
CREATE TABLE "clients" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"first_name" text DEFAULT '' NOT NULL,
	"last_name" text DEFAULT '' NOT NULL,
	"email" text,
	"email_key" text,
	"phone" text,
	"phone_key" text,
	"street" text,
	"postcode" text,
	"city" text,
	"country" text,
	"company_id" uuid,
	"lead_source_id" uuid,
	"notes" text,
	"status" text DEFAULT 'active' NOT NULL,
	"merged_into_id" uuid,
	"created_by_type" text NOT NULL,
	"created_by_id" text NOT NULL,
	"import_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "clients_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "clients_has_a_name" CHECK (length(btrim("clients"."first_name")) + length(btrim("clients"."last_name")) > 0),
	CONSTRAINT "clients_status_is_known" CHECK ("clients"."status" in ('active', 'inactive')),
	CONSTRAINT "clients_not_merged_into_itself" CHECK ("clients"."merged_into_id" is distinct from "clients"."id")
);
--> statement-breakpoint
CREATE TABLE "companies" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"name" text NOT NULL,
	"vat_id" text,
	"email" text,
	"phone" text,
	"street" text,
	"postcode" text,
	"city" text,
	"country" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "companies_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "companies_name_is_not_empty" CHECK (length(btrim("companies"."name")) > 0)
);
--> statement-breakpoint
CREATE TABLE "form_sends" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"sender" text NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "form_sends_studio_id_id_key" UNIQUE("studio_id","id")
);
--> statement-breakpoint
CREATE TABLE "lead_blocks" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"value" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lead_blocks_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "lead_blocks_once" UNIQUE("studio_id","kind","value"),
	CONSTRAINT "lead_blocks_kind_is_known" CHECK ("lead_blocks"."kind" in ('email', 'domain', 'word')),
	CONSTRAINT "lead_blocks_value_is_lower_case" CHECK ("lead_blocks"."value" = lower(btrim("lead_blocks"."value"))),
	CONSTRAINT "lead_blocks_value_is_not_empty" CHECK (length("lead_blocks"."value") > 0)
);
--> statement-breakpoint
CREATE TABLE "leads" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"form" text NOT NULL,
	"status" text DEFAULT 'new' NOT NULL,
	"suspect" boolean DEFAULT false NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_key" text NOT NULL,
	"phone" text,
	"company_name" text,
	"message" text,
	"preferred_date" date,
	"page_path" text,
	"campaign" jsonb,
	"lead_source_id" uuid,
	"client_id" uuid,
	"created_by_type" text NOT NULL,
	"created_by_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"converted_at" timestamp with time zone,
	CONSTRAINT "leads_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "leads_form_is_known" CHECK ("leads"."form" in ('contact', 'waiting-list', 'manual')),
	CONSTRAINT "leads_status_is_known" CHECK ("leads"."status" in ('new', 'contacted', 'converted', 'archived')),
	CONSTRAINT "leads_name_is_not_empty" CHECK (length(btrim("leads"."name")) > 0),
	CONSTRAINT "leads_email_is_not_empty" CHECK (length(btrim("leads"."email")) > 0),
	CONSTRAINT "leads_converted_names_its_client" CHECK (("leads"."status" = 'converted') = ("leads"."client_id" is not null and "leads"."converted_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "client_imports" ADD CONSTRAINT "client_imports_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_merges" ADD CONSTRAINT "client_merges_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_merges" ADD CONSTRAINT "client_merges_survivor_fk" FOREIGN KEY ("studio_id","survivor_id") REFERENCES "public"."clients"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_merges" ADD CONSTRAINT "client_merges_merged_fk" FOREIGN KEY ("studio_id","merged_id") REFERENCES "public"."clients"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_company_fk" FOREIGN KEY ("studio_id","company_id") REFERENCES "public"."companies"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_lead_source_fk" FOREIGN KEY ("studio_id","lead_source_id") REFERENCES "public"."lead_sources"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_import_fk" FOREIGN KEY ("studio_id","import_id") REFERENCES "public"."client_imports"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_merged_into_fk" FOREIGN KEY ("studio_id","merged_into_id") REFERENCES "public"."clients"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "companies" ADD CONSTRAINT "companies_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "form_sends" ADD CONSTRAINT "form_sends_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_blocks" ADD CONSTRAINT "lead_blocks_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_lead_source_fk" FOREIGN KEY ("studio_id","lead_source_id") REFERENCES "public"."lead_sources"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_client_fk" FOREIGN KEY ("studio_id","client_id") REFERENCES "public"."clients"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "clients_email_key_idx" ON "clients" USING btree ("studio_id","email_key");--> statement-breakpoint
CREATE INDEX "clients_phone_key_idx" ON "clients" USING btree ("studio_id","phone_key");--> statement-breakpoint
CREATE INDEX "clients_company_idx" ON "clients" USING btree ("studio_id","company_id");--> statement-breakpoint
CREATE INDEX "companies_name_idx" ON "companies" USING btree ("studio_id",lower("name"));--> statement-breakpoint
CREATE INDEX "form_sends_sender_idx" ON "form_sends" USING btree ("studio_id","sender","sent_at");--> statement-breakpoint
CREATE INDEX "leads_list_idx" ON "leads" USING btree ("studio_id","status","created_at");--> statement-breakpoint
CREATE INDEX "leads_email_key_idx" ON "leads" USING btree ("studio_id","email_key","created_at");