-- Policies and privileges of the assistant (ADR 0056). Hand-written.

-- 1. Both are tenant tables: a studio's transactions see that studio's rows only.
CALL enable_tenant_rls('assistant_conversations');
--> statement-breakpoint
CALL enable_tenant_rls('assistant_messages');
--> statement-breakpoint

-- 2. A conversation belongs to one person and one prompt for good; its state moves, and its tools
--    are set once.
GRANT SELECT, INSERT ON assistant_conversations TO app_user;
--> statement-breakpoint
GRANT UPDATE (tools, state, failure, questions, updated_at) ON assistant_conversations TO app_user;
--> statement-breakpoint

-- 3. What was said is never changed or taken back: the model's earlier reasoning is checked
--    against it, and the owner reads it as the record of what the assistant did.
GRANT SELECT, INSERT ON assistant_messages TO app_user;
--> statement-breakpoint

-- 4. The tools a conversation was started with are sent unchanged for its whole life: once set,
--    the database refuses to change them, whatever code asks.
CREATE FUNCTION assistant_conversations_keep_their_tools()
  RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'A conversation keeps the tools it was started with.'
    USING ERRCODE = 'check_violation', CONSTRAINT = 'assistant_conversations_keep_their_tools';
END
$$;
--> statement-breakpoint
CREATE TRIGGER assistant_conversations_keep_their_tools
  BEFORE UPDATE OF tools ON assistant_conversations
  FOR EACH ROW
  WHEN (OLD.tools IS NOT NULL AND NEW.tools IS DISTINCT FROM OLD.tools)
  EXECUTE FUNCTION assistant_conversations_keep_their_tools();
