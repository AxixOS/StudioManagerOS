-- Policies and privileges of the MCP servers' calls (ADR 0057). Hand-written.

-- 1. A tenant table: a studio's transactions see that studio's rows only.
CALL enable_tenant_rls('mcp_calls');
--> statement-breakpoint

-- 2. A call is kept when it arrives and gets its outcome once it ran; nothing else changes.
GRANT SELECT, INSERT ON mcp_calls TO app_user;
--> statement-breakpoint
GRANT UPDATE (outcome) ON mcp_calls TO app_user;
