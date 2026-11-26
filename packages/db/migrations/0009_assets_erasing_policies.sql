-- Erasing an uploaded file for good (ADR 0035). Hand-written.

-- 1. The application may mark a removed file as on its way out.
GRANT UPDATE (erasing_since) ON assets TO app_user;
--> statement-breakpoint

-- 2. Until now the application could not delete a file's row at all. It may
--    now, but only a row that carries the mark. The mark is set by the two
--    commands that decide an erasure and by nothing else, so no other code
--    path can make a file's row disappear, whatever it tries.
GRANT DELETE ON assets TO app_user;
--> statement-breakpoint
CREATE POLICY erased_only_when_marked ON assets AS RESTRICTIVE FOR DELETE TO app_user
  USING (erasing_since IS NOT NULL);
--> statement-breakpoint

-- 3. Once a day a job asks which studios have files whose time is up: removed
--    before one moment, begun before another and never arrived, or marked
--    before a third and still not erased. Like the outbox sweeper's question,
--    this one is asked across studios and answers with studio ids and nothing
--    else. It runs as the table owner, who is subject to row-level security
--    too, so the owner gets one narrow policy.
CREATE POLICY sweeper_sees_leaving ON assets FOR SELECT TO CURRENT_USER
  USING (deleted_at IS NOT NULL OR status = 'uploading');
--> statement-breakpoint
CREATE FUNCTION assets_due_scopes(
    removed_before timestamptz,
    begun_before timestamptz,
    marked_before timestamptz
  )
  RETURNS TABLE (studio_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  BEGIN ATOMIC
    SELECT DISTINCT a.studio_id
      FROM assets a
     WHERE (a.erasing_since IS NULL AND a.deleted_at IS NOT NULL AND a.deleted_at <= removed_before)
        OR (a.erasing_since IS NULL AND a.deleted_at IS NULL AND a.status = 'uploading'
            AND a.created_at <= begun_before)
        OR (a.erasing_since IS NOT NULL AND a.erasing_since <= marked_before);
  END;
--> statement-breakpoint
REVOKE ALL ON FUNCTION assets_due_scopes(timestamptz, timestamptz, timestamptz) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION assets_due_scopes(timestamptz, timestamptz, timestamptz) TO app_user;
