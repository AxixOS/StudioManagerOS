-- Tenancy and privileges (ADR 0004, ADR 0005). Hand-written.
--
-- Two roles exist before any migration runs (see packages/db/README.md):
--   migrator   owns the database and runs migrations, in the deploy pipeline only
--   app_user   is what the application connects as
-- This migration fails on purpose if app_user is missing.

-- 1. The application role may use the database and the schema, never change them.
DO $$
BEGIN
  EXECUTE format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database());
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO app_user', current_database());
END
$$;
--> statement-breakpoint
REVOKE ALL ON SCHEMA public FROM PUBLIC;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO app_user;
--> statement-breakpoint

-- 2. The studio of the current transaction, set by withStudio().
--    No studio set means NULL, and NULL matches no row: the system fails closed.
CREATE FUNCTION current_studio_id() RETURNS uuid
  LANGUAGE sql STABLE
  RETURN nullif(current_setting('app.studio_id', true), '')::uuid;
--> statement-breakpoint

-- 3. The one way to make a table tenant-owned: row-level security is enabled AND
--    forced (it applies to the table owner too), with a single policy for app_user.
CREATE PROCEDURE enable_tenant_rls(target regclass, studio_column name DEFAULT 'studio_id')
  LANGUAGE plpgsql
AS $$
BEGIN
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', target);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', target);
  EXECUTE format(
    'CREATE POLICY tenant_isolation ON %s FOR ALL TO app_user
       USING (%I = (SELECT current_studio_id()))
       WITH CHECK (%I = (SELECT current_studio_id()))',
    target, studio_column, studio_column);
END
$$;
--> statement-breakpoint
REVOKE ALL ON PROCEDURE enable_tenant_rls(regclass, name) FROM PUBLIC;
--> statement-breakpoint

CALL enable_tenant_rls('studios', 'id');
--> statement-breakpoint
CALL enable_tenant_rls('domains');
--> statement-breakpoint
CALL enable_tenant_rls('audit_log');
--> statement-breakpoint
CALL enable_tenant_rls('outbox');
--> statement-breakpoint

-- 4. Grants are explicit per table. Nothing is granted by default.
GRANT SELECT, INSERT, UPDATE ON studios TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON domains TO app_user;
--> statement-breakpoint
-- append-only: no UPDATE, no DELETE
GRANT SELECT, INSERT ON audit_log TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON outbox TO app_user;
--> statement-breakpoint
-- read-only: the environment marker is written at provisioning time
GRANT SELECT ON platform_meta TO app_user;
--> statement-breakpoint

-- 5. Let the application report which migrations are applied (/healthz).
GRANT USAGE ON SCHEMA drizzle TO app_user;
--> statement-breakpoint
GRANT SELECT ON drizzle.__drizzle_migrations TO app_user;
