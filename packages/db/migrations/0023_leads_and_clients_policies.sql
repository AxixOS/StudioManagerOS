-- Policies and privileges for enquiries, clients and companies (ADRs 0045, 0046). Hand-written.

-- 1. Every one of them is a tenant table: a studio's transactions see that studio's rows only.
CALL enable_tenant_rls('companies');
--> statement-breakpoint
CALL enable_tenant_rls('clients');
--> statement-breakpoint
CALL enable_tenant_rls('client_imports');
--> statement-breakpoint
CALL enable_tenant_rls('client_merges');
--> statement-breakpoint
CALL enable_tenant_rls('leads');
--> statement-breakpoint
CALL enable_tenant_rls('lead_blocks');
--> statement-breakpoint
CALL enable_tenant_rls('form_sends');
--> statement-breakpoint

-- 2. A company and a client are removed by marking them, so that removing can be undone.
--    Nothing deletes their rows. Who wrote one, when, and which import brought it in are
--    fixed at insert.
GRANT SELECT, INSERT ON companies TO app_user;
--> statement-breakpoint
GRANT UPDATE (name, vat_id, email, phone, street, postcode, city, country, notes, updated_at, deleted_at)
  ON companies TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT ON clients TO app_user;
--> statement-breakpoint
GRANT UPDATE (first_name, last_name, email, email_key, phone, phone_key, street, postcode, city,
              country, company_id, lead_source_id, notes, status, merged_into_id, updated_at,
              deleted_at)
  ON clients TO app_user;
--> statement-breakpoint

-- 3. An import and a merge are records of what happened. The one thing that changes is
--    that they were taken back.
GRANT SELECT, INSERT ON client_imports TO app_user;
--> statement-breakpoint
GRANT UPDATE (undone_at) ON client_imports TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT ON client_merges TO app_user;
--> statement-breakpoint
GRANT UPDATE (undone_at) ON client_merges TO app_user;
--> statement-breakpoint

-- 4. An enquiry keeps where it came from and when. A person can correct who wrote it and
--    how to reach them, and moves it through the pipeline. It is archived, never deleted.
GRANT SELECT, INSERT ON leads TO app_user;
--> statement-breakpoint
GRANT UPDATE (status, suspect, name, email, email_key, phone, company_name, lead_source_id,
              client_id, converted_at, updated_at)
  ON leads TO app_user;
--> statement-breakpoint

-- 5. A block list entry is added and removed, never changed.
GRANT SELECT, INSERT, DELETE ON lead_blocks TO app_user;
--> statement-breakpoint

-- 6. A form handed in is counted for a day and then removed.
GRANT SELECT, INSERT, DELETE ON form_sends TO app_user;
