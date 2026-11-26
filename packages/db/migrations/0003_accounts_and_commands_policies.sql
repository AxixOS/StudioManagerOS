-- Policies and privileges for accounts, the command layer and platform rows
-- (ADRs 0005, 0006, 0007, 0020, 0025). Hand-written.
--
-- After this migration every table is one of four kinds (packages/db/README.md):
--   tenant    rows of the current studio only                    enable_tenant_rls   (0001)
--   shared    tenant rows, plus platform rows that have no studio  enable_shared_rls
--   identity  who a person is; belongs to no studio              enable_identity_rls
--   platform  facts about the database itself (platform_meta)    read-only, no row-level security

-- 1. The signed-in person of the current transaction. Set only by membershipsOf(),
--    so that a person can find the studios they work for before choosing one.
CREATE FUNCTION current_user_id() RETURNS uuid
  LANGUAGE sql STABLE
  RETURN nullif(current_setting('app.user_id', true), '')::uuid;
--> statement-breakpoint

-- 2. Shared tables. Inside a studio's context: that studio's rows and nothing else.
--    With no studio set: only platform rows, the ones whose studio_id is NULL.
--    A studio can therefore never read or write a platform row, and platform code
--    can never read or write a studio's row.
CREATE PROCEDURE enable_shared_rls(target regclass)
  LANGUAGE plpgsql
AS $$
BEGIN
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', target);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', target);
  EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %s', target);
  EXECUTE format(
    'CREATE POLICY scope_isolation ON %s FOR ALL TO app_user
       USING (studio_id = (SELECT current_studio_id())
              OR (studio_id IS NULL AND (SELECT current_studio_id()) IS NULL))
       WITH CHECK (studio_id = (SELECT current_studio_id())
              OR (studio_id IS NULL AND (SELECT current_studio_id()) IS NULL))',
    target);
END
$$;
--> statement-breakpoint
REVOKE ALL ON PROCEDURE enable_shared_rls(regclass) FROM PUBLIC;
--> statement-breakpoint

-- 3. Identity tables. Visible only when NO studio is set, so code running for a
--    studio can never read a session token, a sign-in token or a passkey.
CREATE PROCEDURE enable_identity_rls(target regclass)
  LANGUAGE plpgsql
AS $$
BEGIN
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', target);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', target);
  EXECUTE format(
    'CREATE POLICY outside_studio_context ON %s FOR ALL TO app_user
       USING ((SELECT current_studio_id()) IS NULL)
       WITH CHECK ((SELECT current_studio_id()) IS NULL)',
    target);
END
$$;
--> statement-breakpoint
REVOKE ALL ON PROCEDURE enable_identity_rls(regclass) FROM PUBLIC;
--> statement-breakpoint

CALL enable_shared_rls('audit_log');
--> statement-breakpoint
CALL enable_shared_rls('outbox');
--> statement-breakpoint
CALL enable_shared_rls('sandbox_messages');
--> statement-breakpoint
CALL enable_tenant_rls('members');
--> statement-breakpoint
CALL enable_tenant_rls('invitations');
--> statement-breakpoint
CALL enable_tenant_rls('proposals');
--> statement-breakpoint
CALL enable_identity_rls('users');
--> statement-breakpoint
CALL enable_identity_rls('sessions');
--> statement-breakpoint
CALL enable_identity_rls('accounts');
--> statement-breakpoint
CALL enable_identity_rls('verifications');
--> statement-breakpoint
CALL enable_identity_rls('passkeys');
--> statement-breakpoint
CALL enable_identity_rls('rate_limits');
--> statement-breakpoint
CALL enable_identity_rls('sign_in_requests');
--> statement-breakpoint

-- 4. Three deliberate, read-only openings. Each one is named in the catalogue test.
--    a) A person sees their own memberships in every studio.
CREATE POLICY own_memberships ON members FOR SELECT TO app_user
  USING (user_id = (SELECT current_user_id()));
--> statement-breakpoint
--    b) ...and the studios those memberships belong to (name and slug, for the studio switcher).
CREATE POLICY member_studios ON studios FOR SELECT TO app_user
  USING (id IN (SELECT m.studio_id FROM members m WHERE m.user_id = (SELECT current_user_id())));
--> statement-breakpoint
--    c) A studio sees the accounts of its own members (name and address, for the team page).
CREATE POLICY members_of_current_studio ON users FOR SELECT TO app_user
  USING (id IN (SELECT m.user_id FROM members m WHERE m.studio_id = (SELECT current_studio_id())));
--> statement-breakpoint

-- 5. Grants. Explicit per table, and per column where a row must not change after insert.
GRANT SELECT, INSERT ON members TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT ON invitations TO app_user;
--> statement-breakpoint
GRANT UPDATE (status, sent_at, accepted_at, accepted_by, revoked_at) ON invitations TO app_user;
--> statement-breakpoint
--    A proposal's command, input, hash and preview can never be changed by the application:
--    what a person approves is exactly what was stored.
GRANT SELECT, INSERT ON proposals TO app_user;
--> statement-breakpoint
GRANT UPDATE (status, decided_at, decided_by, failure) ON proposals TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT ON sandbox_messages TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON users TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON sessions, accounts, verifications, passkeys, rate_limits TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT ON sign_in_requests TO app_user;
--> statement-breakpoint
GRANT UPDATE (sent_at) ON sign_in_requests TO app_user;
--> statement-breakpoint
--    Tighten two Phase 1 grants now that their columns are known: an event is never
--    edited, only marked sent; a studio's slug is its address and does not change here.
REVOKE UPDATE ON outbox FROM app_user;
--> statement-breakpoint
GRANT UPDATE (sent_at) ON outbox TO app_user;
--> statement-breakpoint
REVOKE UPDATE ON studios FROM app_user;
--> statement-breakpoint
GRANT UPDATE (name, default_locale, time_zone, currency, updated_at) ON studios TO app_user;
--> statement-breakpoint

-- 6. The outbox sweeper must find events that were never handed over, in ANY studio.
--    This function is the only cross-studio question the application can ask, and it
--    answers with studio ids and nothing else. It runs as the table owner, who is
--    subject to row-level security too, so the owner gets one narrow policy.
CREATE POLICY sweeper_sees_unsent ON outbox FOR SELECT TO CURRENT_USER
  USING (sent_at IS NULL);
--> statement-breakpoint
CREATE FUNCTION outbox_pending_scopes(min_age_seconds integer)
  RETURNS TABLE (studio_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  BEGIN ATOMIC
    SELECT DISTINCT o.studio_id
      FROM outbox o
     WHERE o.sent_at IS NULL
       AND o.created_at <= now() - make_interval(secs => min_age_seconds);
  END;
--> statement-breakpoint
REVOKE ALL ON FUNCTION outbox_pending_scopes(integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION outbox_pending_scopes(integer) TO app_user;
