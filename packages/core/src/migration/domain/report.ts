/**
 * What a move counts and reports (ADR 0062): per kind, what the source held,
 * what was imported and what was skipped, with the codes why. A kind is
 * complete when every row the source held was either imported or skipped with
 * a reason; nothing goes missing without a trace.
 */
import { KINDS, OLD_TABLES, type Kind } from './map.ts';

/** The kinds read from the old system's database, in the order they are imported. */
export const SOURCE_KINDS = KINDS;
/** The kinds read from the content pack: the old site's pages, and its footer. */
export const PACK_KINDS = ['pages', 'site'] as const;
export type PackKind = (typeof PACK_KINDS)[number];
export type ImportKind = Kind | PackKind;
export const IMPORT_KINDS: readonly ImportKind[] = [...PACK_KINDS, ...SOURCE_KINDS];

/** The name a kind's rows are recorded under: the old table, or the pack. */
export function sourceTableOf(kind: ImportKind): string {
  if (kind === 'pages') return 'pack_pages';
  if (kind === 'site') return 'pack_site';
  return OLD_TABLES[kind].table;
}

export interface KindReport {
  source: number;
  imported: number;
  skipped: number;
  /** Why rows were skipped: code → how many. */
  skips: Record<string, number>;
  /** Every row the source held was imported or skipped with a reason. */
  complete: boolean;
}

export type ImportReport = Record<string, KindReport>;

export function reportOf(
  survey: Record<string, number>,
  records: readonly { sourceTable: string; imported: number; skipped: number }[],
  skips: readonly { sourceTable: string; code: string; count: number }[],
): ImportReport {
  return Object.fromEntries(
    IMPORT_KINDS.map((kind) => {
      const table = sourceTableOf(kind);
      const counted = records.find((record) => record.sourceTable === table);
      const imported = counted?.imported ?? 0;
      const skipped = counted?.skipped ?? 0;
      const source = survey[kind] ?? 0;
      return [
        kind,
        {
          source,
          imported,
          skipped,
          skips: Object.fromEntries(
            skips
              .filter((skip) => skip.sourceTable === table)
              .map((skip) => [skip.code, skip.count]),
          ),
          complete: imported + skipped === source,
        },
      ];
    }),
  );
}
