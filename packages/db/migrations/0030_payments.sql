CREATE TABLE "checkouts" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"amount_minor" integer NOT NULL,
	"currency" text NOT NULL,
	"balance_version" integer NOT NULL,
	"status" text DEFAULT 'requested' NOT NULL,
	"sealed_return" text NOT NULL,
	"session_id" text,
	"url" text,
	"expires_at" timestamp with time zone,
	"payment_intent_id" text,
	"payment_id" uuid,
	"failure" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "checkouts_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "checkouts_session_id_key" UNIQUE("session_id"),
	CONSTRAINT "checkouts_one_payment" UNIQUE("studio_id","payment_id"),
	CONSTRAINT "checkouts_amount" CHECK ("checkouts"."amount_minor" > 0),
	CONSTRAINT "checkouts_status_is_known" CHECK ("checkouts"."status" in ('requested', 'open', 'paid', 'expired', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "document_shares" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"approval_id" uuid NOT NULL,
	"token_hash" text,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "document_shares_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "document_shares_token_hash_key" UNIQUE("token_hash"),
	CONSTRAINT "document_shares_one_per_document" UNIQUE("studio_id","document_id")
);
--> statement-breakpoint
CREATE TABLE "refunds" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"amount_minor" integer NOT NULL,
	"currency" text NOT NULL,
	"status" text DEFAULT 'requested' NOT NULL,
	"stripe_refund_id" text,
	"approval_id" uuid NOT NULL,
	"credit_note_id" uuid,
	"failure" text,
	"requested_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"settled_at" timestamp with time zone,
	CONSTRAINT "refunds_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "refunds_stripe_refund_id_key" UNIQUE("stripe_refund_id"),
	CONSTRAINT "refunds_amount" CHECK ("refunds"."amount_minor" > 0),
	CONSTRAINT "refunds_status_is_known" CHECK ("refunds"."status" in ('requested', 'pending', 'succeeded', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "stripe_accounts" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"account_id" text,
	"card_payments" text DEFAULT 'inactive' NOT NULL,
	"requirements_due" integer DEFAULT 0 NOT NULL,
	"link_requested_at" timestamp with time zone,
	"onboarding_url" text,
	"onboarding_url_expires_at" timestamp with time zone,
	"failure" text,
	"connected_by" text NOT NULL,
	"checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stripe_accounts_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "stripe_accounts_one_per_studio" UNIQUE("studio_id"),
	CONSTRAINT "stripe_accounts_account_id_key" UNIQUE("account_id"),
	CONSTRAINT "stripe_accounts_card_payments_is_known" CHECK ("stripe_accounts"."card_payments" in ('inactive', 'pending', 'active'))
);
--> statement-breakpoint
CREATE TABLE "stripe_events" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"account_id" text NOT NULL,
	"event_id" text NOT NULL,
	"type" text NOT NULL,
	"facts" jsonb NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	"outcome" text,
	CONSTRAINT "stripe_events_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "stripe_events_once" UNIQUE("account_id","event_id")
);
--> statement-breakpoint
ALTER TABLE "invoice_settings" ADD COLUMN "receipts_approval_id" uuid;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "receipt_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "checkouts" ADD CONSTRAINT "checkouts_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkouts" ADD CONSTRAINT "checkouts_document_fk" FOREIGN KEY ("studio_id","document_id") REFERENCES "public"."documents"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkouts" ADD CONSTRAINT "checkouts_payment_fk" FOREIGN KEY ("studio_id","payment_id") REFERENCES "public"."payments"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_shares" ADD CONSTRAINT "document_shares_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_shares" ADD CONSTRAINT "document_shares_document_fk" FOREIGN KEY ("studio_id","document_id") REFERENCES "public"."documents"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_fk" FOREIGN KEY ("studio_id","payment_id") REFERENCES "public"."payments"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_document_fk" FOREIGN KEY ("studio_id","document_id") REFERENCES "public"."documents"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_credit_note_fk" FOREIGN KEY ("studio_id","credit_note_id") REFERENCES "public"."documents"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stripe_accounts" ADD CONSTRAINT "stripe_accounts_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stripe_events" ADD CONSTRAINT "stripe_events_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "checkouts_document_idx" ON "checkouts" USING btree ("studio_id","document_id");--> statement-breakpoint
CREATE INDEX "refunds_payment_idx" ON "refunds" USING btree ("studio_id","payment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payments_stripe_once" ON "payments" USING btree ("studio_id","reference") WHERE "payments"."source" = 'stripe';