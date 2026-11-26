/**
 * Who may do what (ADR 0006). One table, read by the command layer and by
 * nothing else: a screen never decides on its own whether an action is allowed.
 */
import { MEMBER_ROLES, type MemberRole } from '@studio/db';

export { MEMBER_ROLES, type MemberRole };

export const PERMISSIONS = [
  // Open to any signed-in person, before they belong to a studio.
  'studios:create',
  'invitations:accept',
  // Inside a studio.
  'studio:read',
  'studio:update',
  'members:read',
  'members:invite',
  'members:manage',
  'sandbox:read',
  'site:read',
  'site:edit',
  'site:publish',
  'media:read',
  'media:edit',
  // Bringing a photograph into the library: a person in the admin, or the job that copies them from the old site.
  'media:upload',
  'offer:read',
  'offer:edit',
  'onboarding:run',
  'leads:read',
  'leads:edit',
  'clients:read',
  'clients:edit',
  // Bringing a whole list of clients in from a file, and taking it back: one person's call.
  'clients:import',
  'booking:read',
  'booking:edit',
  // Connecting the studio's Google calendar: a credential, the owner's call.
  'calendar:connect',
  'invoicing:read',
  // Drafts, credit-note drafts and payments received.
  'invoicing:edit',
  // Issuing a document: it gets its number and can never change. The owner's call.
  'invoicing:issue',
  // How the studio invoices, and switching payment reminders on: the owner's call.
  'invoicing:settings',
  // Emailing an invoice to its client with a link to pay it: the owner's call.
  'invoicing:send',
  // Connecting the studio's Stripe account, and switching receipts on: the owner's call.
  'payments:connect',
  // Giving money back to a client through Stripe: the owner's call.
  'payments:refund',
  // Voucher products and coupons (ADR 0052).
  'vouchers:read',
  'vouchers:edit',
  // Spending a voucher a client brings against an invoice.
  'vouchers:redeem',
  // Galleries (ADR 0054): reading them, preparing them, and sending one to its client, the owner's call.
  'galleries:read',
  'galleries:edit',
  'galleries:send',
  // The print shop (ADR 0055): reading it; its prints, prices and terms; connecting the lab account,
  // a credential; and placing again an order the lab refused, which spends the studio's money.
  'prints:read',
  'prints:edit',
  'prints:connect',
  'prints:retry',
  // Contracts and questionnaires (ADR 0058): writing them is anybody's, sending them and
  // countersigning for the studio are the owner's.
  'contracts:read',
  'contracts:edit',
  'contracts:send',
  'contracts:countersign',
  'questionnaires:read',
  'questionnaires:edit',
  'questionnaires:send',
  // Studio email (ADR 0059): templates and sequences are anybody's, switching a sequence on
  // and the sending domain are the owner's. Tasks are anybody's, automations the owner's.
  'messages:read',
  'messages:edit',
  'messages:send',
  'messages:domain',
  'tasks:read',
  'tasks:edit',
  'automations:edit',
  // Reports and exports (ADR 0060): reading the figures is anybody's; the accounting export,
  // the studio's data, a client's data and erasing a client are the owner's.
  'reports:read',
  'reports:export',
  'studio:export',
  'clients:export',
  'clients:erase',
  // The assistant (ADR 0056): asking it, with the asker's own rights; and reading everyone's
  // conversations with it, which is the owner's.
  'assistant:use',
  'assistant:history',
  // The calls to the studio's MCP servers (ADR 0057): reading them is the owner's.
  'mcp:read',
  // The MCP servers' routes, keeping each call and counting it for the limits.
  'mcp:record',
  // The jobs app, delivering what a person approved.
  'invitations:deliver',
  // The jobs app, recording what the image pipeline made of an upload.
  'assets:process',
  // The jobs app, taking the steps of an onboarding run.
  'onboarding:work',
  // The jobs app, recording what a call to a model cost.
  'ai:meter',
  // The jobs app, carrying out a publication a person approved for a later moment.
  'site:publish-scheduled',
  // The jobs app, telling a studio that an enquiry arrived.
  'leads:notify',
  // The jobs app, writing to a client and a studio about a booking.
  'booking:notify',
  // The jobs app, reading the busy times of a studio's Google calendar.
  'calendar:sync',
  // The jobs app, printing an issued document to its PDF and keeping it.
  'invoicing:archive',
  // The jobs app, sending the payment reminders a studio switched on.
  'invoicing:remind',
  // The jobs app, emailing an invoice a person approved sending, with its link.
  'invoicing:share',
  // The jobs app, speaking to Stripe for a studio: its account, checkouts and refunds.
  'payments:sync',
  // The jobs app, keeping and processing what Stripe's webhook said.
  'payments:record',
  // The jobs app, sending the receipts a studio switched on.
  'payments:notify',
  // The jobs app, issuing a paid voucher and sending it.
  'vouchers:issue',
  // The jobs app, emailing a portal link and keeping its hash (ADR 0053).
  'portal:deliver',
  // The jobs app, delivering a gallery: its emails, its reminder, its ZIPs (ADR 0054).
  'galleries:deliver',
  // The jobs app, speaking to the print lab for a studio: its account, catalogue and prices.
  'prints:sync',
  // The jobs app, placing a paid print order and keeping what the lab says of it.
  'prints:place',
  // The jobs app, answering a question asked of the assistant and keeping what was said.
  'assistant:reply',
  // The jobs app, delivering contracts and questionnaires: the executed PDF, closing what nobody
  // signed in time, and the one reminder (ADR 0058).
  'contracts:deliver',
  // The jobs app, delivering studio email: enrollments, sends, replies and domains (ADR 0059).
  'messages:deliver',
  // The jobs app, running automations: it claims a run and adds the task (ADR 0059).
  'tasks:automate',
  // The jobs app, writing out a studio's data its owner asked for (ADR 0060).
  'exports:build',
  // What the studio's AI use cost, by purpose and payer (ADR 0061).
  'ai:read',
  // The jobs app, writing an AI draft for a page (ADR 0061).
  'writing:write',
  // Moving a studio from the old system (ADR 0062): the owner reads it and asks for the import.
  'migration:run',
  // The jobs app, counting and importing what the old system holds under the owner's approval.
  'migration:import',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const ROLE_PERMISSIONS: Record<MemberRole, readonly Permission[]> = {
  owner: [
    'studio:read',
    'studio:update',
    'members:read',
    'members:invite',
    'members:manage',
    'sandbox:read',
    'site:read',
    'site:edit',
    'site:publish',
    'media:read',
    'media:edit',
    'media:upload',
    'offer:read',
    'offer:edit',
    'onboarding:run',
    'leads:read',
    'leads:edit',
    'clients:read',
    'clients:edit',
    'clients:import',
    'booking:read',
    'booking:edit',
    'calendar:connect',
    'invoicing:read',
    'invoicing:edit',
    'invoicing:issue',
    'invoicing:settings',
    'invoicing:send',
    'payments:connect',
    'payments:refund',
    'vouchers:read',
    'vouchers:edit',
    'vouchers:redeem',
    'galleries:read',
    'galleries:edit',
    'galleries:send',
    'prints:read',
    'prints:edit',
    'prints:connect',
    'prints:retry',
    'contracts:read',
    'contracts:edit',
    'contracts:send',
    'contracts:countersign',
    'questionnaires:read',
    'questionnaires:edit',
    'questionnaires:send',
    'messages:read',
    'messages:edit',
    'messages:send',
    'messages:domain',
    'tasks:read',
    'tasks:edit',
    'automations:edit',
    'reports:read',
    'ai:read',
    'reports:export',
    'studio:export',
    'migration:run',
    'clients:export',
    'clients:erase',
    'assistant:use',
    'assistant:history',
    'mcp:read',
  ],
  // A team member prepares pages and photographs; putting them in front of the public is the owner's call.
  staff: [
    'studio:read',
    'members:read',
    'site:read',
    'site:edit',
    'media:read',
    'media:edit',
    'media:upload',
    'offer:read',
    'offer:edit',
    'onboarding:run',
    'leads:read',
    'leads:edit',
    'clients:read',
    'clients:edit',
    'booking:read',
    'booking:edit',
    'invoicing:read',
    'invoicing:edit',
    'vouchers:read',
    'vouchers:edit',
    'vouchers:redeem',
    'galleries:read',
    'galleries:edit',
    'prints:read',
    'contracts:read',
    'contracts:edit',
    'questionnaires:read',
    'questionnaires:edit',
    'messages:read',
    'messages:edit',
    'tasks:read',
    'tasks:edit',
    'reports:read',
    'ai:read',
    'assistant:use',
  ],
  assistant: [
    'studio:read',
    'site:read',
    'media:read',
    'offer:read',
    'leads:read',
    'clients:read',
    'booking:read',
    'invoicing:read',
    'galleries:read',
    'tasks:read',
    'assistant:use',
  ],
};

/** What a signed-in person may do in a studio they are not (yet) a member of. */
const SIGNED_IN_PERMISSIONS: readonly Permission[] = ['studios:create', 'invitations:accept'];

/** What each background source may do. A source that is not listed may do nothing. */
const SYSTEM_PERMISSIONS: Record<string, readonly Permission[]> = {
  jobs: [
    'invitations:deliver',
    'assets:process',
    'media:upload',
    'onboarding:work',
    'ai:meter',
    'site:publish-scheduled',
    'leads:notify',
    'booking:notify',
    'calendar:sync',
    'invoicing:archive',
    'invoicing:remind',
    'invoicing:share',
    'payments:sync',
    'payments:record',
    'payments:notify',
    'vouchers:issue',
    'portal:deliver',
    'galleries:deliver',
    'prints:sync',
    'prints:place',
    'assistant:reply',
    'contracts:deliver',
    'messages:deliver',
    'tasks:automate',
    'exports:build',
    'writing:write',
    'migration:import',
    'tasks:edit',
  ],
  // The MCP servers' routes in the web app: they keep each call, and nothing else.
  mcp: ['mcp:record'],
};

export function roleCan(role: MemberRole | null, permission: Permission): boolean {
  if (SIGNED_IN_PERMISSIONS.includes(permission)) return true;
  return role !== null && ROLE_PERMISSIONS[role].includes(permission);
}

export function systemCan(source: string, permission: Permission): boolean {
  return SYSTEM_PERMISSIONS[source]?.includes(permission) ?? false;
}

/** Every role or source that holds a permission. For the catalogue test. */
export function holdersOf(permission: Permission): string[] {
  const holders: string[] = [];
  if (SIGNED_IN_PERMISSIONS.includes(permission)) holders.push('signed-in');
  for (const role of MEMBER_ROLES) {
    if (ROLE_PERMISSIONS[role].includes(permission)) holders.push(role);
  }
  for (const [source, permissions] of Object.entries(SYSTEM_PERMISSIONS)) {
    if (permissions.includes(permission)) holders.push(`system:${source}`);
  }
  return holders;
}
