-- The old system's tables a move reads (ADR 0062), as its schema declares them: names and types
-- only, written from its Drizzle schema. An invented copy of the old database is made from these
-- for the tests and the smoke suite; a real copy is restored from a dump at the cut-over.

CREATE TABLE "blog_posts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "title" text NOT NULL,
  "slug" text NOT NULL,
  "content" text,
  "content_html" text,
  "excerpt" text,
  "image_url" text,
  "image_url_2" text,
  "image_url_3" text,
  "video_url" text,
  "published" boolean,
  "published_at" timestamp,
  "scheduled_for" timestamp,
  "status" text,
  "author_id" uuid,
  "tags" text,
  "meta_description" text,
  "seo_title" text,
  "idea_data" jsonb,
  "created_at" timestamp,
  "updated_at" timestamp
);

CREATE TABLE "crm_clients" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "first_name" text NOT NULL,
  "last_name" text NOT NULL,
  "client_id" text,
  "email" text,
  "phone" text,
  "address" text,
  "city" text,
  "state" text,
  "zip" text,
  "country" text,
  "company" text,
  "vat_number" text,
  "lead_source" text,
  "notes" text,
  "status" text,
  "created_at" timestamp,
  "updated_at" timestamp
);

CREATE TABLE "crm_leads" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "name" text NOT NULL,
  "email" text NOT NULL,
  "phone" text,
  "company" text,
  "message" text,
  "source" text,
  "status" text,
  "assigned_to" uuid,
  "priority" text,
  "tags" text,
  "follow_up_date" date,
  "value" numeric,
  "created_at" timestamp,
  "updated_at" timestamp
);

CREATE TABLE "crm_invoices" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "invoice_number" text NOT NULL,
  "client_id" uuid NOT NULL,
  "issue_date" date NOT NULL,
  "due_date" date NOT NULL,
  "subtotal" numeric NOT NULL,
  "tax_amount" numeric,
  "discount_type" text,
  "discount_value" numeric,
  "discount_amount" numeric,
  "total" numeric NOT NULL,
  "currency" text,
  "status" text,
  "document_type" text,
  "payment_terms" text,
  "notes" text,
  "terms_and_conditions" text,
  "footer_text" text,
  "stripe_payment_intent_id" text,
  "stripe_payment_url" text,
  "paid_amount" numeric,
  "disable_online_payment" boolean,
  "show_company" boolean,
  "created_by" uuid,
  "created_at" timestamp,
  "updated_at" timestamp
);

CREATE TABLE "crm_invoice_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "invoice_id" uuid NOT NULL,
  "description" text NOT NULL,
  "quantity" numeric,
  "unit_price" numeric NOT NULL,
  "tax_rate" numeric,
  "sort_order" integer,
  "created_at" timestamp
);

CREATE TABLE "crm_invoice_payments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "invoice_id" uuid NOT NULL,
  "amount" numeric NOT NULL,
  "payment_method" text,
  "payment_reference" text,
  "payment_date" date NOT NULL,
  "notes" text,
  "created_by" uuid,
  "created_at" timestamp
);

CREATE TABLE "voucher_products" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "name" text NOT NULL,
  "description" text,
  "price" numeric NOT NULL,
  "original_price" numeric,
  "category" text,
  "session_duration" integer,
  "session_type" text,
  "validity_period" integer,
  "redemption_instructions" text,
  "terms_and_conditions" text,
  "image_url" text,
  "thumbnail_url" text,
  "promo_image_url" text,
  "detailed_description" text,
  "display_order" integer,
  "featured" boolean,
  "badge" text,
  "is_active" boolean,
  "stock_limit" integer,
  "max_per_customer" integer,
  "slug" text,
  "meta_title" text,
  "meta_description" text,
  "created_at" timestamp,
  "updated_at" timestamp
);

CREATE TABLE "discount_coupons" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "code" text NOT NULL,
  "name" text NOT NULL,
  "description" text,
  "discount_type" text NOT NULL,
  "discount_value" numeric NOT NULL,
  "min_order_amount" numeric,
  "max_discount_amount" numeric,
  "usage_limit" integer,
  "usage_count" integer,
  "usage_limit_per_customer" integer,
  "start_date" timestamp,
  "end_date" timestamp,
  "is_active" boolean,
  "applicable_products" text,
  "applicable_landing_pages" text,
  "excluded_products" text,
  "first_time_customers_only" boolean,
  "created_at" timestamp,
  "updated_at" timestamp
);

CREATE TABLE "voucher_sales" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "product_id" uuid,
  "purchaser_name" text NOT NULL,
  "purchaser_email" text NOT NULL,
  "purchaser_phone" text,
  "recipient_name" text,
  "recipient_email" text,
  "gift_message" text,
  "custom_image" text,
  "design_image" text,
  "personalization_data" jsonb,
  "voucher_code" text NOT NULL,
  "original_amount" numeric NOT NULL,
  "discount_amount" numeric,
  "final_amount" numeric NOT NULL,
  "currency" text,
  "coupon_id" uuid,
  "coupon_code" text,
  "payment_intent_id" text,
  "payment_status" text,
  "payment_method" text,
  "is_redeemed" boolean,
  "redeemed_at" timestamp,
  "redeemed_by" uuid,
  "session_id" uuid,
  "valid_from" timestamp,
  "valid_until" timestamp,
  "created_at" timestamp,
  "updated_at" timestamp
);

CREATE TABLE "studio_appointments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "client_id" uuid NOT NULL,
  "title" text NOT NULL,
  "description" text,
  "appointment_type" text NOT NULL,
  "status" text NOT NULL,
  "start_date_time" timestamp NOT NULL,
  "end_date_time" timestamp NOT NULL,
  "location" text,
  "google_calendar_event_id" text,
  "notes" text,
  "reminder_sent" boolean,
  "reminder_date_time" timestamp,
  "created_by" text NOT NULL,
  "created_at" timestamp,
  "updated_at" timestamp
);

CREATE TABLE "galleries" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "title" text NOT NULL,
  "slug" text NOT NULL,
  "description" text,
  "cover_image" text,
  "cover_position" jsonb,
  "cover_scale" integer,
  "cover_template" jsonb,
  "is_public" boolean,
  "is_password_protected" boolean,
  "password" text,
  "download_enabled" boolean,
  "visible_watermark" boolean,
  "invisible_watermark" boolean,
  "expires_at" timestamp,
  "status" text,
  "client_id" uuid,
  "created_by" uuid,
  "sort_order" integer,
  "created_at" timestamp,
  "updated_at" timestamp
);

CREATE TABLE "gallery_images" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "gallery_id" uuid NOT NULL,
  "filename" text NOT NULL,
  "url" text NOT NULL,
  "title" text,
  "description" text,
  "sort_order" integer,
  "size_bytes" integer,
  "content_type" text,
  "metadata" jsonb,
  "created_at" timestamp
);
