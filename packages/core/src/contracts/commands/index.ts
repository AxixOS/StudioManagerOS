/** The contract commands (ADR 0058), grouped as the registry names them. */
import { contractCreate, contractPutAside, contractUpdate } from './drafts.ts';
import { contractCloseDue, contractLetter, contractRecordFile } from './jobs.ts';
import { contractPortalView } from './portal.ts';
import { contractSend } from './send.ts';
import { contractCountersign, contractDecline, contractSign } from './sign.ts';
import {
  contractAddStarters,
  contractArchiveTemplate,
  contractSaveTemplate,
  contractTemplates,
} from './templates.ts';
import { contractList, contractView } from './view.ts';

export const CONTRACT_COMMANDS = {
  contract: {
    templates: contractTemplates,
    addStarters: contractAddStarters,
    saveTemplate: contractSaveTemplate,
    archiveTemplate: contractArchiveTemplate,
    create: contractCreate,
    update: contractUpdate,
    putAside: contractPutAside,
    list: contractList,
    view: contractView,
    send: contractSend,
    portalView: contractPortalView,
    sign: contractSign,
    decline: contractDecline,
    countersign: contractCountersign,
    letter: contractLetter,
    recordFile: contractRecordFile,
    closeDue: contractCloseDue,
  },
} as const;
