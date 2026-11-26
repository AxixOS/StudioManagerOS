CREATE TABLE "coupons" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"code" text NOT NULL,
	"kind" text NOT NULL,
	"value" integer NOT NULL,
	"currency" text,
	"max_uses" integer,
	"valid_from" date,
	"valid_until" date,
	"product_ids" jsonb,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "coupons_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "coupons_code_once" UNIQUE("studio_id","code"),
	CONSTRAINT "coupons_code_spelling" CHECK ("coupons"."code" ~ '^[A-Z0-9]{3,32}$'),
	CONSTRAINT "coupons_kind_is_known" CHECK ("coupons"."kind" in ('percent', 'amount')),
	CONSTRAINT "coupons_value" CHECK (("coupons"."kind" = 'percent' and "coupons"."value" between 1 and 10000 and "coupons"."currency" is null) or ("coupons"."kind" = 'amount' and "coupons"."value" > 0 and "coupons"."currency" ~ '^[A-Z]{3}$')),
	CONSTRAINT "coupons_max_uses" CHECK ("coupons"."max_uses" is null or "coupons"."max_uses" > 0)
);
--> statement-breakpoint
CREATE TABLE "voucher_orders" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"product_name" text NOT NULL,
	"value_minor" integer NOT NULL,
	"price_minor" integer NOT NULL,
	"currency" text NOT NULL,
	"rate_bp" integer,
	"net_minor" integer,
	"tax_minor" integer,
	"coupon_id" uuid,
	"discount_minor" integer DEFAULT 0 NOT NULL,
	"buyer_name" text NOT NULL,
	"buyer_email" text NOT NULL,
	"recipient_name" text,
	"recipient_email" text,
	"message" text,
	"send_on" date,
	"locale" text NOT NULL,
	"validity_months" integer,
	"status" text DEFAULT 'requested' NOT NULL,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "voucher_orders_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "voucher_orders_status_is_known" CHECK ("voucher_orders"."status" in ('requested', 'paid', 'refunded', 'failed')),
	CONSTRAINT "voucher_orders_amounts" CHECK ("voucher_orders"."value_minor" > 0 and "voucher_orders"."price_minor" > 0)
);
--> statement-breakpoint
CREATE TABLE "voucher_products" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"currency" text NOT NULL,
	"price_minor" integer,
	"rate_bp" integer,
	"amounts" jsonb,
	"validity_months" integer,
	"on_sale" boolean DEFAULT false NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "voucher_products_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "voucher_products_kind_is_known" CHECK ("voucher_products"."kind" in ('session', 'value')),
	CONSTRAINT "voucher_products_name_is_not_empty" CHECK (length(btrim("voucher_products"."name")) > 0),
	CONSTRAINT "voucher_products_currency" CHECK ("voucher_products"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "voucher_products_shape" CHECK (("voucher_products"."kind" = 'session' and "voucher_products"."price_minor" > 0 and "voucher_products"."rate_bp" >= 0 and "voucher_products"."amounts" is null) or ("voucher_products"."kind" = 'value' and "voucher_products"."price_minor" is null and "voucher_products"."rate_bp" is null and jsonb_typeof("voucher_products"."amounts") = 'array')),
	CONSTRAINT "voucher_products_validity" CHECK ("voucher_products"."validity_months" is null or "voucher_products"."validity_months" between 1 and 360)
);
--> statement-breakpoint
CREATE TABLE "vouchers" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"code_hash" text NOT NULL,
	"code_hint" text NOT NULL,
	"value_minor" integer NOT NULL,
	"currency" text NOT NULL,
	"valid_until" date,
	"voided_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"gift_sent_at" timestamp with time zone,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vouchers_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "vouchers_one_per_order" UNIQUE("studio_id","order_id"),
	CONSTRAINT "vouchers_code_once" UNIQUE("code_hash")
);
--> statement-breakpoint
ALTER TABLE "payments" DROP CONSTRAINT "payments_source_is_known";--> statement-breakpoint
ALTER TABLE "checkouts" ALTER COLUMN "document_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "refunds" ALTER COLUMN "payment_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "refunds" ALTER COLUMN "document_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "checkouts" ADD COLUMN "voucher_order_id" uuid;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "voucher_id" uuid;--> statement-breakpoint
ALTER TABLE "refunds" ADD COLUMN "voucher_order_id" uuid;--> statement-breakpoint
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voucher_orders" ADD CONSTRAINT "voucher_orders_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voucher_orders" ADD CONSTRAINT "voucher_orders_product_fk" FOREIGN KEY ("studio_id","product_id") REFERENCES "public"."voucher_products"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voucher_orders" ADD CONSTRAINT "voucher_orders_coupon_fk" FOREIGN KEY ("studio_id","coupon_id") REFERENCES "public"."coupons"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voucher_products" ADD CONSTRAINT "voucher_products_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_order_fk" FOREIGN KEY ("studio_id","order_id") REFERENCES "public"."voucher_orders"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "voucher_orders_coupon_idx" ON "voucher_orders" USING btree ("studio_id","coupon_id");--> statement-breakpoint
ALTER TABLE "checkouts" ADD CONSTRAINT "checkouts_voucher_order_fk" FOREIGN KEY ("studio_id","voucher_order_id") REFERENCES "public"."voucher_orders"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_voucher_fk" FOREIGN KEY ("studio_id","voucher_id") REFERENCES "public"."vouchers"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_voucher_order_fk" FOREIGN KEY ("studio_id","voucher_order_id") REFERENCES "public"."voucher_orders"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payments_voucher_idx" ON "payments" USING btree ("studio_id","voucher_id");--> statement-breakpoint
ALTER TABLE "checkouts" ADD CONSTRAINT "checkouts_pays_one_thing" CHECK (("checkouts"."document_id" is null) <> ("checkouts"."voucher_order_id" is null));--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_voucher_named" CHECK (("payments"."source" = 'voucher') = ("payments"."voucher_id" is not null));--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_source_is_known" CHECK ("payments"."source" in ('manual', 'stripe', 'voucher'));--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_gives_back_one_thing" CHECK (("refunds"."payment_id" is not null and "refunds"."document_id" is not null and "refunds"."voucher_order_id" is null) or ("refunds"."payment_id" is null and "refunds"."document_id" is null and "refunds"."voucher_order_id" is not null));