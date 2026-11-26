-- Policies and privileges for redirects and for moving a page (ADR 0038). Hand-written.

-- 1. A tenant table: a studio's transactions see that studio's redirects only.
CALL enable_tenant_rls('redirects');
--> statement-breakpoint

-- 2. A redirect is written once. Where it leads can change, when the page it led
--    to moves again. It is deleted when a page goes public at its address, or when
--    a person takes it away.
GRANT SELECT, INSERT, DELETE ON redirects TO app_user;
--> statement-breakpoint
GRANT UPDATE (to_path) ON redirects TO app_user;
--> statement-breakpoint

-- 3. A page's kind is fixed at insert. Its address may change now, and the moment
--    it first went public is recorded.
GRANT UPDATE (path, first_published_at) ON pages TO app_user;
--> statement-breakpoint

-- 4. An address that was ever public never just disappears. Whoever changes the
--    address of such a page must have left a redirect from the old one, in the
--    same transaction: the database refuses the change otherwise, whatever code
--    asks for it. The function runs as the caller, so it sees the caller's studio.
CREATE FUNCTION pages_address_leaves_a_redirect()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.first_published_at IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM redirects r
        WHERE r.studio_id = OLD.studio_id AND r.from_path = OLD.path
     ) THEN
    RAISE EXCEPTION 'A page that was public cannot leave % without a redirect from it.', OLD.path
      USING ERRCODE = 'check_violation', CONSTRAINT = 'pages_address_leaves_a_redirect';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER pages_address_leaves_a_redirect
  BEFORE UPDATE OF path ON pages
  FOR EACH ROW
  WHEN (OLD.path IS DISTINCT FROM NEW.path)
  EXECUTE FUNCTION pages_address_leaves_a_redirect();
--> statement-breakpoint

-- 5. The moment a page first went public is set once and then stays.
CREATE FUNCTION pages_first_time_stays()
  RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'The moment a page first went public cannot be changed.'
    USING ERRCODE = 'check_violation', CONSTRAINT = 'pages_first_time_stays';
END
$$;
--> statement-breakpoint
CREATE TRIGGER pages_first_time_stays
  BEFORE UPDATE OF first_published_at ON pages
  FOR EACH ROW
  WHEN (OLD.first_published_at IS NOT NULL AND OLD.first_published_at IS DISTINCT FROM NEW.first_published_at)
  EXECUTE FUNCTION pages_first_time_stays();
--> statement-breakpoint

-- 6. A request for a studio's site arrives with a host name and an address, and
--    the studio is not known yet. This function answers one question, for one
--    exact host and one exact address: where does that address lead now? It
--    cannot list redirects. Like `site_for_host` it runs as the table owner, who
--    is subject to row-level security too, so the owner gets one narrow policy.
--
--    A page that is public at an address always wins over a redirect from that
--    address: the function leaves such a redirect out. So no redirect, however
--    it got there, can hide a page that somebody published. For that the owner
--    may see which addresses have a public page, and nothing else of a page.
CREATE POLICY redirect_lookup ON redirects FOR SELECT TO CURRENT_USER
  USING (true);
--> statement-breakpoint
CREATE POLICY live_address_lookup ON pages FOR SELECT TO CURRENT_USER
  USING (published_version_id IS NOT NULL);
--> statement-breakpoint
CREATE FUNCTION site_redirect_for(lookup_host text, lookup_path text)
  RETURNS TABLE (to_path text)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  BEGIN ATOMIC
    SELECT r.to_path
      FROM domains d
      JOIN redirects r ON r.studio_id = d.studio_id
     WHERE d.host = lower(lookup_host)
       AND r.from_path = lookup_path
       AND NOT EXISTS (
             SELECT 1 FROM pages p
              WHERE p.studio_id = r.studio_id
                AND p.path = r.from_path
                AND p.published_version_id IS NOT NULL
           );
  END;
--> statement-breakpoint
REVOKE ALL ON FUNCTION site_redirect_for(text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION site_redirect_for(text, text) TO app_user;
