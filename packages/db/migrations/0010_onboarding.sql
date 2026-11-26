CREATE TABLE "ai_usage" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"payer" text NOT NULL,
	"model" text NOT NULL,
	"input_tokens" integer NOT NULL,
	"output_tokens" integer NOT NULL,
	"cache_read_tokens" integer DEFAULT 0 NOT NULL,
	"cache_write_tokens" integer DEFAULT 0 NOT NULL,
	"cost_micro_usd" bigint NOT NULL,
	"latency_ms" integer NOT NULL,
	"outcome" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_usage_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "ai_usage_payer_is_known" CHECK ("ai_usage"."payer" in ('platform', 'studio')),
	CONSTRAINT "ai_usage_outcome_is_known" CHECK ("ai_usage"."outcome" in ('ok', 'refused', 'invalid', 'max_tokens', 'error')),
	CONSTRAINT "ai_usage_purpose_is_a_name" CHECK ("ai_usage"."purpose" ~ '^[a-z][a-z0-9.-]{2,79}$'),
	CONSTRAINT "ai_usage_counts_are_not_negative" CHECK ("ai_usage"."input_tokens" >= 0 and "ai_usage"."output_tokens" >= 0 and "ai_usage"."cache_read_tokens" >= 0 and "ai_usage"."cache_write_tokens" >= 0 and "ai_usage"."cost_micro_usd" >= 0 and "ai_usage"."latency_ms" >= 0)
);
--> statement-breakpoint
CREATE TABLE "lead_sources" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"name" text NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "lead_sources_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "lead_sources_name_is_not_empty" CHECK (length(btrim("lead_sources"."name")) > 0)
);
--> statement-breakpoint
CREATE TABLE "onboarding_events" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"code" text NOT NULL,
	"facts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "onboarding_events_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "onboarding_events_run_seq_key" UNIQUE("run_id","seq"),
	CONSTRAINT "onboarding_events_code_is_a_name" CHECK ("onboarding_events"."code" ~ '^[a-z][a-z0-9_.-]{1,59}$'),
	CONSTRAINT "onboarding_events_facts_is_an_object" CHECK (jsonb_typeof("onboarding_events"."facts") = 'object')
);
--> statement-breakpoint
CREATE TABLE "onboarding_pages" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"url" text NOT NULL,
	"title" text NOT NULL,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "onboarding_pages_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "onboarding_pages_run_url_key" UNIQUE("run_id","url")
);
--> statement-breakpoint
CREATE TABLE "onboarding_runs" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"source_url" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"refusal" text,
	"facts" jsonb,
	"summary" jsonb,
	"created_by_type" text NOT NULL,
	"created_by_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "onboarding_runs_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "onboarding_runs_status_is_known" CHECK ("onboarding_runs"."status" in ('queued', 'reading', 'understanding', 'collecting', 'composing', 'ready', 'refused', 'failed')),
	CONSTRAINT "onboarding_runs_refused_says_why" CHECK (("onboarding_runs"."status" = 'refused') = ("onboarding_runs"."refusal" is not null)),
	CONSTRAINT "onboarding_runs_finished_is_final" CHECK (("onboarding_runs"."finished_at" is not null) = ("onboarding_runs"."status" in ('ready', 'refused', 'failed'))),
	CONSTRAINT "onboarding_runs_source_is_web" CHECK ("onboarding_runs"."source_url" ~ '^https?://')
);
--> statement-breakpoint
CREATE TABLE "services" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"price_kind" text,
	"amount_minor" integer,
	"currency" text,
	"position" integer NOT NULL,
	"created_by_type" text NOT NULL,
	"created_by_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "services_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "services_name_is_not_empty" CHECK (length(btrim("services"."name")) > 0),
	CONSTRAINT "services_price_kind_is_known" CHECK ("services"."price_kind" is null or "services"."price_kind" in ('fixed', 'from')),
	CONSTRAINT "services_price_is_whole" CHECK (("services"."price_kind" is null and "services"."amount_minor" is null and "services"."currency" is null) or ("services"."price_kind" is not null and coalesce("services"."amount_minor", 0) > 0 and coalesce("services"."currency", '') ~ '^[A-Z]{3}$'))
);
--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "preview_token_hash" text;--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "preview_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_sources" ADD CONSTRAINT "lead_sources_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "onboarding_events" ADD CONSTRAINT "onboarding_events_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "onboarding_events" ADD CONSTRAINT "onboarding_events_run_fk" FOREIGN KEY ("studio_id","run_id") REFERENCES "public"."onboarding_runs"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "onboarding_pages" ADD CONSTRAINT "onboarding_pages_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "onboarding_pages" ADD CONSTRAINT "onboarding_pages_run_fk" FOREIGN KEY ("studio_id","run_id") REFERENCES "public"."onboarding_runs"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "onboarding_runs" ADD CONSTRAINT "onboarding_runs_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_usage_studio_payer_idx" ON "ai_usage" USING btree ("studio_id","payer");--> statement-breakpoint
CREATE UNIQUE INDEX "lead_sources_name_once_per_studio" ON "lead_sources" USING btree ("studio_id",lower("name")) WHERE "lead_sources"."deleted_at" is null;--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_preview_has_an_end" CHECK (("site_settings"."preview_token_hash" is null) = ("site_settings"."preview_expires_at" is null));--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_preview_is_a_hash" CHECK ("site_settings"."preview_token_hash" is null or "site_settings"."preview_token_hash" ~ '^[a-f0-9]{64}$');