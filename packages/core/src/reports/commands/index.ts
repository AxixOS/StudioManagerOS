/** The commands of reports and exports (ADR 0060), grouped as the registry names them. */
import {
  clientErase,
  clientExport,
  studioExport,
  studioExportData,
  studioExportReady,
  studioExports,
} from './exports.ts';
import { accountingExport, reportOverview } from './reports.ts';

export const REPORT_COMMANDS = {
  report: { overview: reportOverview },
  accounting: { export: accountingExport },
  /** Merged into the studio's own group. */
  studio: {
    export: studioExport,
    exports: studioExports,
    exportData: studioExportData,
    exportReady: studioExportReady,
  },
  /** Merged into the client group. */
  client: { export: clientExport, erase: clientErase },
} as const;
