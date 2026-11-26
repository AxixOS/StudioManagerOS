CREATE TABLE "page_versions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"page_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"schema_version" integer NOT NULL,
	"title" text NOT NULL,
	"seo_title" text,
	"seo_description" text,
	"blocks" jsonb NOT NULL,
	"created_by_type" text NOT NULL,
	"created_by_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "page_versions_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "page_versions_page_id_id_key" UNIQUE("studio_id","page_id","id"),
	CONSTRAINT "page_versions_one_number_per_page" UNIQUE("studio_id","page_id","version"),
	CONSTRAINT "page_versions_number_is_positive" CHECK ("page_versions"."version" > 0),
	CONSTRAINT "page_versions_blocks_is_a_list" CHECK (jsonb_typeof("page_versions"."blocks") = 'array')
);
--> statement-breakpoint
CREATE TABLE "pages" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"path" text NOT NULL,
	"nav_order" integer,
	"published_version_id" uuid,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pages_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "pages_one_path_per_studio" UNIQUE("studio_id","path"),
	CONSTRAINT "pages_one_locale_per_group" UNIQUE("studio_id","group_id","locale"),
	CONSTRAINT "pages_locale_is_a_language" CHECK ("pages"."locale" ~ '^[a-z]{2}$'),
	CONSTRAINT "pages_path_is_canonical" CHECK ("pages"."path" ~ '^(/|(/[a-z0-9]+(-[a-z0-9]+)*)+)$'),
	CONSTRAINT "pages_published_together" CHECK (("pages"."published_version_id" is null) = ("pages"."published_at" is null))
);
--> statement-breakpoint
CREATE TABLE "site_settings" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"layout" text NOT NULL,
	"palette" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_settings_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "site_settings_one_per_studio" UNIQUE("studio_id"),
	CONSTRAINT "site_settings_layout_is_a_key" CHECK ("site_settings"."layout" ~ '^[a-z][a-z0-9-]{0,39}$'),
	CONSTRAINT "site_settings_palette_is_a_key" CHECK ("site_settings"."palette" ~ '^[a-z][a-z0-9-]{0,39}$')
);
--> statement-breakpoint
ALTER TABLE "page_versions" ADD CONSTRAINT "page_versions_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_versions" ADD CONSTRAINT "page_versions_page_fk" FOREIGN KEY ("studio_id","page_id") REFERENCES "public"."pages"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pages" ADD CONSTRAINT "pages_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pages" ADD CONSTRAINT "pages_published_version_fk" FOREIGN KEY ("studio_id","id","published_version_id") REFERENCES "public"."page_versions"("studio_id","page_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;