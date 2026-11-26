CREATE TABLE "lab_accounts" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"lab" text DEFAULT 'whcc' NOT NULL,
	"sealed_key" text NOT NULL,
	"status" text DEFAULT 'connecting' NOT NULL,
	"failure" text,
	"webhook_ref" text NOT NULL,
	"subscription_id" text,
	"sealed_signing_secret" text,
	"connected_by" text NOT NULL,
	"connected_at" timestamp with time zone,
	"catalogue_read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lab_accounts_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "lab_accounts_one_per_studio" UNIQUE("studio_id","lab"),
	CONSTRAINT "lab_accounts_webhook_ref" UNIQUE("webhook_ref"),
	CONSTRAINT "lab_accounts_lab_is_known" CHECK ("lab_accounts"."lab" in ('whcc')),
	CONSTRAINT "lab_accounts_webhook_ref_is_a_token" CHECK ("lab_accounts"."webhook_ref" ~ '^[a-f0-9]{32}$'),
	CONSTRAINT "lab_accounts_status_is_known" CHECK ("lab_accounts"."status" in ('connecting', 'connected', 'failed')),
	CONSTRAINT "lab_accounts_failed_says_why" CHECK (("lab_accounts"."status" = 'failed') = ("lab_accounts"."failure" is not null))
);
--> statement-breakpoint
CREATE TABLE "lab_events" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"lab" text NOT NULL,
	"event_key" text NOT NULL,
	"type" text NOT NULL,
	"facts" jsonb NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	"outcome" text,
	CONSTRAINT "lab_events_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "lab_events_once" UNIQUE("studio_id","lab","event_key")
);
--> statement-breakpoint
CREATE TABLE "print_catalogue" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"lab" text NOT NULL,
	"product_ref" text NOT NULL,
	"name" text NOT NULL,
	"category" text,
	"sizes" jsonb NOT NULL,
	"read_at" timestamp with time zone NOT NULL,
	CONSTRAINT "print_catalogue_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "print_catalogue_once" UNIQUE("studio_id","lab","product_ref"),
	CONSTRAINT "print_catalogue_sizes_is_a_list" CHECK (jsonb_typeof("print_catalogue"."sizes") = 'array')
);
--> statement-breakpoint
CREATE TABLE "print_orders" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"gallery_id" uuid NOT NULL,
	"viewer_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"lab" text NOT NULL,
	"product_ref" text NOT NULL,
	"size_id" text NOT NULL,
	"name" text NOT NULL,
	"size_label" text NOT NULL,
	"quantity" integer NOT NULL,
	"unit_minor" integer NOT NULL,
	"shipping_minor" integer NOT NULL,
	"tax_bp" integer NOT NULL,
	"tax_minor" integer NOT NULL,
	"total_minor" integer NOT NULL,
	"currency" text NOT NULL,
	"ship_to" jsonb NOT NULL,
	"locale" text NOT NULL,
	"status" text DEFAULT 'awaiting_payment' NOT NULL,
	"submission_id" text,
	"lab_order_id" text,
	"carrier" text,
	"tracking_number" text,
	"tracking_url" text,
	"failure" text,
	"paid_at" timestamp with time zone,
	"placed_at" timestamp with time zone,
	"shipped_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "print_orders_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "print_orders_submission_once" UNIQUE("studio_id","submission_id"),
	CONSTRAINT "print_orders_status_is_known" CHECK ("print_orders"."status" in ('awaiting_payment', 'paid', 'placing', 'placed', 'accepted', 'rejected', 'shipped', 'cancelled', 'failed')),
	CONSTRAINT "print_orders_quantity" CHECK ("print_orders"."quantity" between 1 and 20),
	CONSTRAINT "print_orders_total" CHECK ("print_orders"."total_minor" = "print_orders"."unit_minor" * "print_orders"."quantity" + "print_orders"."shipping_minor" + "print_orders"."tax_minor" and "print_orders"."total_minor" > 0),
	CONSTRAINT "print_orders_placed_names_its_submission" CHECK ("print_orders"."status" in ('awaiting_payment', 'paid', 'placing', 'failed') or "print_orders"."submission_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "print_products" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"lab" text NOT NULL,
	"product_ref" text NOT NULL,
	"size_id" text NOT NULL,
	"name" text NOT NULL,
	"size_label" text NOT NULL,
	"price_minor" integer NOT NULL,
	"currency" text NOT NULL,
	"lab_price_minor" integer,
	"lab_price_at" timestamp with time zone,
	"on_sale" boolean DEFAULT true NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "print_products_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "print_products_price" CHECK ("print_products"."price_minor" > 0),
	CONSTRAINT "print_products_currency" CHECK ("print_products"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "print_products_name" CHECK (length(btrim("print_products"."name")) > 0)
);
--> statement-breakpoint
CREATE TABLE "print_settings" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"shipping_minor" integer DEFAULT 0 NOT NULL,
	"tax_bp" integer DEFAULT 0 NOT NULL,
	"return_address" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "print_settings_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "print_settings_one_per_studio" UNIQUE("studio_id"),
	CONSTRAINT "print_settings_shipping" CHECK ("print_settings"."shipping_minor" >= 0),
	CONSTRAINT "print_settings_tax" CHECK ("print_settings"."tax_bp" between 0 and 5000)
);
--> statement-breakpoint
ALTER TABLE "checkouts" DROP CONSTRAINT "checkouts_pays_one_thing";--> statement-breakpoint
ALTER TABLE "checkouts" ADD COLUMN "print_order_id" uuid;--> statement-breakpoint
ALTER TABLE "lab_accounts" ADD CONSTRAINT "lab_accounts_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lab_events" ADD CONSTRAINT "lab_events_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_catalogue" ADD CONSTRAINT "print_catalogue_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_orders" ADD CONSTRAINT "print_orders_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_orders" ADD CONSTRAINT "print_orders_gallery_fk" FOREIGN KEY ("studio_id","gallery_id") REFERENCES "public"."galleries"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_orders" ADD CONSTRAINT "print_orders_viewer_fk" FOREIGN KEY ("studio_id","viewer_id") REFERENCES "public"."portal_viewers"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_orders" ADD CONSTRAINT "print_orders_asset_fk" FOREIGN KEY ("studio_id","asset_id") REFERENCES "public"."assets"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_orders" ADD CONSTRAINT "print_orders_product_fk" FOREIGN KEY ("studio_id","product_id") REFERENCES "public"."print_products"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_products" ADD CONSTRAINT "print_products_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_settings" ADD CONSTRAINT "print_settings_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "print_orders_viewer_idx" ON "print_orders" USING btree ("studio_id","viewer_id","created_at");--> statement-breakpoint
CREATE INDEX "print_orders_status_idx" ON "print_orders" USING btree ("studio_id","status");--> statement-breakpoint
ALTER TABLE "checkouts" ADD CONSTRAINT "checkouts_print_order_fk" FOREIGN KEY ("studio_id","print_order_id") REFERENCES "public"."print_orders"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkouts" ADD CONSTRAINT "checkouts_pays_one_thing" CHECK (num_nonnulls("checkouts"."document_id", "checkouts"."voucher_order_id", "checkouts"."print_order_id") = 1);