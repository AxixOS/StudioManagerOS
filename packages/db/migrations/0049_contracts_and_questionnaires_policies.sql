-- Policies and privileges of contracts and questionnaires (ADR 0058). Hand-written.

-- 1. All six are tenant tables: a studio's transactions see that studio's rows only.
CALL enable_tenant_rls('contract_templates');
--> statement-breakpoint
CALL enable_tenant_rls('contracts');
--> statement-breakpoint
CALL enable_tenant_rls('contract_signatures');
--> statement-breakpoint
CALL enable_tenant_rls('contract_files');
--> statement-breakpoint
CALL enable_tenant_rls('questionnaires');
--> statement-breakpoint
CALL enable_tenant_rls('questionnaire_requests');
--> statement-breakpoint

-- 2. Templates and questionnaires are written and archived, never deleted.
GRANT SELECT, INSERT ON contract_templates TO app_user;
--> statement-breakpoint
GRANT UPDATE (name, locale, body, archived_at, updated_at) ON contract_templates TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT ON questionnaires TO app_user;
--> statement-breakpoint
GRANT UPDATE (title, intro, questions, archived_at, updated_at) ON questionnaires TO app_user;
--> statement-breakpoint

-- 3. A contract is written while a draft and moves through its states; a draft is put aside, not
--    deleted. The client, the language and the reference stay what they were made with.
GRANT SELECT, INSERT ON contracts TO app_user;
--> statement-breakpoint
GRANT UPDATE (title, body, values, appointment_id, status, blocks, content_hash, sent_at,
              send_approval_id, open_until, declined_at, decline_reason, closed_at, executed_at,
              updated_at, deleted_at)
  ON contracts TO app_user;
--> statement-breakpoint

-- 4. A signature and the executed PDF are kept as written.
GRANT SELECT, INSERT ON contract_signatures TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT ON contract_files TO app_user;
--> statement-breakpoint

-- 5. A request keeps the questions it was sent with; its answers are given once, and it is
--    reminded once.
GRANT SELECT, INSERT ON questionnaire_requests TO app_user;
--> statement-breakpoint
GRANT UPDATE (answers, answered_at, reminded_at) ON questionnaire_requests TO app_user;
--> statement-breakpoint

-- 6. What a sent contract says is what the client signs: once it has its hash, the database
--    refuses to change its words, its hash or its text, and refuses to put it aside.
CREATE FUNCTION contracts_sent_stays()
  RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'What a sent contract says cannot be changed.'
    USING ERRCODE = 'check_violation', CONSTRAINT = 'contracts_sent_stays';
END
$$;
--> statement-breakpoint
CREATE TRIGGER contracts_sent_stays
  BEFORE UPDATE ON contracts
  FOR EACH ROW
  WHEN (OLD.content_hash IS NOT NULL AND (
         NEW.content_hash IS DISTINCT FROM OLD.content_hash
      OR NEW.blocks IS DISTINCT FROM OLD.blocks
      OR NEW.title IS DISTINCT FROM OLD.title
      OR NEW.body IS DISTINCT FROM OLD.body
      OR NEW.values IS DISTINCT FROM OLD.values
      OR NEW.appointment_id IS DISTINCT FROM OLD.appointment_id
      OR NEW.sent_at IS DISTINCT FROM OLD.sent_at
      OR NEW.send_approval_id IS DISTINCT FROM OLD.send_approval_id
      OR NEW.deleted_at IS NOT NULL))
  EXECUTE FUNCTION contracts_sent_stays();
--> statement-breakpoint

-- 7. Answers, once given, are what the client said.
CREATE FUNCTION questionnaire_requests_answered_stays()
  RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Answers that were given cannot be changed.'
    USING ERRCODE = 'check_violation', CONSTRAINT = 'questionnaire_requests_answered_stays';
END
$$;
--> statement-breakpoint
CREATE TRIGGER questionnaire_requests_answered_stays
  BEFORE UPDATE OF answers, answered_at ON questionnaire_requests
  FOR EACH ROW
  WHEN (OLD.answered_at IS NOT NULL)
  EXECUTE FUNCTION questionnaire_requests_answered_stays();
--> statement-breakpoint

-- 8. The sweep that closes contracts nobody signed in time and reminds clients who have not
--    answered starts with no studio. This function names the studios with something due, and
--    nothing else. It runs as the table owner, who is subject to row-level security too, so the
--    owner gets one narrow policy on each table.
CREATE POLICY contract_sweeper_sees_open ON contracts
  FOR SELECT TO CURRENT_USER
  USING (status = 'sent');
--> statement-breakpoint
CREATE POLICY questionnaire_sweeper_sees_unreminded ON questionnaire_requests
  FOR SELECT TO CURRENT_USER
  USING (answered_at IS NULL AND reminded_at IS NULL);
--> statement-breakpoint
CREATE FUNCTION paperwork_due_scopes(now_at timestamptz, reminds_before timestamptz)
  RETURNS TABLE (studio_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  BEGIN ATOMIC
    SELECT c.studio_id
      FROM contracts c
     WHERE c.status = 'sent' AND c.open_until <= now_at
    UNION
    SELECT r.studio_id
      FROM questionnaire_requests r
     WHERE r.answered_at IS NULL AND r.reminded_at IS NULL
       AND r.open_until > now_at AND r.open_until <= reminds_before;
  END;
--> statement-breakpoint
REVOKE ALL ON FUNCTION paperwork_due_scopes(timestamptz, timestamptz) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION paperwork_due_scopes(timestamptz, timestamptz) TO app_user;
