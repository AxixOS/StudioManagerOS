CREATE TABLE "assistant_conversations" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"prompt_version" integer NOT NULL,
	"tools" text,
	"state" text DEFAULT 'working' NOT NULL,
	"failure" text,
	"questions" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assistant_conversations_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "assistant_conversations_state_is_known" CHECK ("assistant_conversations"."state" in ('idle', 'working', 'failed', 'paused')),
	CONSTRAINT "assistant_conversations_failure_says_why" CHECK (("assistant_conversations"."state" in ('failed', 'paused')) = ("assistant_conversations"."failure" is not null)),
	CONSTRAINT "assistant_conversations_title_is_short" CHECK (char_length("assistant_conversations"."title") <= 120),
	CONSTRAINT "assistant_conversations_questions_count" CHECK ("assistant_conversations"."questions" >= 0)
);
--> statement-breakpoint
CREATE TABLE "assistant_messages" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"studio_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"kind" text NOT NULL,
	"blocks" jsonb NOT NULL,
	"provider_content" text,
	"model" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assistant_messages_studio_id_id_key" UNIQUE("studio_id","id"),
	CONSTRAINT "assistant_messages_in_order" UNIQUE("conversation_id","seq"),
	CONSTRAINT "assistant_messages_kind_is_known" CHECK ("assistant_messages"."kind" in ('question', 'answer', 'results', 'notice')),
	CONSTRAINT "assistant_messages_seq_counts" CHECK ("assistant_messages"."seq" >= 0),
	CONSTRAINT "assistant_messages_only_answers_have_a_model" CHECK (("assistant_messages"."kind" = 'answer') = ("assistant_messages"."model" is not null))
);
--> statement-breakpoint
ALTER TABLE "assistant_conversations" ADD CONSTRAINT "assistant_conversations_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_conversations" ADD CONSTRAINT "assistant_conversations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_messages" ADD CONSTRAINT "assistant_messages_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_messages" ADD CONSTRAINT "assistant_messages_conversation_fk" FOREIGN KEY ("studio_id","conversation_id") REFERENCES "public"."assistant_conversations"("studio_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assistant_conversations_by_person" ON "assistant_conversations" USING btree ("studio_id","user_id","updated_at");