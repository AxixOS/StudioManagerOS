ALTER TABLE "pages" DROP CONSTRAINT "pages_path_is_canonical";--> statement-breakpoint
ALTER TABLE "redirects" DROP CONSTRAINT "redirects_to_is_canonical";--> statement-breakpoint
ALTER TABLE "pages" ADD CONSTRAINT "pages_path_is_canonical" CHECK ("pages"."path" ~ '^(/|(/[a-z0-9]+(-+[a-z0-9]+)*)+)$');--> statement-breakpoint
ALTER TABLE "redirects" ADD CONSTRAINT "redirects_to_is_canonical" CHECK ("redirects"."to_path" ~ '^(/|(/[a-z0-9]+(-+[a-z0-9]+)*)+)$');