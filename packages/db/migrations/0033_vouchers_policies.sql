-- Policies and privileges of vouchers and coupons (ADR 0052). Hand-written.

-- 1. Every one of them is a tenant table: a studio's transactions see that studio's rows only.
CALL enable_tenant_rls('voucher_products');
--> statement-breakpoint
CALL enable_tenant_rls('coupons');
--> statement-breakpoint
CALL enable_tenant_rls('voucher_orders');
--> statement-breakpoint
CALL enable_tenant_rls('vouchers');
--> statement-breakpoint

-- 2. A product is changed and taken off sale, removed with undo; its kind and currency are fixed,
--    so a voucher already sold never changes what it is.
GRANT SELECT, INSERT ON voucher_products TO app_user;
--> statement-breakpoint
GRANT UPDATE (name, description, price_minor, rate_bp, amounts, validity_months, on_sale, position,
              updated_at, deleted_at)
  ON voucher_products TO app_user;
--> statement-breakpoint

-- 3. A coupon's code is fixed; what it takes off, its limits and whether it is on can change.
GRANT SELECT, INSERT ON coupons TO app_user;
--> statement-breakpoint
GRANT UPDATE (value, currency, max_uses, valid_from, valid_until, product_ids, active, updated_at)
  ON coupons TO app_user;
--> statement-breakpoint

-- 4. An order is what was bought at that price: only whether it was paid changes.
GRANT SELECT, INSERT ON voucher_orders TO app_user;
--> statement-breakpoint
GRANT UPDATE (status, paid_at) ON voucher_orders TO app_user;
--> statement-breakpoint

-- 5. A voucher's code, value and validity are fixed; it is voided, and its emails recorded once.
--    What is left of it is read from the payments it made, never stored.
GRANT SELECT, INSERT ON vouchers TO app_user;
--> statement-breakpoint
GRANT UPDATE (voided_at, sent_at, gift_sent_at) ON vouchers TO app_user;
