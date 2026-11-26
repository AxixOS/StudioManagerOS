/**
 * Reads Postgres's own catalogue for everything that has more say than the
 * application's role: functions that run with their owner's rights, and rules
 * the database enforces by itself whatever code asks. Each is listed here by
 * name, so a new one is a decision somebody wrote down.
 */
import { describe, expect, it } from 'vitest';
import { asSuperuser } from './helpers.ts';

describe('rights the application does not have', () => {
  it('exactly these functions run with their owner’s rights, and each answers one narrow question', async () => {
    const definer = await asSuperuser(async (client) => {
      const result = await client.query<{
        name: string;
        takes: string;
        returns: string;
        executable: boolean;
      }>(
        `select p.proname as name, pg_get_function_arguments(p.oid) as takes,
                pg_get_function_result(p.oid) as returns,
                has_function_privilege('app_user', p.oid, 'EXECUTE') as executable
           from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
          order by p.proname`,
      );
      return result.rows;
    });
    expect(definer).toEqual([
      {
        // Which studios have files whose time is up: ids only.
        name: 'assets_due_scopes',
        takes:
          'removed_before timestamp with time zone, begun_before timestamp with time zone, marked_before timestamp with time zone',
        returns: 'TABLE(studio_id uuid)',
        executable: true,
      },
      {
        // Which studios have a Google calendar to read (ADR 0048): ids only.
        name: 'calendar_connected_scopes',
        takes: '',
        returns: 'TABLE(studio_id uuid)',
        executable: true,
      },
      {
        // Which studios have a gallery to remind about or a ZIP to erase (ADR 0054): ids only.
        name: 'gallery_due_scopes',
        takes:
          'now_at timestamp with time zone, closes_before timestamp with time zone, made_before timestamp with time zone',
        returns: 'TABLE(studio_id uuid)',
        executable: true,
      },
      {
        // Which studios switched payment reminders on (ADR 0050): ids only.
        name: 'invoice_reminder_scopes',
        takes: '',
        returns: 'TABLE(studio_id uuid)',
        executable: true,
      },
      {
        // Which scopes have events nobody handed to the job system: ids only.
        name: 'outbox_pending_scopes',
        takes: 'min_age_seconds integer',
        returns: 'TABLE(studio_id uuid)',
        executable: true,
      },
      {
        // Which studios have a scheduled publication whose moment has come: ids only.
        name: 'page_schedules_due_scopes',
        takes: 'due_before timestamp with time zone',
        returns: 'TABLE(studio_id uuid)',
        executable: true,
      },
      {
        // Which studios have a contract to close or a questionnaire to remind about (ADR 0058): ids only.
        name: 'paperwork_due_scopes',
        takes: 'now_at timestamp with time zone, reminds_before timestamp with time zone',
        returns: 'TABLE(studio_id uuid)',
        executable: true,
      },
      {
        // Which studios have print orders on their way to the client (ADR 0055): ids only.
        name: 'print_open_scopes',
        takes: '',
        returns: 'TABLE(studio_id uuid)',
        executable: true,
      },
      {
        // Which studios have a sequence send due and not settled (ADR 0059): ids only.
        name: 'sequence_sends_due_scopes',
        takes: 'now_at timestamp with time zone',
        returns: 'TABLE(studio_id uuid)',
        executable: true,
      },
      {
        // Which studio answers on one exact host: its id and its main host.
        name: 'site_for_host',
        takes: 'lookup text',
        returns: 'TABLE(studio_id uuid, primary_host text)',
        executable: true,
      },
      {
        // Where one exact address on one exact host leads now, if it leads elsewhere.
        name: 'site_redirect_for',
        takes: 'lookup_host text, lookup_path text',
        returns: 'TABLE(to_path text)',
        executable: true,
      },
      {
        // Which studios have a Stripe account, for the reconciliation sweep (ADR 0051): ids only.
        name: 'stripe_connected_scopes',
        takes: '',
        returns: 'TABLE(studio_id uuid)',
        executable: true,
      },
      {
        // Which studio an inbound email was written to, by a reply token's hash or a slug (ADR 0059): an id.
        name: 'studio_for_inbound',
        takes: 'token_hash_lookup text, slug_lookup text',
        returns: 'uuid',
        executable: true,
      },
      {
        // Which studio one exact webhook name of a lab account belongs to (ADR 0055): an id, or nothing.
        name: 'studio_for_lab_webhook',
        takes: 'ref text',
        returns: 'uuid',
        executable: true,
      },
      {
        // Which studio one exact Stripe account belongs to, for the webhook: an id, or nothing.
        name: 'studio_for_stripe_account',
        takes: 'account text',
        returns: 'uuid',
        executable: true,
      },
    ]);
  });

  it('app_user cannot create anything in the schema or the database', async () => {
    const abilities = await asSuperuser(async (client) => {
      const result = await client.query<Record<string, boolean>>(
        `select has_schema_privilege('app_user', 'public', 'CREATE') as schema_create,
                has_database_privilege('app_user', current_database(), 'CREATE') as database_create,
                has_database_privilege('app_user', current_database(), 'TEMPORARY') as temporary,
                (select rolsuper or rolbypassrls or rolcreaterole or rolcreatedb
                   from pg_roles where rolname = 'app_user') as elevated`,
      );
      return result.rows[0];
    });
    expect(abilities).toEqual({
      schema_create: false,
      database_create: false,
      temporary: false,
      elevated: false,
    });
  });

  it('the database enforces exactly these rules by itself, whatever code asks', async () => {
    const triggers = await asSuperuser(async (client) => {
      const result = await client.query<{ on_table: string; name: string }>(
        `select c.relname as on_table, t.tgname as name
           from pg_trigger t join pg_class c on c.oid = t.tgrelid
          where c.relnamespace = 'public'::regnamespace and not t.tgisinternal
          order by c.relname, t.tgname`,
      );
      return result.rows;
    });
    expect(triggers).toEqual([
      // A conversation keeps the tools it was started with, so the model's reasoning stays valid (ADR 0056).
      {
        on_table: 'assistant_conversations',
        name: 'assistant_conversations_keep_their_tools',
      },
      // What a sent contract says is what the client signs (ADR 0058).
      { on_table: 'contracts', name: 'contracts_sent_stays' },
      // The lines of an issued document are frozen with it (ADR 0008).
      { on_table: 'document_lines', name: 'document_lines_follow_their_draft' },
      // An issued document is never changed or deleted (ADR 0008).
      { on_table: 'documents', name: 'documents_issued_stays' },
      // An address that was ever public cannot change unless a redirect from it exists (ADR 0038).
      { on_table: 'pages', name: 'pages_address_leaves_a_redirect' },
      // The moment a page first went public is set once.
      { on_table: 'pages', name: 'pages_first_time_stays' },
      // Answers that were given stay what the client said (ADR 0058).
      { on_table: 'questionnaire_requests', name: 'questionnaire_requests_answered_stays' },
      // A send's outcome, once given, stays what happened (ADR 0059).
      { on_table: 'sequence_sends', name: 'sequence_sends_settled_stays' },
    ]);
  });
});
