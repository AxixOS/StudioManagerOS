/** The commands of studio email (ADR 0059), grouped as the registry names them. */
import { sequenceDue, sequenceEnroll, sequencePrepare, sequenceSettle } from './delivery.ts';
import {
  messageAddDomain,
  messageCheckDomain,
  messageDomain,
  messageDomainJob,
  messageInbox,
  messageReceive,
  messageRecordDomain,
  messageThread,
  messageUnsubscribe,
} from './mail.ts';
import {
  sequenceDisable,
  sequenceEnable,
  sequenceList,
  sequenceSave,
  sequenceView,
} from './sequences.ts';
import { messageArchiveTemplate, messageSaveTemplate, messageTemplates } from './templates.ts';

export const MESSAGE_COMMANDS = {
  message: {
    templates: messageTemplates,
    saveTemplate: messageSaveTemplate,
    archiveTemplate: messageArchiveTemplate,
    unsubscribe: messageUnsubscribe,
    receive: messageReceive,
    thread: messageThread,
    inbox: messageInbox,
    domain: messageDomain,
    addDomain: messageAddDomain,
    checkDomain: messageCheckDomain,
    domainJob: messageDomainJob,
    recordDomain: messageRecordDomain,
  },
  sequence: {
    list: sequenceList,
    view: sequenceView,
    save: sequenceSave,
    enable: sequenceEnable,
    disable: sequenceDisable,
    enroll: sequenceEnroll,
    prepare: sequencePrepare,
    settle: sequenceSettle,
    due: sequenceDue,
  },
} as const;
