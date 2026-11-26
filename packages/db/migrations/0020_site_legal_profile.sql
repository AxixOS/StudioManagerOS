ALTER TABLE "site_settings" ADD COLUMN "legal" jsonb;--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "analytics_id" text;--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_legal_is_an_object" CHECK ("site_settings"."legal" is null or jsonb_typeof("site_settings"."legal") = 'object');--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_analytics_id_is_one" CHECK ("site_settings"."analytics_id" is null or "site_settings"."analytics_id" ~ '^G-[A-Z0-9]{4,16}$');