-- The configured product a print order is placed from (ADR 0055). Hand-written.

-- Recorded once, before the order is submitted, so a retry places the same build under the same key.
GRANT UPDATE (lab_build_id) ON print_orders TO app_user;
