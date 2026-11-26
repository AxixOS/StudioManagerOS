-- Policies and privileges for AI usage, onboarding, and what a studio offers
-- (ADRs 0005, 0015, 0026, 0036). Hand-written.

-- 1. Six tenant tables: a studio's transactions see that studio's rows only.
CALL enable_tenant_rls('ai_usage');
--> statement-breakpoint
CALL enable_tenant_rls('onboarding_runs');
--> statement-breakpoint
CALL enable_tenant_rls('onboarding_events');
--> statement-breakpoint
CALL enable_tenant_rls('onboarding_pages');
--> statement-breakpoint
CALL enable_tenant_rls('services');
--> statement-breakpoint
CALL enable_tenant_rls('lead_sources');
--> statement-breakpoint

-- 2. What a model call cost is written once and never changed: the sum of
--    these rows is what the studio's budget is held against.
GRANT SELECT, INSERT ON ai_usage TO app_user;
--> statement-breakpoint

-- 3. A run's address and who asked for it are fixed. Only what became of it changes.
GRANT SELECT, INSERT ON onboarding_runs TO app_user;
--> statement-breakpoint
GRANT UPDATE (status, refusal, facts, summary, updated_at, finished_at)
  ON onboarding_runs TO app_user;
--> statement-breakpoint

-- 4. The progress feed and the pages that were read are evidence: append-only.
GRANT SELECT, INSERT ON onboarding_events TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT ON onboarding_pages TO app_user;
--> statement-breakpoint

-- 5. A studio edits what it offers. A row is never deleted, only marked, so a
--    removal can be undone and a later invoice can still name what was sold.
GRANT SELECT, INSERT ON services TO app_user;
--> statement-breakpoint
GRANT UPDATE (name, description, price_kind, amount_minor, currency, position, updated_at, deleted_at)
  ON services TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT ON lead_sources TO app_user;
--> statement-breakpoint
GRANT UPDATE (name, position, deleted_at) ON lead_sources TO app_user;
--> statement-breakpoint

-- 6. The preview link of a site: its hash and its end can be set and cleared.
GRANT UPDATE (preview_token_hash, preview_expires_at) ON site_settings TO app_user;
