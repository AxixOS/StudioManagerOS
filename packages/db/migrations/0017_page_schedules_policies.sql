-- Policies and privileges for scheduled publications (ADR 0042). Hand-written.

-- 1. A tenant table: a studio's transactions see that studio's schedules only.
CALL enable_tenant_rls('page_schedules');
--> statement-breakpoint

-- 2. A schedule is written once, when a person approves it, and removed when it
--    is carried out or cancelled. Nothing about it changes in place: another
--    moment is another schedule, approved again.
GRANT SELECT, INSERT, DELETE ON page_schedules TO app_user;
--> statement-breakpoint

-- 3. A job asks every few minutes which studios have a publication whose moment
--    has come and that nobody carried out: the safety net under the job that
--    waits for each one. Like the other sweepers' questions it is asked across
--    studios and answers with studio ids and nothing else. It runs as the table
--    owner, who is subject to row-level security too, so the owner gets one
--    narrow policy: a schedule that is due.
CREATE POLICY sweeper_sees_due ON page_schedules FOR SELECT TO CURRENT_USER
  USING (publish_at <= now());
--> statement-breakpoint
CREATE FUNCTION page_schedules_due_scopes(due_before timestamptz)
  RETURNS TABLE (studio_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  BEGIN ATOMIC
    SELECT DISTINCT s.studio_id
      FROM page_schedules s
     WHERE s.publish_at <= due_before;
  END;
--> statement-breakpoint
REVOKE ALL ON FUNCTION page_schedules_due_scopes(timestamptz) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION page_schedules_due_scopes(timestamptz) TO app_user;
