-- Policies and privileges of the print shop (ADR 0055). Hand-written.

-- 1. Every one of them is a tenant table: a studio's transactions see that studio's rows only.
CALL enable_tenant_rls('lab_accounts');
--> statement-breakpoint
CALL enable_tenant_rls('print_catalogue');
--> statement-breakpoint
CALL enable_tenant_rls('print_products');
--> statement-breakpoint
CALL enable_tenant_rls('print_settings');
--> statement-breakpoint
CALL enable_tenant_rls('print_orders');
--> statement-breakpoint
CALL enable_tenant_rls('lab_events');
--> statement-breakpoint

-- 2. A lab account's lab and its webhook name are fixed; its key is replaced by connecting again.
GRANT SELECT, INSERT ON lab_accounts TO app_user;
--> statement-breakpoint
GRANT UPDATE (sealed_key, status, failure, subscription_id, sealed_signing_secret, connected_by,
              connected_at, catalogue_read_at, updated_at)
  ON lab_accounts TO app_user;
--> statement-breakpoint

-- 3. The catalogue is what the lab said last: rewritten whole when it is read again.
GRANT SELECT, INSERT, DELETE ON print_catalogue TO app_user;
--> statement-breakpoint

-- 4. A product's lab product and size are fixed; its name, price and sale change, removed with undo.
GRANT SELECT, INSERT ON print_products TO app_user;
--> statement-breakpoint
GRANT UPDATE (name, price_minor, lab_price_minor, lab_price_at, on_sale, position, updated_at,
              deleted_at)
  ON print_products TO app_user;
--> statement-breakpoint

GRANT SELECT, INSERT ON print_settings TO app_user;
--> statement-breakpoint
GRANT UPDATE (shipping_minor, tax_bp, return_address, updated_at) ON print_settings TO app_user;
--> statement-breakpoint

-- 5. An order is what was bought at that price, to that address: only where it is changes.
GRANT SELECT, INSERT ON print_orders TO app_user;
--> statement-breakpoint
GRANT UPDATE (status, submission_id, lab_order_id, carrier, tracking_number, tracking_url, failure,
              paid_at, placed_at, shipped_at, updated_at)
  ON print_orders TO app_user;
--> statement-breakpoint

-- 6. An event is kept as it came; only that it was acted on is recorded.
GRANT SELECT, INSERT ON lab_events TO app_user;
--> statement-breakpoint
GRANT UPDATE (processed_at, outcome) ON lab_events TO app_user;
--> statement-breakpoint

-- 7. The lab's webhook arrives with no studio, only the random name in its address. This function
--    names the studio of one exact name and nothing else; the sweep gets the studios with orders
--    still on their way to the client. Both run as the table owner, who gets narrow policies.
CREATE POLICY lab_webhook_lookup ON lab_accounts
  FOR SELECT TO CURRENT_USER
  USING (webhook_ref IS NOT NULL);
--> statement-breakpoint
CREATE POLICY print_sweeper_sees_open ON print_orders
  FOR SELECT TO CURRENT_USER
  USING (status IN ('paid', 'placing', 'placed', 'accepted'));
--> statement-breakpoint
CREATE FUNCTION studio_for_lab_webhook(ref text)
  RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  BEGIN ATOMIC
    SELECT a.studio_id FROM lab_accounts a WHERE a.webhook_ref = ref;
  END;
--> statement-breakpoint
REVOKE ALL ON FUNCTION studio_for_lab_webhook(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION studio_for_lab_webhook(text) TO app_user;
--> statement-breakpoint
CREATE FUNCTION print_open_scopes()
  RETURNS TABLE (studio_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  BEGIN ATOMIC
    SELECT DISTINCT o.studio_id FROM print_orders o
     WHERE o.status IN ('paid', 'placing', 'placed', 'accepted');
  END;
--> statement-breakpoint
REVOKE ALL ON FUNCTION print_open_scopes() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION print_open_scopes() TO app_user;
