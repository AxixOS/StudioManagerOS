CREATE TABLE "galleries" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"ref" text NOT NULL,
	"title" text NOT NULL,
	"watermark" boolean DEFAULT false NOT NULL,
	"downloads" text DEFAULT 'original' NOT NULL,
	"selecting" boolean DEFAULT true NOT NULL,
	"selection_max" integer,
	"open_until" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"send_approval_id" uuid,
	"reminded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "galleries_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "galleries_ref_key" UNIQUE("ref"),
	CONSTRAINT "galleries_ref_is_a_token" CHECK ("galleries"."ref" ~ '^[a-f0-9]{32}$'),
	CONSTRAINT "galleries_title_is_not_empty" CHECK (length(btrim("galleries"."title")) > 0),
	CONSTRAINT "galleries_downloads_is_known" CHECK ("galleries"."downloads" in ('original', 'web', 'none')),
	CONSTRAINT "galleries_proofs_stay" CHECK (not "galleries"."watermark" or "galleries"."downloads" = 'none'),
	CONSTRAINT "galleries_selection_max" CHECK ("galleries"."selection_max" is null or "galleries"."selection_max" between 1 and 10000)
);
--> statement-breakpoint
CREATE TABLE "gallery_photos" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"gallery_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gallery_photos_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "gallery_photos_once" UNIQUE("studio_id","gallery_id","asset_id")
);
--> statement-breakpoint
CREATE TABLE "gallery_picks" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"gallery_id" uuid NOT NULL,
	"viewer_id" uuid NOT NULL,
	"photo_id" uuid NOT NULL,
	"favourite" boolean DEFAULT false NOT NULL,
	"stars" smallint,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gallery_picks_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "gallery_picks_once" UNIQUE("studio_id","viewer_id","photo_id"),
	CONSTRAINT "gallery_picks_stars" CHECK ("gallery_picks"."stars" is null or "gallery_picks"."stars" between 1 and 5)
);
--> statement-breakpoint
CREATE TABLE "gallery_viewers" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"gallery_id" uuid NOT NULL,
	"viewer_id" uuid NOT NULL,
	"added_by" text NOT NULL,
	"sent_at" timestamp with time zone,
	"submitted_at" timestamp with time zone,
	"submitted_count" integer,
	"removed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gallery_viewers_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "gallery_viewers_once" UNIQUE("studio_id","gallery_id","viewer_id"),
	CONSTRAINT "gallery_viewers_added_by" CHECK ("gallery_viewers"."added_by" in ('studio', 'client')),
	CONSTRAINT "gallery_viewers_submitted" CHECK (("gallery_viewers"."submitted_at" is null) = ("gallery_viewers"."submitted_count" is null))
);
--> statement-breakpoint
CREATE TABLE "gallery_zips" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"gallery_id" uuid NOT NULL,
	"contents" text NOT NULL,
	"downloads" text NOT NULL,
	"photo_count" integer NOT NULL,
	"status" text DEFAULT 'building' NOT NULL,
	"object_key" text NOT NULL,
	"byte_size" bigint,
	"failure" text,
	"ready_at" timestamp with time zone,
	"erased_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gallery_zips_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "gallery_zips_object_key" UNIQUE("object_key"),
	CONSTRAINT "gallery_zips_status_is_known" CHECK ("gallery_zips"."status" in ('building', 'ready', 'failed')),
	CONSTRAINT "gallery_zips_downloads" CHECK ("gallery_zips"."downloads" in ('original', 'web')),
	CONSTRAINT "gallery_zips_failed_says_why" CHECK (("gallery_zips"."status" = 'failed') = ("gallery_zips"."failure" is not null))
);
--> statement-breakpoint
CREATE TABLE "portal_links" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"viewer_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"landing" text NOT NULL,
	"locale" text NOT NULL,
	"token_hash" text,
	"expires_at" timestamp with time zone NOT NULL,
	"sent_at" timestamp with time zone,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "portal_links_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "portal_links_token_once" UNIQUE("token_hash"),
	CONSTRAINT "portal_links_kind_is_known" CHECK ("portal_links"."kind" in ('asked', 'gallery', 'reminder')),
	CONSTRAINT "portal_links_lands_in_the_portal" CHECK ("portal_links"."landing" ~ '^/_portal(/[A-Za-z0-9/_-]*)?$')
);
--> statement-breakpoint
CREATE TABLE "portal_sessions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"viewer_id" uuid NOT NULL,
	"link_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "portal_sessions_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "portal_sessions_token_once" UNIQUE("token_hash"),
	CONSTRAINT "portal_sessions_one_per_link" UNIQUE("studio_id","link_id")
);
--> statement-breakpoint
CREATE TABLE "portal_viewers" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"email" text NOT NULL,
	"email_key" text NOT NULL,
	"client_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "portal_viewers_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "portal_viewers_one_per_address" UNIQUE("studio_id","email_key"),
	CONSTRAINT "portal_viewers_email_key" CHECK (length("portal_viewers"."email_key") between 3 and 320)
);
--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "purpose" text DEFAULT 'site' NOT NULL;--> statement-breakpoint
ALTER TABLE "galleries" ADD CONSTRAINT "galleries_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "galleries" ADD CONSTRAINT "galleries_client_fk" FOREIGN KEY ("studio_id","client_id") REFERENCES "public"."clients"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gallery_photos" ADD CONSTRAINT "gallery_photos_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gallery_photos" ADD CONSTRAINT "gallery_photos_gallery_fk" FOREIGN KEY ("studio_id","gallery_id") REFERENCES "public"."galleries"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gallery_photos" ADD CONSTRAINT "gallery_photos_asset_fk" FOREIGN KEY ("studio_id","asset_id") REFERENCES "public"."assets"("studio_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gallery_picks" ADD CONSTRAINT "gallery_picks_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gallery_picks" ADD CONSTRAINT "gallery_picks_viewer_fk" FOREIGN KEY ("studio_id","gallery_id","viewer_id") REFERENCES "public"."gallery_viewers"("studio_id","gallery_id","viewer_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gallery_picks" ADD CONSTRAINT "gallery_picks_photo_fk" FOREIGN KEY ("studio_id","photo_id") REFERENCES "public"."gallery_photos"("studio_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gallery_viewers" ADD CONSTRAINT "gallery_viewers_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gallery_viewers" ADD CONSTRAINT "gallery_viewers_gallery_fk" FOREIGN KEY ("studio_id","gallery_id") REFERENCES "public"."galleries"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gallery_viewers" ADD CONSTRAINT "gallery_viewers_viewer_fk" FOREIGN KEY ("studio_id","viewer_id") REFERENCES "public"."portal_viewers"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gallery_zips" ADD CONSTRAINT "gallery_zips_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gallery_zips" ADD CONSTRAINT "gallery_zips_gallery_fk" FOREIGN KEY ("studio_id","gallery_id") REFERENCES "public"."galleries"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_links" ADD CONSTRAINT "portal_links_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_links" ADD CONSTRAINT "portal_links_viewer_fk" FOREIGN KEY ("studio_id","viewer_id") REFERENCES "public"."portal_viewers"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_sessions" ADD CONSTRAINT "portal_sessions_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_sessions" ADD CONSTRAINT "portal_sessions_viewer_fk" FOREIGN KEY ("studio_id","viewer_id") REFERENCES "public"."portal_viewers"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_sessions" ADD CONSTRAINT "portal_sessions_link_fk" FOREIGN KEY ("studio_id","link_id") REFERENCES "public"."portal_links"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_viewers" ADD CONSTRAINT "portal_viewers_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_viewers" ADD CONSTRAINT "portal_viewers_client_fk" FOREIGN KEY ("studio_id","client_id") REFERENCES "public"."clients"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "galleries_client_idx" ON "galleries" USING btree ("studio_id","client_id");--> statement-breakpoint
CREATE INDEX "gallery_photos_gallery_idx" ON "gallery_photos" USING btree ("studio_id","gallery_id","position");--> statement-breakpoint
CREATE INDEX "gallery_viewers_viewer_idx" ON "gallery_viewers" USING btree ("studio_id","viewer_id");--> statement-breakpoint
CREATE INDEX "gallery_zips_gallery_idx" ON "gallery_zips" USING btree ("studio_id","gallery_id","contents");--> statement-breakpoint
CREATE INDEX "portal_links_viewer_idx" ON "portal_links" USING btree ("studio_id","viewer_id","created_at");--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_purpose_is_known" CHECK ("assets"."purpose" in ('site', 'gallery'));