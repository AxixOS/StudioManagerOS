/** The commands of a move from the old system (ADR 0062), as the registry names them. */
import { migrationImportBatch } from './batch.ts';
import { migrationPhotoCopied, migrationPhotos } from './photos.ts';
import {
  migrationFinish,
  migrationImport,
  migrationRecordSurvey,
  migrationStatus,
  migrationSurvey,
} from './runs.ts';

export const MIGRATION_COMMANDS = {
  status: migrationStatus,
  survey: migrationSurvey,
  recordSurvey: migrationRecordSurvey,
  import: migrationImport,
  importBatch: migrationImportBatch,
  finish: migrationFinish,
  photos: migrationPhotos,
  photoCopied: migrationPhotoCopied,
} as const;
