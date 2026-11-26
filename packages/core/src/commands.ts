/**
 * Every command the product has. A command that is not listed here cannot run:
 * the kernel refuses anything the registry does not know.
 */
import { AI_COMMANDS } from './ai/commands/usage.ts';
import { appointmentAdd, appointmentCancel, appointmentList } from './booking/commands/calendar.ts';
import {
  bookingConfirmationMail,
  bookingLetter,
  bookingMarkSent,
} from './booking/commands/mail.ts';
import { bookingCancelOwn, bookingManage, bookingMoveOwn } from './booking/commands/manage.ts';
import { bookingAvailability, bookingRequest } from './booking/commands/public.ts';
import { bookingAsk, leadBook } from './booking/commands/asked.ts';
import {
  calendarConnect,
  calendarConnection,
  calendarDisconnect,
  calendarRecordBusy,
  calendarRecordFailure,
  calendarRecordToken,
  calendarStatus,
} from './booking/commands/sync.ts';
import {
  blockedTimeAdd,
  blockedTimeRemove,
  bookingHours,
  bookingSetHours,
  bookingTypeAdd,
  bookingTypeList,
  bookingTypeRemove,
  bookingTypeUpdate,
} from './booking/commands/types.ts';
import {
  clientAdd,
  clientGet,
  clientList,
  clientRemove,
  clientRestore,
  clientUpdate,
} from './clients/commands/clients.ts';
import {
  companyAdd,
  companyGet,
  companyList,
  companyRemove,
  companyRestore,
  companyUpdate,
} from './clients/commands/companies.ts';
import { clientDuplicates, clientMerge, clientUnmerge } from './clients/commands/duplicates.ts';
import { clientImport, clientImportCheck, clientImportUndo } from './clients/commands/import.ts';
import { leadBlockAdd, leadBlockList, leadBlockRemove } from './leads/commands/blocks.ts';
import { leadConvert, leadConvertCheck } from './leads/commands/convert.ts';
import { leadNotification } from './leads/commands/notify.ts';
import {
  leadAdd,
  leadGet,
  leadList,
  leadSetStatus,
  leadSetSuspect,
  leadUpdate,
} from './leads/commands/pipeline.ts';
import {
  leadSourceAdd,
  leadSourceRemove,
  leadSourceRename,
  leadSourceRestore,
} from './leads/commands/sources.ts';
import { leadSubmit } from './leads/commands/submit.ts';
import { createRegistry, type Command } from './kernel/index.ts';
import {
  assetErase,
  assetErasingJob,
  assetExpire,
  assetRecordErased,
} from './media/commands/erase.ts';
import {
  assetDescribe,
  assetGet,
  assetList,
  assetRemove,
  assetRestore,
} from './media/commands/library.ts';
import {
  assetProcessingJob,
  assetRecordFailure,
  assetRecordProcessed,
} from './media/commands/process.ts';
import { assetBeginUpload, assetCompleteUpload } from './media/commands/upload.ts';
import {
  leadSourceList,
  serviceAdd,
  serviceList,
  serviceRemove,
  serviceRestore,
  serviceUpdate,
} from './offer/commands/services.ts';
import { onboardingCompose } from './onboarding/commands/compose.ts';
import { onboardingStart, onboardingStatus } from './onboarding/commands/run.ts';
import {
  onboardingFail,
  onboardingJob,
  onboardingKeepFacts,
  onboardingKeepPages,
  onboardingNote,
  onboardingPages,
  onboardingRefuse,
} from './onboarding/commands/work.ts';
import {
  memberAcceptInvitation,
  memberViewInvitation,
} from './members/commands/accept-invitation.ts';
import {
  memberInvitationEmail,
  memberMarkInvitationSent,
} from './members/commands/deliver-invitation.ts';
import { memberInvite } from './members/commands/invite.ts';
import { memberList } from './members/commands/list.ts';
import {
  memberRestoreInvitation,
  memberRevokeInvitation,
} from './members/commands/revoke-invitation.ts';
import { proposalWaitingCommand } from './proposals/commands/waiting.ts';
import { sandboxListMessages } from './sandbox/commands/messages.ts';
import {
  pageAutosave,
  pageDiscardDraft,
  pageDraft,
  pagePreviewDraft,
  pageVersions,
} from './site/commands/drafts.ts';
import { pageAddPictures, pageGalleries } from './site/commands/galleries.ts';
import { siteLegal, siteSetLegal } from './site/commands/legal.ts';
import { siteFooter, siteSetFooter } from './site/commands/footer.ts';
import { siteGet, siteSetLook } from './site/commands/look.ts';
import { siteAssistants, siteSetAssistants } from './site/commands/assistants.ts';
import { assetSuggestDescription, assetUndescribed } from './media/commands/suggest.ts';
import { pageMove } from './site/commands/move.ts';
import {
  pageCancelSchedule,
  pageDueSchedules,
  pagePublishScheduled,
  pageSchedulePublish,
} from './site/commands/schedule.ts';
import { pageCreate, pageGet, pageList, pageSaveDraft } from './site/commands/pages.ts';
import { pagePublish, pageUnpublish } from './site/commands/publish.ts';
import {
  redirectAdd,
  redirectImport,
  redirectList,
  redirectRemove,
} from './site/commands/redirects.ts';
import { sitePreviewPage, siteViewMap, siteViewPage } from './site/commands/view.ts';
import { sitePreviewLink, sitePublish } from './site/commands/whole-site.ts';
import { documentCreate, documentRemove, documentSave } from './invoicing/commands/drafts.ts';
import { creditNoteCreate, documentIssue } from './invoicing/commands/issue.ts';
import {
  documentLetter,
  documentRecordFile,
  invoicingMarkReminded,
  invoicingRemindersDue,
} from './invoicing/commands/jobs.ts';
import { paymentRecord, paymentReverse } from './invoicing/commands/payments.ts';
import {
  invoicingDisableReminders,
  invoicingEnableReminders,
  invoicingSetSettings,
  invoicingSettings,
} from './invoicing/commands/settings.ts';
import { documentList, documentView } from './invoicing/commands/view.ts';
import { PAYMENT_COMMANDS } from './payments/commands/index.ts';
import { VOUCHER_COMMANDS } from './vouchers/commands/index.ts';
import { CONTRACT_COMMANDS } from './contracts/commands/index.ts';
import { GALLERY_COMMANDS } from './galleries/commands/index.ts';
import { PRINT_COMMANDS } from './prints/commands/index.ts';
import { ASSISTANT_COMMANDS } from './assistant/commands/index.ts';
import { MCP_COMMANDS } from './mcp/commands/index.ts';
import { MESSAGE_COMMANDS } from './messages/commands/index.ts';
import { QUESTIONNAIRE_COMMANDS } from './questionnaires/commands/index.ts';
import { TASK_COMMANDS } from './tasks/commands/index.ts';
import { REPORT_COMMANDS } from './reports/commands/index.ts';
import { MIGRATION_COMMANDS } from './migration/commands/index.ts';
import { WRITING_COMMANDS } from './writing/commands/index.ts';
import { studioCreate } from './studios/commands/create.ts';
import { studioGet } from './studios/commands/get.ts';
import { studioUpdateProfile } from './studios/commands/update-profile.ts';

