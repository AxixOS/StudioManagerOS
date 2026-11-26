CREATE TABLE "page_drafts" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"page_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"document" jsonb NOT NULL,
	"updated_by_type" text NOT NULL,
	"updated_by_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "page_drafts_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "page_drafts_one_per_page" UNIQUE("studio_id","page_id"),
	CONSTRAINT "page_drafts_revision_is_positive" CHECK ("page_drafts"."revision" > 0),
	CONSTRAINT "page_drafts_document_is_an_object" CHECK (jsonb_typeof("page_drafts"."document") = 'object')
);
--> statement-breakpoint
ALTER TABLE "page_drafts" ADD CONSTRAINT "page_drafts_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_drafts" ADD CONSTRAINT "page_drafts_page_fk" FOREIGN KEY ("studio_id","page_id") REFERENCES "public"."pages"("studio_id","id") ON DELETE no action ON UPDATE no action;