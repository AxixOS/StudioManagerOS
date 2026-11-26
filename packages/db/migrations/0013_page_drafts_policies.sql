-- Policies and privileges for a page's working copy (ADR 0037). Hand-written.

-- 1. A tenant table: a studio's transactions see that studio's working copies only.
CALL enable_tenant_rls('page_drafts');
--> statement-breakpoint

-- 2. A working copy is the one thing about a page that is rewritten in place:
--    the editor saves into it every few seconds. Which page it belongs to is
--    fixed. It is deleted when a version has been cut from it, or when somebody
--    throws it away; what was published stays in page_versions, which the
--    application still cannot change or delete.
GRANT SELECT, INSERT, DELETE ON page_drafts TO app_user;
--> statement-breakpoint
GRANT UPDATE (revision, document, updated_by_type, updated_by_id, updated_at) ON page_drafts TO app_user;
