-- Policies and privileges of the studio's data export and a client's erasure (ADR 0060). Hand-written.

-- 1. A tenant table: a studio's transactions see that studio's rows only.
CALL enable_tenant_rls('data_exports');
--> statement-breakpoint

-- 2. An export is asked for once and moves from building to ready or failed.
GRANT SELECT, INSERT ON data_exports TO app_user;
--> statement-breakpoint
GRANT UPDATE (status, object_key, byte_size, ready_at, expires_at) ON data_exports TO app_user;
--> statement-breakpoint

-- 3. Erasing a client anonymises what is theirs and is not a record the law keeps: their own row,
--    their enquiries' words, their emails in the thread, and their way into the portal.
GRANT UPDATE (erased_at) ON clients TO app_user;
--> statement-breakpoint
GRANT UPDATE (message) ON leads TO app_user;
--> statement-breakpoint
GRANT UPDATE (from_address, to_address, subject, text) ON client_messages TO app_user;
--> statement-breakpoint
GRANT UPDATE (email_key) ON portal_viewers TO app_user;
--> statement-breakpoint

-- 4. Answers that were given stay what the client said, except that erasing the client empties
--    them: the one change the database lets through is to no answers at all.
CREATE OR REPLACE FUNCTION questionnaire_requests_answered_stays()
  RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.answers = '{}'::jsonb AND NEW.answered_at IS NOT DISTINCT FROM OLD.answered_at THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Answers that were given cannot be changed.'
    USING ERRCODE = 'check_violation', CONSTRAINT = 'questionnaire_requests_answered_stays';
END
$$;
