-- Policies and privileges of the client portal and galleries (ADRs 0053, 0054). Hand-written.

-- 1. Every one of them is a tenant table: a studio's transactions see that studio's rows only,
--    so a sign-in at one studio can never be found from another studio's host.
CALL enable_tenant_rls('portal_viewers');
--> statement-breakpoint
CALL enable_tenant_rls('portal_links');
--> statement-breakpoint
CALL enable_tenant_rls('portal_sessions');
--> statement-breakpoint
CALL enable_tenant_rls('galleries');
--> statement-breakpoint
CALL enable_tenant_rls('gallery_photos');
--> statement-breakpoint
CALL enable_tenant_rls('gallery_viewers');
--> statement-breakpoint
CALL enable_tenant_rls('gallery_picks');
--> statement-breakpoint
CALL enable_tenant_rls('gallery_zips');
--> statement-breakpoint

-- 2. A viewer is one address at one studio; its spelling (the key) is fixed. It may be linked
--    to the client with that address later.
GRANT SELECT, INSERT ON portal_viewers TO app_user;
--> statement-breakpoint
GRANT UPDATE (email, client_id) ON portal_viewers TO app_user;
--> statement-breakpoint

-- 3. A link is fixed but for its hash, kept once the email is on its way, and its use.
GRANT SELECT, INSERT ON portal_links TO app_user;
--> statement-breakpoint
GRANT UPDATE (token_hash, sent_at, used_at) ON portal_links TO app_user;
--> statement-breakpoint

-- 4. A session only ends.
GRANT SELECT, INSERT ON portal_sessions TO app_user;
--> statement-breakpoint
GRANT UPDATE (ended_at) ON portal_sessions TO app_user;
--> statement-breakpoint

-- 5. A gallery's client and its public reference are fixed; the studio's settings change,
--    and it is removed with undo.
GRANT SELECT, INSERT ON galleries TO app_user;
--> statement-breakpoint
GRANT UPDATE (title, watermark, downloads, selecting, selection_max, open_until, sent_at,
              send_approval_id, reminded_at, updated_at, deleted_at)
  ON galleries TO app_user;
--> statement-breakpoint

-- 6. A photograph's place in its gallery changes. Its row goes only with its file, when the
--    file is erased for good (the foreign key cascades; ADR 0035).
GRANT SELECT, INSERT ON gallery_photos TO app_user;
--> statement-breakpoint
GRANT UPDATE (position) ON gallery_photos TO app_user;
--> statement-breakpoint

-- 7. Who may look is added and taken away, never rewritten; when they were emailed and when
--    they sent their selection are recorded.
GRANT SELECT, INSERT ON gallery_viewers TO app_user;
--> statement-breakpoint
GRANT UPDATE (sent_at, submitted_at, submitted_count, removed_at) ON gallery_viewers TO app_user;
--> statement-breakpoint

-- 8. A pick is one viewer's, of one photograph; only what they think of it changes.
GRANT SELECT, INSERT ON gallery_picks TO app_user;
--> statement-breakpoint
GRANT UPDATE (favourite, stars, updated_at) ON gallery_picks TO app_user;
--> statement-breakpoint

-- 9. A ZIP is built once, for what it holds; then it is ready or failed, and later erased.
GRANT SELECT, INSERT ON gallery_zips TO app_user;
--> statement-breakpoint
GRANT UPDATE (status, byte_size, failure, ready_at, erased_at) ON gallery_zips TO app_user;
--> statement-breakpoint

-- 10. The daily gallery sweep starts with no studio. This function names the studios with a
--     sent gallery that closes before a moment and was not reminded yet, or a ZIP made before
--     another moment and not erased yet, and nothing else. It runs as the table owner, who is
--     subject to row-level security too, so the owner gets two narrow policies.
CREATE POLICY gallery_sweeper_sees_unreminded ON galleries
  FOR SELECT TO CURRENT_USER
  USING (sent_at IS NOT NULL AND reminded_at IS NULL AND deleted_at IS NULL);
--> statement-breakpoint
CREATE POLICY zip_sweeper_sees_kept ON gallery_zips
  FOR SELECT TO CURRENT_USER
  USING (erased_at IS NULL);
--> statement-breakpoint
CREATE FUNCTION gallery_due_scopes(now_at timestamptz, closes_before timestamptz, made_before timestamptz)
  RETURNS TABLE (studio_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  BEGIN ATOMIC
    SELECT g.studio_id
      FROM galleries g
     WHERE g.sent_at IS NOT NULL AND g.reminded_at IS NULL AND g.deleted_at IS NULL
       AND g.open_until > now_at AND g.open_until <= closes_before
    UNION
    SELECT z.studio_id
      FROM gallery_zips z
     WHERE z.erased_at IS NULL AND z.created_at <= made_before;
  END;
--> statement-breakpoint
REVOKE ALL ON FUNCTION gallery_due_scopes(timestamptz, timestamptz, timestamptz) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION gallery_due_scopes(timestamptz, timestamptz, timestamptz) TO app_user;
