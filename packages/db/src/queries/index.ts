/**
 * Every query the application runs lives in this folder (ADR 0004: one query
 * style). Each function takes the transaction it runs in, so the caller decides
 * the scope and row-level security enforces it.
 */
export * as ai from './ai.ts';
export * as audit from './audit.ts';
export * as booking from './booking.ts';
export * as clients from './clients.ts';
export * as exports from './exports.ts';
export * as contracts from './contracts.ts';
export * as galleries from './galleries.ts';
export * as identity from './identity.ts';
export * as invoicing from './invoicing.ts';
export * as leads from './leads.ts';
export * as media from './media.ts';
export * as members from './members.ts';
export * as messages from './messages.ts';
export * as offer from './offer.ts';
export * as onboarding from './onboarding.ts';
export * as outbox from './outbox.ts';
export * as pageDrafts from './page-drafts.ts';
export * as pageSchedules from './page-schedules.ts';
export * as payments from './payments.ts';
export * as portal from './portal.ts';
export * as assistant from './assistant.ts';
export * as mcp from './mcp.ts';
export * as oauth from './oauth.ts';
export * as prints from './prints.ts';
export * as proposals from './proposals.ts';
export * as questionnaires from './questionnaires.ts';
export * as redirects from './redirects.ts';
export * as reports from './reports.ts';
export * as sandbox from './sandbox.ts';
export * as shares from './shares.ts';
export * as site from './site.ts';
export * as studios from './studios.ts';
export * as tasks from './tasks.ts';
export * as writing from './writing.ts';
export * as vouchers from './vouchers.ts';
export * as migration from './migration.ts';
