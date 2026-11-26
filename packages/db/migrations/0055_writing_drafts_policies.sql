-- Policies and privileges of AI drafts for pages (ADR 0061). Hand-written.

-- 1. Tenant tables: a studio's transactions see that studio's rows only.
CALL enable_tenant_rls('writing_drafts');
--> statement-breakpoint
CALL enable_tenant_rls('writing_versions');
--> statement-breakpoint

-- 2. A draft is asked for once. What it asked for never changes; only applying it and undoing it are written.
GRANT SELECT, INSERT ON writing_drafts TO app_user;
--> statement-breakpoint
GRANT UPDATE (applied_version, applied, applied_at, undone_at) ON writing_drafts TO app_user;
--> statement-breakpoint

-- 3. A version is written once by the jobs app: what the model was given, then ready or failed.
GRANT SELECT, INSERT ON writing_versions TO app_user;
--> statement-breakpoint
GRANT UPDATE (input, status, failure, problems, written, model, finished_at) ON writing_versions TO app_user;
