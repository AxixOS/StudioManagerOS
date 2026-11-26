/** The portal and gallery tables of the catalogue (ADRs 0053, 0054): tenant tables whose rows change in named columns only. */
import type { Expected } from './rls-tables.ts';

export const GALLERY_TABLES: Record<string, Expected> = {
  portal_viewers: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: ['client_id', 'email', 'email_key'],
  },
  portal_links: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: ['sent_at', 'token_hash', 'used_at'],
  },
  portal_sessions: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: ['ended_at'],
  },
  galleries: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: [
      'deleted_at',
      'downloads',
      'open_until',
      'reminded_at',
      'selecting',
      'selection_max',
      'send_approval_id',
      'sent_at',
      'title',
      'updated_at',
      'watermark',
    ],
    openings: ['gallery_sweeper_sees_unreminded'],
  },
  gallery_photos: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: ['position'],
  },
  gallery_viewers: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: ['removed_at', 'sent_at', 'submitted_at', 'submitted_count'],
  },
  gallery_picks: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: ['favourite', 'stars', 'updated_at'],
  },
  gallery_zips: {
    kind: 'tenant',
    grants: ['INSERT', 'SELECT'],
    updatable: ['byte_size', 'erased_at', 'failure', 'ready_at', 'status'],
    openings: ['zip_sweeper_sees_kept'],
  },
};
