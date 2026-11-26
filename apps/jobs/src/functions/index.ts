import type { Container } from '../container.ts';
import { magicLinkSend } from './auth/magic-link-send.ts';
import { bookingChanged, bookingConfirm, bookingRemind } from './booking/booking-mail.ts';
import { calendarConnect, calendarSweep } from './booking/calendar-sync.ts';
import { contractExecute, paperworkSweep } from './contracts/contract-jobs.ts';
import { documentArchive } from './invoicing/document-archive.ts';
import {
  automationRun,
  mailDomainCheck,
  sequenceDeliver,
  sequenceEnroll,
  sequenceSweep,
} from './messages/mail-jobs.ts';
import { invoiceReminders } from './invoicing/invoice-reminders.ts';
import { leadNotify } from './leads/lead-notify.ts';
import { assetErase, assetExpire } from './media/asset-erase.ts';
import { imageProcess } from './media/image-process.ts';
import { invitationSend } from './members/invitation-send.ts';
import { gallerySelectionNotify, portalLinkSend } from './galleries/gallery-mail.ts';
import { gallerySweep } from './galleries/gallery-sweep.ts';
import { galleryZip } from './galleries/zip-build.ts';
import { assistantReply } from './assistant/reply.ts';
import { printSweep } from './prints/lab-events.ts';
import { printAccount, printEvent, printPlace, printPrice } from './prints/print-jobs.ts';
import { onboardingRun } from './onboarding/run.ts';
import { paymentsCheck, paymentsOnboarding } from './payments/account.ts';
import { paymentsCheckout } from './payments/checkout.ts';
import { stripeEvent } from './payments/events.ts';
import { documentSend, paymentReceipt } from './payments/mail.ts';
import { paymentsReconcile } from './payments/reconcile.ts';
import { paymentsRefund } from './payments/refund.ts';
import { outboxSweep } from './platform/outbox-sweep.ts';
import { voucherSend } from './vouchers/voucher-send.ts';
import { studioExportBuild } from './reports/export-build.ts';
import { migrationCopyPhotos } from './migration/copy.ts';
import { migrationImport, migrationSurvey } from './migration/import.ts';
import { writingWrite } from './writing/write.ts';
import { pagePublishScheduled, pageSchedulesSweep } from './site/publish-scheduled.ts';

/** Every function the job system can run. A function that is not listed here does not exist. */
export const functionsOf = (c: Container) => [
  magicLinkSend(c),
  invitationSend(c),
  leadNotify(c),
  bookingConfirm(c),
  bookingRemind(c),
  bookingChanged(c),
  calendarConnect(c),
  calendarSweep(c),
  documentArchive(c),
  invoiceReminders(c),
  imageProcess(c),
  assetErase(c),
  assetExpire(c),
  onboardingRun(c),
  outboxSweep(c),
  pagePublishScheduled(c),
  pageSchedulesSweep(c),
  paymentsOnboarding(c),
  paymentsCheck(c),
  paymentsCheckout(c),
  stripeEvent(c),
  paymentsRefund(c),
  paymentsReconcile(c),
  documentSend(c),
  paymentReceipt(c),
  voucherSend(c),
  portalLinkSend(c),
  gallerySelectionNotify(c),
  galleryZip(c),
  gallerySweep(c),
  contractExecute(c),
  paperworkSweep(c),
  sequenceEnroll(c),
  sequenceDeliver(c),
  sequenceSweep(c),
  automationRun(c),
  mailDomainCheck(c),
  printAccount(c),
  printPrice(c),
  assistantReply(c),
  printPlace(c),
  printEvent(c),
  printSweep(c),
  studioExportBuild(c),
  writingWrite(c),
  migrationSurvey(c),
  migrationImport(c),
  migrationCopyPhotos(c),
];
