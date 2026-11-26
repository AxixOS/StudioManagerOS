CREATE TABLE "mcp_calls" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"server" text NOT NULL,
	"caller" text NOT NULL,
	"user_id" uuid,
	"client_id" text,
	"tool" text NOT NULL,
	"outcome" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mcp_calls_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "mcp_calls_server_is_known" CHECK ("mcp_calls"."server" in ('studio', 'public')),
	CONSTRAINT "mcp_calls_outcome_is_known" CHECK ("mcp_calls"."outcome" is null or "mcp_calls"."outcome" in ('done', 'proposed', 'refused', 'failed', 'limited')),
	CONSTRAINT "mcp_calls_studio_server_names_its_person" CHECK (("mcp_calls"."server" = 'studio') = ("mcp_calls"."user_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "mcp_calls" ADD CONSTRAINT "mcp_calls_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mcp_calls_by_caller" ON "mcp_calls" USING btree ("studio_id","caller","created_at");--> statement-breakpoint
CREATE INDEX "mcp_calls_by_studio" ON "mcp_calls" USING btree ("studio_id","server","created_at");