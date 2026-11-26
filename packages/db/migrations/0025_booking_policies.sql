-- Policies and privileges for booking types, opening hours, blocked times and appointments (ADR 0047). Hand-written.

-- 1. Every one of them is a tenant table: a studio's transactions see that studio's rows only.
CALL enable_tenant_rls('booking_types');
--> statement-breakpoint
CALL enable_tenant_rls('opening_hours');
--> statement-breakpoint
CALL enable_tenant_rls('blocked_times');
--> statement-breakpoint
CALL enable_tenant_rls('appointments');
--> statement-breakpoint

-- 2. A booking type is removed by marking it, so that removing can be undone.
GRANT SELECT, INSERT ON booking_types TO app_user;
--> statement-breakpoint
GRANT UPDATE (name, description, duration_minutes, buffer_before_minutes, buffer_after_minutes,
              notice_minutes, horizon_days, daily_cap, step_minutes, location, amount_minor,
              currency, cancel_until_hours, bookable, position, updated_at, deleted_at)
  ON booking_types TO app_user;
--> statement-breakpoint

-- 3. The weekly hours are replaced as a whole; a blocked time is added and removed.
GRANT SELECT, INSERT, DELETE ON opening_hours TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON blocked_times TO app_user;
--> statement-breakpoint

-- 4. An appointment is moved or cancelled, never deleted: a cancelled one stays, and blocks
--    nothing. Who it is for and how it came to be are fixed at insert. Its link's hash is
--    written when the confirmation goes out, and a new one replaces it.
GRANT SELECT, INSERT ON appointments TO app_user;
--> statement-breakpoint
GRANT UPDATE (title, starts_at, ends_at, location, notes, status, manage_token_hash, confirmation_sent_at,
              reminder_sent_at, cancelled_at, cancelled_by_type, updated_at)
  ON appointments TO app_user;
