-- Policies and privileges of studio email, tasks and automations (ADR 0059). Hand-written.

-- 1. All ten are tenant tables: a studio's transactions see that studio's rows only.
CALL enable_tenant_rls('email_templates');
--> statement-breakpoint
CALL enable_tenant_rls('sequences');
--> statement-breakpoint
CALL enable_tenant_rls('sequence_enrollments');
--> statement-breakpoint
CALL enable_tenant_rls('sequence_sends');
--> statement-breakpoint
CALL enable_tenant_rls('mail_addresses');
--> statement-breakpoint
CALL enable_tenant_rls('client_messages');
--> statement-breakpoint
CALL enable_tenant_rls('sending_domains');
--> statement-breakpoint
CALL enable_tenant_rls('tasks');
--> statement-breakpoint
CALL enable_tenant_rls('automations');
--> statement-breakpoint
CALL enable_tenant_rls('automation_runs');
--> statement-breakpoint

-- 2. Templates and sequences are written and archived, never deleted; a sequence is switched on
--    by its approval and off by a change of its steps.
GRANT SELECT, INSERT ON email_templates TO app_user;
--> statement-breakpoint
GRANT UPDATE (name, locale, kind, subject, body, archived_at, updated_at) ON email_templates TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT ON sequences TO app_user;
--> statement-breakpoint
GRANT UPDATE (name, steps, enabled_approval_id, enabled_at, archived_at, updated_at) ON sequences TO app_user;
--> statement-breakpoint

-- 3. An enrollment is made once; a send is planned once and settled once, with its outcome.
GRANT SELECT, INSERT ON sequence_enrollments TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT ON sequence_sends TO app_user;
--> statement-breakpoint
GRANT UPDATE (outcome, settled_at, unsubscribe_token_hash) ON sequence_sends TO app_user;
--> statement-breakpoint

-- 4. A reply address and an email in a thread are kept as written.
GRANT SELECT, INSERT ON mail_addresses TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT ON client_messages TO app_user;
--> statement-breakpoint

-- 5. A sending domain moves through what the provider answers.
GRANT SELECT, INSERT ON sending_domains TO app_user;
--> statement-breakpoint
GRANT UPDATE (provider_id, status, records, checked_at, verified_at) ON sending_domains TO app_user;
--> statement-breakpoint

-- 6. Tasks are written, finished and reopened; automations are written and switched; a run is kept.
GRANT SELECT, INSERT ON tasks TO app_user;
--> statement-breakpoint
GRANT UPDATE (title, notes, due_on, assignee_id, client_id, done_at, updated_at) ON tasks TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT ON automations TO app_user;
--> statement-breakpoint
GRANT UPDATE (name, trigger, action, enabled, updated_at) ON automations TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT ON automation_runs TO app_user;
--> statement-breakpoint
GRANT UPDATE (task_id) ON automation_runs TO app_user;
--> statement-breakpoint

-- 7. A client who unsubscribed is marked.
GRANT UPDATE (marketing_opt_out_at) ON clients TO app_user;
--> statement-breakpoint

-- 8. A send's outcome, once given, is what happened: the database refuses to change it.
CREATE FUNCTION sequence_sends_settled_stays()
  RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'A settled send keeps its outcome.'
    USING ERRCODE = 'check_violation', CONSTRAINT = 'sequence_sends_settled_stays';
END
$$;
--> statement-breakpoint
CREATE TRIGGER sequence_sends_settled_stays
  BEFORE UPDATE OF outcome, settled_at ON sequence_sends
  FOR EACH ROW
  WHEN (OLD.settled_at IS NOT NULL)
  EXECUTE FUNCTION sequence_sends_settled_stays();
--> statement-breakpoint

-- 9. The inbound webhook starts with no studio. One function names the studio of a reply token,
--    or of a studio's own inbound address, and nothing else. They run as the table owner, who
--    is subject to row-level security too, so the owner gets one narrow policy on each table.
CREATE POLICY mail_token_lookup ON mail_addresses
  FOR SELECT TO CURRENT_USER
  USING (token_hash IS NOT NULL);
--> statement-breakpoint
CREATE POLICY inbound_slug_lookup ON studios
  FOR SELECT TO CURRENT_USER
  USING (slug IS NOT NULL);
--> statement-breakpoint
CREATE FUNCTION studio_for_inbound(token_hash_lookup text, slug_lookup text)
  RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  BEGIN ATOMIC
    SELECT coalesce(
      (SELECT a.studio_id FROM mail_addresses a WHERE a.token_hash = token_hash_lookup),
      (SELECT s.id FROM studios s WHERE s.slug = slug_lookup)
    );
  END;
--> statement-breakpoint
REVOKE ALL ON FUNCTION studio_for_inbound(text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION studio_for_inbound(text, text) TO app_user;
--> statement-breakpoint

-- 10. The sweep under the waiting sends starts with no studio either: it learns which studios
--     have a send that is due and not settled, and nothing else.
CREATE POLICY send_sweeper_sees_unsettled ON sequence_sends
  FOR SELECT TO CURRENT_USER
  USING (settled_at IS NULL);
--> statement-breakpoint
CREATE FUNCTION sequence_sends_due_scopes(now_at timestamptz)
  RETURNS TABLE (studio_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  BEGIN ATOMIC
    SELECT DISTINCT s.studio_id FROM sequence_sends s
     WHERE s.settled_at IS NULL AND s.due_at <= now_at;
  END;
--> statement-breakpoint
REVOKE ALL ON FUNCTION sequence_sends_due_scopes(timestamptz) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION sequence_sends_due_scopes(timestamptz) TO app_user;
