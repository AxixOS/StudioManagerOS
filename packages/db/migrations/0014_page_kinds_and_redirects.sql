CREATE TABLE "redirects" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"from_path" text NOT NULL,
	"to_path" text NOT NULL,
	"reason" text NOT NULL,
	"created_by_type" text NOT NULL,
	"created_by_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "redirects_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "redirects_one_per_address" UNIQUE("studio_id","from_path"),
	CONSTRAINT "redirects_from_is_one_spelling" CHECK ("redirects"."from_path" ~ '^/[^[:space:][:cntrl:]?#]*$' and "redirects"."from_path" !~ '[A-Z]' and ("redirects"."from_path" = '/' or "redirects"."from_path" !~ '/$') and length("redirects"."from_path") <= 400),
	CONSTRAINT "redirects_to_is_canonical" CHECK ("redirects"."to_path" ~ '^(/|(/[a-z0-9]+(-[a-z0-9]+)*)+)$'),
	CONSTRAINT "redirects_lead_elsewhere" CHECK ("redirects"."from_path" <> "redirects"."to_path"),
	CONSTRAINT "redirects_reason_is_known" CHECK ("redirects"."reason" in ('moved', 'added', 'imported'))
);
--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "kind" text DEFAULT 'page' NOT NULL;--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "first_published_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "redirects" ADD CONSTRAINT "redirects_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pages" ADD CONSTRAINT "pages_kind_is_known" CHECK ("pages"."kind" in ('page', 'landing', 'post'));--> statement-breakpoint
-- Hand-written, between the generated statements: pages that are public now have
-- been public since they were last published, as far as anybody knows. Row-level
-- security is forced on this table for its owner too, and the owner has no policy,
-- so this statement would see no row. The forcing is lifted for this one statement
-- and put back at once. Migrations run in one transaction: a failure in between
-- undoes the lifting as well.
ALTER TABLE "pages" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE "pages" SET "first_published_at" = "published_at" WHERE "published_at" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "pages" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pages" ADD CONSTRAINT "pages_published_has_a_first_time" CHECK ("pages"."published_at" is null or "pages"."first_published_at" is not null);