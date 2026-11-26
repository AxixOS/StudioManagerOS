CREATE TABLE "contract_files" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"contract_id" uuid NOT NULL,
	"storage_key" text NOT NULL,
	"sha256" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contract_files_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "contract_files_once" UNIQUE("studio_id","contract_id"),
	CONSTRAINT "contract_files_sha256" CHECK ("contract_files"."sha256" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
CREATE TABLE "contract_signatures" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"contract_id" uuid NOT NULL,
	"party" text NOT NULL,
	"signer_name" text NOT NULL,
	"viewer_id" uuid,
	"user_id" uuid,
	"method" text NOT NULL,
	"mark" text NOT NULL,
	"consent" text NOT NULL,
	"content_hash" text NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"signed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contract_signatures_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "contract_signatures_once_per_party" UNIQUE("contract_id","party"),
	CONSTRAINT "contract_signatures_party_is_known" CHECK ("contract_signatures"."party" in ('client', 'studio')),
	CONSTRAINT "contract_signatures_method_is_known" CHECK ("contract_signatures"."method" in ('drawn', 'typed')),
	CONSTRAINT "contract_signatures_mark_fits" CHECK (length("contract_signatures"."mark") between 2 and 3000
          and ("contract_signatures"."method" = 'drawn' or length("contract_signatures"."mark") <= 120)),
	CONSTRAINT "contract_signatures_signer_is_named" CHECK (("contract_signatures"."party" = 'client' and "contract_signatures"."viewer_id" is not null and "contract_signatures"."user_id" is null)
          or ("contract_signatures"."party" = 'studio' and "contract_signatures"."user_id" is not null and "contract_signatures"."viewer_id" is null)),
	CONSTRAINT "contract_signatures_hash_is_sha256" CHECK ("contract_signatures"."content_hash" ~ '^[a-f0-9]{64}$'),
	CONSTRAINT "contract_signatures_evidence_fits" CHECK (coalesce(length("contract_signatures"."ip_address"), 0) <= 64
          and coalesce(length("contract_signatures"."user_agent"), 0) <= 512)
);
--> statement-breakpoint
CREATE TABLE "contract_templates" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"name" text NOT NULL,
	"locale" text NOT NULL,
	"body" text NOT NULL,
	"starter" text,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contract_templates_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "contract_templates_name_is_not_empty" CHECK (length(btrim("contract_templates"."name")) > 0),
	CONSTRAINT "contract_templates_locale_is_known" CHECK ("contract_templates"."locale" in ('de', 'en')),
	CONSTRAINT "contract_templates_body_fits" CHECK (length("contract_templates"."body") <= 60000)
);
--> statement-breakpoint
CREATE TABLE "contracts" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"template_id" uuid,
	"appointment_id" uuid,
	"ref" text NOT NULL,
	"title" text NOT NULL,
	"locale" text NOT NULL,
	"body" text NOT NULL,
	"values" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"blocks" jsonb,
	"content_hash" text,
	"sent_at" timestamp with time zone,
	"send_approval_id" uuid,
	"open_until" timestamp with time zone,
	"declined_at" timestamp with time zone,
	"decline_reason" text,
	"closed_at" timestamp with time zone,
	"executed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "contracts_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "contracts_ref_key" UNIQUE("ref"),
	CONSTRAINT "contracts_ref_is_a_token" CHECK ("contracts"."ref" ~ '^[a-f0-9]{32}$'),
	CONSTRAINT "contracts_title_is_not_empty" CHECK (length(btrim("contracts"."title")) > 0),
	CONSTRAINT "contracts_locale_is_known" CHECK ("contracts"."locale" in ('de', 'en')),
	CONSTRAINT "contracts_status_is_known" CHECK ("contracts"."status" in ('draft', 'sent', 'signed', 'executed', 'declined', 'expired')),
	CONSTRAINT "contracts_sent_has_its_snapshot" CHECK (("contracts"."status" = 'draft') = ("contracts"."content_hash" is null)
          and ("contracts"."content_hash" is null) = ("contracts"."blocks" is null)
          and ("contracts"."content_hash" is null) = ("contracts"."sent_at" is null)),
	CONSTRAINT "contracts_hash_is_sha256" CHECK ("contracts"."content_hash" is null or "contracts"."content_hash" ~ '^[a-f0-9]{64}$'),
	CONSTRAINT "contracts_decline_reason_fits" CHECK ("contracts"."decline_reason" is null or length("contracts"."decline_reason") <= 1000)
);
--> statement-breakpoint
CREATE TABLE "questionnaire_requests" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"questionnaire_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"ref" text NOT NULL,
	"title" text NOT NULL,
	"intro" text NOT NULL,
	"questions" jsonb NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	"send_approval_id" uuid NOT NULL,
	"open_until" timestamp with time zone NOT NULL,
	"reminded_at" timestamp with time zone,
	"answers" jsonb,
	"answered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "questionnaire_requests_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "questionnaire_requests_ref_key" UNIQUE("ref"),
	CONSTRAINT "questionnaire_requests_ref_is_a_token" CHECK ("questionnaire_requests"."ref" ~ '^[a-f0-9]{32}$'),
	CONSTRAINT "questionnaire_requests_answered_once" CHECK (("questionnaire_requests"."answers" is null) = ("questionnaire_requests"."answered_at" is null))
);
--> statement-breakpoint
CREATE TABLE "questionnaires" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"title" text NOT NULL,
	"intro" text DEFAULT '' NOT NULL,
	"questions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "questionnaires_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "questionnaires_title_is_not_empty" CHECK (length(btrim("questionnaires"."title")) > 0),
	CONSTRAINT "questionnaires_intro_fits" CHECK (length("questionnaires"."intro") <= 2000)
);
--> statement-breakpoint
ALTER TABLE "portal_links" DROP CONSTRAINT "portal_links_kind_is_known";--> statement-breakpoint
ALTER TABLE "contract_files" ADD CONSTRAINT "contract_files_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract_files" ADD CONSTRAINT "contract_files_contract_fk" FOREIGN KEY ("studio_id","contract_id") REFERENCES "public"."contracts"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract_signatures" ADD CONSTRAINT "contract_signatures_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract_signatures" ADD CONSTRAINT "contract_signatures_contract_fk" FOREIGN KEY ("studio_id","contract_id") REFERENCES "public"."contracts"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract_templates" ADD CONSTRAINT "contract_templates_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_client_fk" FOREIGN KEY ("studio_id","client_id") REFERENCES "public"."clients"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_template_fk" FOREIGN KEY ("studio_id","template_id") REFERENCES "public"."contract_templates"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_appointment_fk" FOREIGN KEY ("studio_id","appointment_id") REFERENCES "public"."appointments"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questionnaire_requests" ADD CONSTRAINT "questionnaire_requests_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questionnaire_requests" ADD CONSTRAINT "questionnaire_requests_questionnaire_fk" FOREIGN KEY ("studio_id","questionnaire_id") REFERENCES "public"."questionnaires"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questionnaire_requests" ADD CONSTRAINT "questionnaire_requests_client_fk" FOREIGN KEY ("studio_id","client_id") REFERENCES "public"."clients"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questionnaires" ADD CONSTRAINT "questionnaires_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "contracts_client_idx" ON "contracts" USING btree ("studio_id","client_id");--> statement-breakpoint
CREATE INDEX "contracts_open_idx" ON "contracts" USING btree ("status","open_until");--> statement-breakpoint
CREATE INDEX "questionnaire_requests_client_idx" ON "questionnaire_requests" USING btree ("studio_id","client_id");--> statement-breakpoint
CREATE INDEX "questionnaire_requests_open_idx" ON "questionnaire_requests" USING btree ("open_until");--> statement-breakpoint
ALTER TABLE "portal_links" ADD CONSTRAINT "portal_links_kind_is_known" CHECK ("portal_links"."kind" in ('asked', 'gallery', 'reminder', 'contract', 'questionnaire', 'questionnaire-reminder'));