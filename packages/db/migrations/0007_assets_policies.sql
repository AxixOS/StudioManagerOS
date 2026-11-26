-- Policies and privileges for uploaded files (ADRs 0005, 0011, 0026). Hand-written.

-- 1. A tenant table: a studio's transactions see that studio's files only.
CALL enable_tenant_rls('assets');
--> statement-breakpoint

-- 2. What a file is and where it lies is fixed the moment its upload begins:
--    its public name, its key in storage, and the name, type and size it was
--    announced with. The application may change only what happens afterwards:
--    its state, what the pipeline measured and made, its description, and
--    whether the studio has removed it.
GRANT SELECT, INSERT ON assets TO app_user;
--> statement-breakpoint
GRANT UPDATE (
  status, pending_upload, width, height, blur, variants, pipeline_version, failure,
  alt, deleted_at, updated_at
) ON assets TO app_user;
