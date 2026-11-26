/** The commands of AI writing (ADR 0061), as the registry names them. */
import {
  writingAgain,
  writingDrafts,
  writingMarkApplied,
  writingMarkUndone,
  writingRequest,
} from './drafts.ts';
import { writingPrepare, writingRecord } from './jobs.ts';

export const WRITING_COMMANDS = {
  request: writingRequest,
  again: writingAgain,
  drafts: writingDrafts,
  markApplied: writingMarkApplied,
  markUndone: writingMarkUndone,
  prepare: writingPrepare,
  record: writingRecord,
} as const;
