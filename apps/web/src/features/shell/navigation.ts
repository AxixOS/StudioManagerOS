/**
 * The admin's sidebar. The sections and their order come from the product this
 * one replaces, "ordered by when a photographer needs a thing" (docs/inventory.md §2). An item is listed
 * here only once its feature exists and has a passing smoke test (ADR 0018), so
 * a section with nothing built yet is simply not shown.
 */
import { emailDestination, type Env } from '@studio/config/env';
import { roleCan, type MemberRole, type Permission } from '@studio/core/auth';

export const SECTIONS = [
  'assistant',
  'work',
  'sellAndDeliver',
  'reachOut',
  'grow',
  'business',
  'setup',
] as const;
export type Section = (typeof SECTIONS)[number];

export const ITEMS = [
  'dashboard',
  'proposals',
  'leads',
  'messages',
  'tasks',
  'calendar',
  'clients',
  'invoices',
  'assistant',
  'vouchers',
  'galleries',
  'prints',
  'contracts',
  'questionnaires',
  'reports',
  'accounting',
  'studioProfile',
  'website',
  'services',
  'team',
  'studioData',
  'aiUsage',
  'migration',
  'sandbox',
] as const;
export type Item = (typeof ITEMS)[number];

interface Entry {
  item: Item;
  section: Section;
  /** The path inside the studio, after `/studio/<slug>`. */
  path: string;
  permission: Permission;
  /** Shown only in an environment where this holds. */
  when?: (env: Pick<Env, 'APP_ENV' | 'SIDE_EFFECTS'>) => boolean;
}

const ENTRIES: readonly Entry[] = [
  { item: 'dashboard', section: 'work', path: '', permission: 'studio:read' },
  { item: 'proposals', section: 'work', path: '/proposals', permission: 'studio:read' },
  { item: 'leads', section: 'work', path: '/leads', permission: 'leads:read' },
  { item: 'messages', section: 'work', path: '/messages', permission: 'messages:read' },
  { item: 'tasks', section: 'work', path: '/tasks', permission: 'tasks:read' },
  { item: 'calendar', section: 'work', path: '/calendar', permission: 'booking:read' },
  { item: 'clients', section: 'work', path: '/clients', permission: 'clients:read' },
  { item: 'invoices', section: 'work', path: '/invoices', permission: 'invoicing:read' },
  { item: 'assistant', section: 'assistant', path: '/assistant', permission: 'assistant:use' },
  { item: 'vouchers', section: 'sellAndDeliver', path: '/vouchers', permission: 'vouchers:read' },
  {
    item: 'galleries',
    section: 'sellAndDeliver',
    path: '/galleries',
    permission: 'galleries:read',
  },
  { item: 'prints', section: 'sellAndDeliver', path: '/prints', permission: 'prints:read' },
  {
    item: 'contracts',
    section: 'sellAndDeliver',
    path: '/contracts',
    permission: 'contracts:read',
  },
  {
    item: 'questionnaires',
    section: 'sellAndDeliver',
    path: '/questionnaires',
    permission: 'questionnaires:read',
  },
  // The old sidebar had Reports under Grow and Accounting Export under Business (docs/inventory.md §2).
  { item: 'reports', section: 'grow', path: '/reports', permission: 'reports:read' },
  { item: 'accounting', section: 'business', path: '/accounting', permission: 'reports:export' },
  { item: 'studioProfile', section: 'setup', path: '/setup/profile', permission: 'studio:read' },
  { item: 'website', section: 'setup', path: '/setup/website', permission: 'site:read' },
  { item: 'services', section: 'setup', path: '/setup/services', permission: 'offer:read' },
  { item: 'team', section: 'setup', path: '/setup/team', permission: 'members:read' },
  { item: 'studioData', section: 'setup', path: '/setup/data', permission: 'studio:export' },
  { item: 'aiUsage', section: 'setup', path: '/setup/ai', permission: 'ai:read' },
  { item: 'migration', section: 'setup', path: '/setup/migration', permission: 'migration:run' },
  {
    item: 'sandbox',
    section: 'setup',
    path: '/setup/sandbox',
    permission: 'sandbox:read',
    // Only where email is captured in the sandbox table. Elsewhere there is nothing to show.
    when: (env) => emailDestination(env) === 'sandbox',
  },
];

export interface NavigationSection {
  section: Section;
  items: { item: Item; href: string }[];
}

/** What this person sees in this studio: built features they may use, grouped in the fixed order. */
export function navigationFor(
  slug: string,
  role: MemberRole,
  env: Pick<Env, 'APP_ENV' | 'SIDE_EFFECTS'>,
): NavigationSection[] {
  return SECTIONS.map((section) => ({
    section,
    items: ENTRIES.filter(
      (entry) =>
        entry.section === section &&
        roleCan(role, entry.permission) &&
        (entry.when === undefined || entry.when(env)),
    ).map((entry) => ({ item: entry.item, href: `/studio/${slug}${entry.path}` })),
  })).filter((group) => group.items.length > 0);
}
