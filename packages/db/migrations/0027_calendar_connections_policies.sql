-- Policies and privileges for a studio's Google calendar (ADR 0048). Hand-written.

-- 1. Tenant tables: a studio's transactions see that studio's connection and busy times only.
CALL enable_tenant_rls('calendar_connections');
--> statement-breakpoint
CALL enable_tenant_rls('calendar_busy');
--> statement-breakpoint

-- 2. A connection is made, read, recorded and removed. What it holds is sealed by the
--    application; the database never sees a token in the clear.
GRANT SELECT, INSERT, DELETE ON calendar_connections TO app_user;
--> statement-breakpoint
GRANT UPDATE (status, sealed_code, sealed_token, last_read_at, failure, updated_at)
  ON calendar_connections TO app_user;
--> statement-breakpoint

-- 3. Busy times are replaced as a whole each time the calendar is read.
GRANT SELECT, INSERT, DELETE ON calendar_busy TO app_user;
--> statement-breakpoint

-- 4. A job asks every ten minutes which studios have a calendar to read. Like the other
--    sweepers' questions it is asked across studios and answers with studio ids and
--    nothing else. It runs as the table owner, who is subject to row-level security too,
--    so the owner gets one narrow policy: a connection that holds a token.
CREATE POLICY sweeper_sees_connected ON calendar_connections FOR SELECT TO CURRENT_USER
  USING (sealed_token IS NOT NULL);
--> statement-breakpoint
CREATE FUNCTION calendar_connected_scopes()
  RETURNS TABLE (studio_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  BEGIN ATOMIC
    SELECT c.studio_id FROM calendar_connections c WHERE c.sealed_token IS NOT NULL;
  END;
--> statement-breakpoint
REVOKE ALL ON FUNCTION calendar_connected_scopes() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION calendar_connected_scopes() TO app_user;
