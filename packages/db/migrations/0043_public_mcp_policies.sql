-- Privileges of the public MCP server (ADR 0057). Hand-written.

-- The studio switches its public MCP server off, or on again (plan decision 19).
GRANT UPDATE (answers_assistants) ON site_settings TO app_user;
