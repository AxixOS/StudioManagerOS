-- Policies, privileges and the two narrow lookups of payments (ADRs 0009, 0051). Hand-written.

-- 1. Every one of them is a tenant table: a studio's transactions see that studio's rows only.
CALL enable_tenant_rls('stripe_accounts');
--> statement-breakpoint
CALL enable_tenant_rls('checkouts');
--> statement-breakpoint
CALL enable_tenant_rls('stripe_events');
--> statement-breakpoint
CALL enable_tenant_rls('refunds');
--> statement-breakpoint
CALL enable_tenant_rls('document_shares');
--> statement-breakpoint

-- 2. A studio's Stripe account is connected once and followed; its id, once made, is fixed.
GRANT SELECT, INSERT ON stripe_accounts TO app_user;
--> statement-breakpoint
GRANT UPDATE (account_id, card_payments, requirements_due, link_requested_at, onboarding_url,
              onboarding_url_expires_at, failure, checked_at, updated_at)
  ON stripe_accounts TO app_user;
--> statement-breakpoint

-- 3. A checkout follows its session; what was asked (invoice, amount, balance) is fixed.
GRANT SELECT, INSERT ON checkouts TO app_user;
--> statement-breakpoint
GRANT UPDATE (status, session_id, url, expires_at, payment_intent_id, payment_id, failure, updated_at)
  ON checkouts TO app_user;
--> statement-breakpoint

-- 4. An event from Stripe is kept as it came; only whether and how it was processed is added.
GRANT SELECT, INSERT ON stripe_events TO app_user;
--> statement-breakpoint
GRANT UPDATE (processed_at, outcome) ON stripe_events TO app_user;
--> statement-breakpoint

-- 5. A refund follows Stripe's answer; what was approved (payment, amount, approval) is fixed.
GRANT SELECT, INSERT ON refunds TO app_user;
--> statement-breakpoint
GRANT UPDATE (status, stripe_refund_id, credit_note_id, failure, settled_at) ON refunds TO app_user;
--> statement-breakpoint

-- 6. A client's link: a new send replaces the token, and says when it went out.
GRANT SELECT, INSERT ON document_shares TO app_user;
--> statement-breakpoint
GRANT UPDATE (approval_id, token_hash, sent_at) ON document_shares TO app_user;
--> statement-breakpoint

-- 7. Receipts are a standing approval, as reminders are; a receipt is recorded once.
GRANT UPDATE (receipts_approval_id) ON invoice_settings TO app_user;
--> statement-breakpoint
GRANT UPDATE (receipt_sent_at) ON payments TO app_user;
--> statement-breakpoint

-- 8. An event arrives with no studio, only the account it happened on. This function names the
--    studio of one exact account and nothing else; the reconciliation sweep gets the studios
--    that have an account. Both run as the table owner, who gets one narrow policy.
CREATE POLICY stripe_account_lookup ON stripe_accounts
  FOR SELECT TO CURRENT_USER
  USING (account_id IS NOT NULL);
--> statement-breakpoint
CREATE FUNCTION studio_for_stripe_account(account text)
  RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  BEGIN ATOMIC
    SELECT a.studio_id FROM stripe_accounts a WHERE a.account_id = account;
  END;
--> statement-breakpoint
REVOKE ALL ON FUNCTION studio_for_stripe_account(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION studio_for_stripe_account(text) TO app_user;
--> statement-breakpoint
CREATE FUNCTION stripe_connected_scopes()
  RETURNS TABLE (studio_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  BEGIN ATOMIC
    SELECT a.studio_id FROM stripe_accounts a WHERE a.account_id IS NOT NULL;
  END;
--> statement-breakpoint
REVOKE ALL ON FUNCTION stripe_connected_scopes() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION stripe_connected_scopes() TO app_user;
