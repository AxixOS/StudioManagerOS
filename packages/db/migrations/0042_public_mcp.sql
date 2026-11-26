ALTER TABLE "leads" DROP CONSTRAINT "leads_form_is_known";--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "requested_start" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "requested_type_id" uuid;--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "answers_assistants" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_request_names_its_type" CHECK (("leads"."requested_start" is null) = ("leads"."requested_type_id" is null));--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_form_is_known" CHECK ("leads"."form" in ('contact', 'waiting-list', 'booking', 'manual', 'assistant'));