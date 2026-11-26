-- Policies, privileges and the guards of issued documents (ADRs 0008, 0050). Hand-written.

-- 1. Every one of them is a tenant table: a studio's transactions see that studio's rows only.
CALL enable_tenant_rls('invoice_settings');
--> statement-breakpoint
CALL enable_tenant_rls('documents');
--> statement-breakpoint
CALL enable_tenant_rls('document_lines');
--> statement-breakpoint
CALL enable_tenant_rls('document_counters');
--> statement-breakpoint
CALL enable_tenant_rls('document_files');
--> statement-breakpoint
CALL enable_tenant_rls('payments');
--> statement-breakpoint
CALL enable_tenant_rls('document_reminders');
--> statement-breakpoint

-- 2. A studio's invoicing settings are written and changed, never removed.
GRANT SELECT, INSERT ON invoice_settings TO app_user;
--> statement-breakpoint
GRANT UPDATE (country, tax_mode, prices_include_tax, payment_terms_days, account_holder, iban, bic,
              reminders_approval_id, updated_at)
  ON invoice_settings TO app_user;
--> statement-breakpoint

-- 3. A document is never deleted: a draft is removed by marking it, so that can be undone, and
--    an issued one stays for good (§ 132 BAO). Its kind, studio and origins are fixed at insert.
GRANT SELECT, INSERT ON documents TO app_user;
--> statement-breakpoint
GRANT UPDATE (status, client_id, appointment_id, locale, currency, tax_mode, prices_include_tax,
              discount_minor, show_company, service_from, service_until, valid_until, note, number,
              issued_at, issued_by, issue_date, due_date, snapshot, gross_minor, updated_at, deleted_at)
  ON documents TO app_user;
--> statement-breakpoint

-- 4. A draft's lines are written as a whole and replaced as a whole.
GRANT SELECT, INSERT, DELETE ON document_lines TO app_user;
--> statement-breakpoint
GRANT UPDATE (position, description, quantity_milli, unit_price_minor, rate_bp, discount_minor)
  ON document_lines TO app_user;
--> statement-breakpoint

-- 5. A series' counter only goes up; a PDF, once made, is kept; a reminder is recorded once.
GRANT SELECT, INSERT ON document_counters TO app_user;
--> statement-breakpoint
GRANT UPDATE (last) ON document_counters TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT ON document_files TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT ON document_reminders TO app_user;
--> statement-breakpoint

-- 6. A payment recorded by mistake is reversed, never deleted or changed.
GRANT SELECT, INSERT ON payments TO app_user;
--> statement-breakpoint
GRANT UPDATE (reversed_at) ON payments TO app_user;
--> statement-breakpoint

-- 7. An issued document is what the client received: the database refuses to change it or to
--    delete it, whatever code asks (ADR 0008). Going from draft to issued is the one change of
--    status, and it happens once.
CREATE FUNCTION documents_issued_stays()
  RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'An issued document cannot be changed or deleted.'
    USING ERRCODE = 'check_violation', CONSTRAINT = 'documents_issued_stays';
END
$$;
--> statement-breakpoint
CREATE TRIGGER documents_issued_stays
  BEFORE UPDATE OR DELETE ON documents
  FOR EACH ROW
  WHEN (OLD.status = 'issued')
  EXECUTE FUNCTION documents_issued_stays();
--> statement-breakpoint

-- 8. The lines of an issued document are frozen with it. The function runs as the caller, so it
--    sees the caller's studio only, which is the studio the line belongs to.
CREATE FUNCTION document_lines_follow_their_draft()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
AS $$
DECLARE
  line document_lines%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN line := OLD; ELSE line := NEW; END IF;
  IF EXISTS (
       SELECT 1 FROM documents d
        WHERE d.studio_id = line.studio_id AND d.id = line.document_id AND d.status = 'issued'
     ) OR (TG_OP = 'UPDATE' AND EXISTS (
       SELECT 1 FROM documents d
        WHERE d.studio_id = OLD.studio_id AND d.id = OLD.document_id AND d.status = 'issued'
     )) THEN
    RAISE EXCEPTION 'The lines of an issued document cannot be changed.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'document_lines_follow_their_draft';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER document_lines_follow_their_draft
  BEFORE INSERT OR UPDATE OR DELETE ON document_lines
  FOR EACH ROW
  EXECUTE FUNCTION document_lines_follow_their_draft();
--> statement-breakpoint

-- 9. The payment-reminder sweep starts with no studio. This function names the studios that
--    switched reminders on (a standing approval, ADR 0020) and nothing else. It runs as the
--    table owner, who is subject to row-level security too, so the owner gets one narrow policy.
CREATE POLICY reminder_sweeper_sees_enabled ON invoice_settings
  FOR SELECT TO CURRENT_USER
  USING (reminders_approval_id IS NOT NULL);
--> statement-breakpoint
CREATE FUNCTION invoice_reminder_scopes()
  RETURNS TABLE (studio_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  BEGIN ATOMIC
    SELECT s.studio_id FROM invoice_settings s WHERE s.reminders_approval_id IS NOT NULL;
  END;
--> statement-breakpoint
REVOKE ALL ON FUNCTION invoice_reminder_scopes() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION invoice_reminder_scopes() TO app_user;
