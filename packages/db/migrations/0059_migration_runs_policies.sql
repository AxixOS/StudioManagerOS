-- Policies and privileges of a move from the old system (ADR 0062). Hand-written.

-- 1. Tenant tables: a studio's transactions see that studio's rows only.
CALL enable_tenant_rls('migration_runs');
--> statement-breakpoint
CALL enable_tenant_rls('migration_records');
--> statement-breakpoint

-- 2. A run is asked for once; the jobs app writes what it counted and imported, and how it ended.
GRANT SELECT, INSERT ON migration_runs TO app_user;
--> statement-breakpoint
GRANT UPDATE (status, survey, report, failure, approval_id, finished_at) ON migration_runs TO app_user;
--> statement-breakpoint

-- 3. Which old row became which: written once, never changed, never deleted.
GRANT SELECT, INSERT ON migration_records TO app_user;
