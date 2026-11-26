CREATE TABLE "document_counters" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"year" integer NOT NULL,
	"last" integer NOT NULL,
	CONSTRAINT "document_counters_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "document_counters_one_series" UNIQUE("studio_id","kind","year"),
	CONSTRAINT "document_counters_last" CHECK ("document_counters"."last" >= 1)
);
--> statement-breakpoint
CREATE TABLE "document_files" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"storage_key" text NOT NULL,
	"sha256" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"made_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "document_files_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "document_files_one_per_document" UNIQUE("document_id"),
	CONSTRAINT "document_files_sha256" CHECK ("document_files"."sha256" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "document_lines" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"description" text NOT NULL,
	"quantity_milli" integer DEFAULT 1000 NOT NULL,
	"unit_price_minor" integer NOT NULL,
	"rate_bp" integer NOT NULL,
	"discount_minor" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "document_lines_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "document_lines_quantity" CHECK ("document_lines"."quantity_milli" between 1 and 100000000),
	CONSTRAINT "document_lines_price" CHECK ("document_lines"."unit_price_minor" >= 0),
	CONSTRAINT "document_lines_rate" CHECK ("document_lines"."rate_bp" between 0 and 10000),
	CONSTRAINT "document_lines_discount" CHECK ("document_lines"."discount_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "document_reminders" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"stage" integer NOT NULL,
	"balance_minor" integer NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "document_reminders_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "document_reminders_once_per_stage" UNIQUE("document_id","stage")
);
--> statement-breakpoint
CREATE TABLE "documents" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"client_id" uuid,
	"appointment_id" uuid,
	"corrects_id" uuid,
	"from_quote_id" uuid,
	"locale" text NOT NULL,
	"currency" text NOT NULL,
	"tax_mode" text NOT NULL,
	"prices_include_tax" boolean NOT NULL,
	"discount_minor" integer DEFAULT 0 NOT NULL,
	"show_company" boolean DEFAULT true NOT NULL,
	"service_from" date,
	"service_until" date,
	"valid_until" date,
	"note" text,
	"number" text,
	"issued_at" timestamp with time zone,
	"issued_by" text,
	"issue_date" date,
	"due_date" date,
	"snapshot" jsonb,
	"gross_minor" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "documents_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "documents_number_per_studio" UNIQUE("studio_id","kind","number"),
	CONSTRAINT "documents_kind_is_known" CHECK ("documents"."kind" in ('invoice', 'credit_note', 'quote')),
	CONSTRAINT "documents_status_is_known" CHECK ("documents"."status" in ('draft', 'issued')),
	CONSTRAINT "documents_tax_mode_is_known" CHECK ("documents"."tax_mode" in ('standard', 'small_business', 'reverse_charge')),
	CONSTRAINT "documents_currency" CHECK ("documents"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "documents_locale" CHECK ("documents"."locale" in ('de', 'en')),
	CONSTRAINT "documents_discount" CHECK ("documents"."discount_minor" >= 0),
	CONSTRAINT "documents_issued_is_whole" CHECK (("documents"."status" = 'issued') = ("documents"."number" is not null and "documents"."issued_at" is not null and "documents"."snapshot" is not null and "documents"."issue_date" is not null)),
	CONSTRAINT "documents_credit_note_corrects" CHECK (("documents"."kind" = 'credit_note') = ("documents"."corrects_id" is not null)),
	CONSTRAINT "documents_issued_is_never_deleted" CHECK ("documents"."deleted_at" is null or "documents"."status" = 'draft')
);
--> statement-breakpoint
CREATE TABLE "invoice_settings" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"country" text DEFAULT 'AT' NOT NULL,
	"tax_mode" text DEFAULT 'standard' NOT NULL,
	"prices_include_tax" boolean DEFAULT true NOT NULL,
	"payment_terms_days" integer DEFAULT 14 NOT NULL,
	"account_holder" text,
	"iban" text,
	"bic" text,
	"reminders_approval_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoice_settings_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "invoice_settings_one_per_studio" UNIQUE("studio_id"),
	CONSTRAINT "invoice_settings_country" CHECK ("invoice_settings"."country" in ('AT', 'DE', 'GB')),
	CONSTRAINT "invoice_settings_tax_mode" CHECK ("invoice_settings"."tax_mode" in ('standard', 'small_business')),
	CONSTRAINT "invoice_settings_terms" CHECK ("invoice_settings"."payment_terms_days" between 0 and 120)
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"amount_minor" integer NOT NULL,
	"currency" text NOT NULL,
	"source" text NOT NULL,
	"method" text NOT NULL,
	"reference" text,
	"received_on" date NOT NULL,
	"recorded_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reversed_at" timestamp with time zone,
	CONSTRAINT "payments_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "payments_amount" CHECK ("payments"."amount_minor" > 0),
	CONSTRAINT "payments_source_is_known" CHECK ("payments"."source" in ('manual', 'stripe'))
);
--> statement-breakpoint
ALTER TABLE "document_counters" ADD CONSTRAINT "document_counters_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_files" ADD CONSTRAINT "document_files_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_files" ADD CONSTRAINT "document_files_document_fk" FOREIGN KEY ("studio_id","document_id") REFERENCES "public"."documents"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_lines" ADD CONSTRAINT "document_lines_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_lines" ADD CONSTRAINT "document_lines_document_fk" FOREIGN KEY ("studio_id","document_id") REFERENCES "public"."documents"("studio_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_reminders" ADD CONSTRAINT "document_reminders_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_reminders" ADD CONSTRAINT "document_reminders_document_fk" FOREIGN KEY ("studio_id","document_id") REFERENCES "public"."documents"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_client_fk" FOREIGN KEY ("studio_id","client_id") REFERENCES "public"."clients"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_appointment_fk" FOREIGN KEY ("studio_id","appointment_id") REFERENCES "public"."appointments"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_corrects_fk" FOREIGN KEY ("studio_id","corrects_id") REFERENCES "public"."documents"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_from_quote_fk" FOREIGN KEY ("studio_id","from_quote_id") REFERENCES "public"."documents"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_settings" ADD CONSTRAINT "invoice_settings_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_document_fk" FOREIGN KEY ("studio_id","document_id") REFERENCES "public"."documents"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_lines_document_idx" ON "document_lines" USING btree ("studio_id","document_id","position");--> statement-breakpoint
CREATE INDEX "documents_list_idx" ON "documents" USING btree ("studio_id","kind","created_at");--> statement-breakpoint
CREATE INDEX "payments_document_idx" ON "payments" USING btree ("studio_id","document_id");