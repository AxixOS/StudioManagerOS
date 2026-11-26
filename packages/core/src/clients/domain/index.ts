/** The pure rules of clients (ADR 0046): writing one person one way, finding duplicates, reading a CSV file. */
export {
  delimiterOf,
  guessColumns,
  IMPORT_FIELDS,
  MAX_IMPORT_ROWS,
  parseCsv,
  rowsOf,
  splitName,
  type ImportField,
  type ImportRow,
} from './csv.ts';
export { DUPLICATE_REASONS, DUPLICATE_SCORES, type DuplicateReason } from './duplicates.ts';
export { emailKey, phoneKey } from './keys.ts';
