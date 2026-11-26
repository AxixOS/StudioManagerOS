-- Policies and privileges for the public site (ADRs 0005, 0013, 0026). Hand-written.

-- 1. All three are tenant tables: a studio's transactions see that studio's rows only.
CALL enable_tenant_rls('site_settings');
--> statement-breakpoint
CALL enable_tenant_rls('pages');
--> statement-breakpoint
CALL enable_tenant_rls('page_versions');
--> statement-breakpoint

-- 2. Grants, column by column where a row must not change after insert.
GRANT SELECT, INSERT ON site_settings TO app_user;
--> statement-breakpoint
GRANT UPDATE (layout, palette, updated_at) ON site_settings TO app_user;
--> statement-breakpoint
--    A page's address, language and group are fixed here. Moving a page arrives
--    together with redirects, so an address that was live never just disappears.
GRANT SELECT, INSERT ON pages TO app_user;
--> statement-breakpoint
GRANT UPDATE (nav_order, published_version_id, published_at, updated_at) ON pages TO app_user;
--> statement-breakpoint
--    A version is never edited or deleted: publishing an older one is the undo.
GRANT SELECT, INSERT ON page_versions TO app_user;
--> statement-breakpoint

-- 3. A request for a public site arrives with a host name and nothing else, so
--    the studio is not known yet. This function answers that one question, for
--    one exact host, with a studio id and that studio's main host. It cannot
--    list hosts. Like the outbox sweeper's function it runs as the table owner,
--    who is subject to row-level security too, so the owner gets one narrow policy.
CREATE POLICY host_lookup ON domains FOR SELECT TO CURRENT_USER
  USING (verified_at IS NOT NULL);
--> statement-breakpoint
CREATE FUNCTION site_for_host(lookup text)
  RETURNS TABLE (studio_id uuid, primary_host text)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  BEGIN ATOMIC
    SELECT d.studio_id, p.host
      FROM domains d
      JOIN domains p ON p.studio_id = d.studio_id AND p.is_primary
     WHERE d.host = lower(lookup);
  END;
--> statement-breakpoint
REVOKE ALL ON FUNCTION site_for_host(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION site_for_host(text) TO app_user;
