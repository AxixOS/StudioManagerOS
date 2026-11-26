/**
 * The interface text, one catalogue per feature, kept next to that feature
 * (ADR 0014). A repository test checks that German and English hold the same
 * messages, and that every message is used.
 */
import type { Locale } from '@studio/core';
import authDe from '@/features/auth/messages/de.json';
import authEn from '@/features/auth/messages/en.json';
import bookingDe from '@/features/booking/messages/de.json';
import bookingEn from '@/features/booking/messages/en.json';
import clientsDe from '@/features/clients/messages/de.json';
import clientsEn from '@/features/clients/messages/en.json';
import contractsDe from '@/features/contracts/messages/de.json';
import contractsEn from '@/features/contracts/messages/en.json';
import galleriesDe from '@/features/galleries/messages/de.json';
import galleriesEn from '@/features/galleries/messages/en.json';
import assistantDe from '@/features/assistant/messages/de.json';
import connectDe from '@/features/connect/messages/de.json';
import connectEn from '@/features/connect/messages/en.json';
import assistantEn from '@/features/assistant/messages/en.json';
import printsDe from '@/features/prints/messages/de.json';
import proposalsDe from '@/features/proposals/messages/de.json';
import questionnairesDe from '@/features/questionnaires/messages/de.json';
import questionnairesEn from '@/features/questionnaires/messages/en.json';
import proposalsEn from '@/features/proposals/messages/en.json';
import printsEn from '@/features/prints/messages/en.json';
import invoicingDe from '@/features/invoicing/messages/de.json';
import invoicingEn from '@/features/invoicing/messages/en.json';
import leadsDe from '@/features/leads/messages/de.json';
import leadsEn from '@/features/leads/messages/en.json';
import mediaDe from '@/features/media/messages/de.json';
import messagesDe from '@/features/messages/messages/de.json';
import messagesEn from '@/features/messages/messages/en.json';
import mediaEn from '@/features/media/messages/en.json';
import membersDe from '@/features/members/messages/de.json';
import membersEn from '@/features/members/messages/en.json';
import offerDe from '@/features/offer/messages/de.json';
import offerEn from '@/features/offer/messages/en.json';
import onboardingDe from '@/features/onboarding/messages/de.json';
import onboardingEn from '@/features/onboarding/messages/en.json';
import paymentsDe from '@/features/payments/messages/de.json';
import paymentsEn from '@/features/payments/messages/en.json';
import shellDe from '@/features/shell/messages/de.json';
import shellEn from '@/features/shell/messages/en.json';
import siteDe from '@/features/site/messages/de.json';
import siteEn from '@/features/site/messages/en.json';
import studiosDe from '@/features/studios/messages/de.json';
import reportsDe from '@/features/reports/messages/de.json';
import reportsEn from '@/features/reports/messages/en.json';
import migrationDe from '@/features/migration/messages/de.json';
import migrationEn from '@/features/migration/messages/en.json';
import writingDe from '@/features/writing/messages/de.json';
import writingEn from '@/features/writing/messages/en.json';
import tasksDe from '@/features/tasks/messages/de.json';
import tasksEn from '@/features/tasks/messages/en.json';
import studiosEn from '@/features/studios/messages/en.json';
import vouchersDe from '@/features/vouchers/messages/de.json';
import vouchersEn from '@/features/vouchers/messages/en.json';

const en = {
  auth: authEn,
  booking: bookingEn,
  clients: clientsEn,
  contracts: contractsEn,
  galleries: galleriesEn,
  invoicing: invoicingEn,
  leads: leadsEn,
  media: mediaEn,
  messages: messagesEn,
  members: membersEn,
  offer: offerEn,
  onboarding: onboardingEn,
  payments: paymentsEn,
  prints: printsEn,
  proposals: proposalsEn,
  questionnaires: questionnairesEn,
  assistant: assistantEn,
  connect: connectEn,
  shell: shellEn,
  site: siteEn,
  studios: studiosEn,
  tasks: tasksEn,
  reports: reportsEn,
  writing: writingEn,
  migration: migrationEn,
  vouchers: vouchersEn,
};

export type Messages = typeof en;

const catalogues: Record<Locale, Messages> = {
  en,
  de: {
    auth: authDe,
    booking: bookingDe,
    clients: clientsDe,
    contracts: contractsDe,
    galleries: galleriesDe,
    invoicing: invoicingDe,
    leads: leadsDe,
    media: mediaDe,
    messages: messagesDe,
    members: membersDe,
    offer: offerDe,
    onboarding: onboardingDe,
    payments: paymentsDe,
    prints: printsDe,
    proposals: proposalsDe,
    questionnaires: questionnairesDe,
    assistant: assistantDe,
    connect: connectDe,
    shell: shellDe,
    site: siteDe,
    studios: studiosDe,
    tasks: tasksDe,
    reports: reportsDe,
    writing: writingDe,
    migration: migrationDe,
    vouchers: vouchersDe,
  },
};

export const messagesFor = (locale: Locale): Messages => catalogues[locale];
