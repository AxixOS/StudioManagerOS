CREATE TABLE "writing_drafts" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"page_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"brief" text,
	"source_page_id" uuid,
	"after" integer,
	"requested_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"applied_version" integer,
	"applied" jsonb,
	"applied_at" timestamp with time zone,
	"undone_at" timestamp with time zone,
	CONSTRAINT "writing_drafts_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "writing_drafts_kind_is_known" CHECK ("writing_drafts"."kind" in ('section', 'landing-page', 'blog-post', 'translation')),
	CONSTRAINT "writing_drafts_asks_for_something" CHECK (("writing_drafts"."kind" = 'translation') = ("writing_drafts"."source_page_id" is not null and "writing_drafts"."brief" is null)),
	CONSTRAINT "writing_drafts_applied_whole" CHECK (("writing_drafts"."applied_version" is null) = ("writing_drafts"."applied" is null and "writing_drafts"."applied_at" is null))
);
--> statement-breakpoint
CREATE TABLE "writing_versions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"draft_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"status" text DEFAULT 'writing' NOT NULL,
	"input" jsonb,
	"failure" text,
	"problems" text[] DEFAULT '{}'::text[] NOT NULL,
	"written" jsonb,
	"model" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "writing_versions_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "writing_versions_draft_number_key" UNIQUE("draft_id","number"),
	CONSTRAINT "writing_versions_status_is_known" CHECK ("writing_versions"."status" in ('writing', 'ready', 'failed')),
	CONSTRAINT "writing_versions_number_counts" CHECK ("writing_versions"."number" >= 1),
	CONSTRAINT "writing_versions_ready_has_its_draft" CHECK (("writing_versions"."status" = 'ready') = ("writing_versions"."written" is not null)),
	CONSTRAINT "writing_versions_failed_says_why" CHECK (("writing_versions"."status" = 'failed') = ("writing_versions"."failure" is not null)),
	CONSTRAINT "writing_versions_finished_when_settled" CHECK (("writing_versions"."status" = 'writing') = ("writing_versions"."finished_at" is null))
);
--> statement-breakpoint
ALTER TABLE "writing_drafts" ADD CONSTRAINT "writing_drafts_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "writing_drafts" ADD CONSTRAINT "writing_drafts_page_fk" FOREIGN KEY ("studio_id","page_id") REFERENCES "public"."pages"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "writing_drafts" ADD CONSTRAINT "writing_drafts_source_page_fk" FOREIGN KEY ("studio_id","source_page_id") REFERENCES "public"."pages"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "writing_versions" ADD CONSTRAINT "writing_versions_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "writing_versions" ADD CONSTRAINT "writing_versions_draft_fk" FOREIGN KEY ("studio_id","draft_id") REFERENCES "public"."writing_drafts"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "writing_drafts_page_idx" ON "writing_drafts" USING btree ("studio_id","page_id","created_at");--> statement-breakpoint
CREATE INDEX "writing_versions_recent_idx" ON "writing_versions" USING btree ("studio_id","created_at");