export const commands = {
  studio: {
    create: studioCreate,
    get: studioGet,
    updateProfile: studioUpdateProfile,
    ...REPORT_COMMANDS.studio,
  },
  member: {
    list: memberList,
    invite: memberInvite,
    revokeInvitation: memberRevokeInvitation,
    restoreInvitation: memberRestoreInvitation,
    viewInvitation: memberViewInvitation,
    acceptInvitation: memberAcceptInvitation,
    invitationEmail: memberInvitationEmail,
    markInvitationSent: memberMarkInvitationSent,
  },
  sandbox: {
    listMessages: sandboxListMessages,
  },
  site: {
    get: siteGet,
    setLook: siteSetLook,
    assistants: siteAssistants,
    setAssistants: siteSetAssistants,
    legal: siteLegal,
    setLegal: siteSetLegal,
    footer: siteFooter,
    setFooter: siteSetFooter,
    viewPage: siteViewPage,
    viewMap: siteViewMap,
    previewPage: sitePreviewPage,
    previewLink: sitePreviewLink,
    publish: sitePublish,
  },
  page: {
    list: pageList,
    get: pageGet,
    create: pageCreate,
    saveDraft: pageSaveDraft,
    draft: pageDraft,
    autosave: pageAutosave,
    discardDraft: pageDiscardDraft,
    previewDraft: pagePreviewDraft,
    versions: pageVersions,
    publish: pagePublish,
    unpublish: pageUnpublish,
    galleries: pageGalleries,
    addPictures: pageAddPictures,
    move: pageMove,
    schedulePublish: pageSchedulePublish,
    cancelSchedule: pageCancelSchedule,
    publishScheduled: pagePublishScheduled,
    dueSchedules: pageDueSchedules,
  },
  redirect: {
    list: redirectList,
    add: redirectAdd,
    remove: redirectRemove,
    import: redirectImport,
  },
  asset: {
    list: assetList,
    get: assetGet,
    beginUpload: assetBeginUpload,
    completeUpload: assetCompleteUpload,
    describe: assetDescribe,
    remove: assetRemove,
    restore: assetRestore,
    processingJob: assetProcessingJob,
    recordProcessed: assetRecordProcessed,
    recordFailure: assetRecordFailure,
    erase: assetErase,
    expire: assetExpire,
    erasingJob: assetErasingJob,
    recordErased: assetRecordErased,
    undescribed: assetUndescribed,
    suggestDescription: assetSuggestDescription,
  },
  service: {
    list: serviceList,
    add: serviceAdd,
    update: serviceUpdate,
    remove: serviceRemove,
    restore: serviceRestore,
  },
  leadSource: {
    list: leadSourceList,
    add: leadSourceAdd,
    rename: leadSourceRename,
    remove: leadSourceRemove,
    restore: leadSourceRestore,
  },
  lead: {
    submit: leadSubmit,
    list: leadList,
    get: leadGet,
    add: leadAdd,
    update: leadUpdate,
    setStatus: leadSetStatus,
    setSuspect: leadSetSuspect,
    convertCheck: leadConvertCheck,
    convert: leadConvert,
    book: leadBook,
    notification: leadNotification,
  },
  leadBlock: { list: leadBlockList, add: leadBlockAdd, remove: leadBlockRemove },
  bookingType: {
    list: bookingTypeList,
    add: bookingTypeAdd,
    update: bookingTypeUpdate,
    remove: bookingTypeRemove,
  },
  booking: {
    hours: bookingHours,
    setHours: bookingSetHours,
    availability: bookingAvailability,
    request: bookingRequest,
    ask: bookingAsk,
    manage: bookingManage,
    cancelOwn: bookingCancelOwn,
    moveOwn: bookingMoveOwn,
    confirmationMail: bookingConfirmationMail,
    letter: bookingLetter,
    markSent: bookingMarkSent,
  },
  blockedTime: { add: blockedTimeAdd, remove: blockedTimeRemove },
  appointment: { list: appointmentList, add: appointmentAdd, cancel: appointmentCancel },
  calendar: {
    status: calendarStatus,
    connect: calendarConnect,
    disconnect: calendarDisconnect,
    connection: calendarConnection,
    recordToken: calendarRecordToken,
    recordBusy: calendarRecordBusy,
    recordFailure: calendarRecordFailure,
  },
  client: {
    list: clientList,
    get: clientGet,
    add: clientAdd,
    update: clientUpdate,
    remove: clientRemove,
    restore: clientRestore,
    duplicates: clientDuplicates,
    merge: clientMerge,
    unmerge: clientUnmerge,
    importCheck: clientImportCheck,
    import: clientImport,
    importUndo: clientImportUndo,
    ...REPORT_COMMANDS.client,
  },
  company: {
    list: companyList,
    get: companyGet,
    add: companyAdd,
    update: companyUpdate,
    remove: companyRemove,
    restore: companyRestore,
  },
  onboarding: {
    start: onboardingStart,
    status: onboardingStatus,
    job: onboardingJob,
    note: onboardingNote,
    keepPages: onboardingKeepPages,
    pages: onboardingPages,
    keepFacts: onboardingKeepFacts,
    compose: onboardingCompose,
    refuse: onboardingRefuse,
    fail: onboardingFail,
  },
  ai: AI_COMMANDS,
  invoicing: {
    settings: invoicingSettings,
    setSettings: invoicingSetSettings,
    enableReminders: invoicingEnableReminders,
    disableReminders: invoicingDisableReminders,
    remindersDue: invoicingRemindersDue,
    markReminded: invoicingMarkReminded,
  },
  document: {
    create: documentCreate,
    save: documentSave,
    remove: documentRemove,
    view: documentView,
    list: documentList,
    issue: documentIssue,
    letter: documentLetter,
    recordFile: documentRecordFile,
    ...PAYMENT_COMMANDS.document,
  },
  creditNote: { create: creditNoteCreate },
  payment: { record: paymentRecord, reverse: paymentReverse, ...PAYMENT_COMMANDS.payment },
  payments: PAYMENT_COMMANDS.payments,
  checkout: PAYMENT_COMMANDS.checkout,
  stripe: PAYMENT_COMMANDS.stripe,
  invoice: PAYMENT_COMMANDS.invoice,
  refund: PAYMENT_COMMANDS.refund,
  ...VOUCHER_COMMANDS,
  ...GALLERY_COMMANDS,
  ...PRINT_COMMANDS,
  ...ASSISTANT_COMMANDS,
  ...MCP_COMMANDS,
  ...CONTRACT_COMMANDS,
  ...QUESTIONNAIRE_COMMANDS,
  ...MESSAGE_COMMANDS,
  ...TASK_COMMANDS,
  report: REPORT_COMMANDS.report,
  accounting: REPORT_COMMANDS.accounting,
  writing: WRITING_COMMANDS,
  migration: MIGRATION_COMMANDS,
  // The registry is read when the command runs, long after this module has finished.
  proposal: { waiting: proposalWaitingCommand((name) => registry.get(name)?.permission) },
} as const;

export const allCommands: readonly Command[] = Object.values(commands).flatMap(
  (feature) => Object.values(feature) as Command[],
);

export const registry = createRegistry(allCommands);
