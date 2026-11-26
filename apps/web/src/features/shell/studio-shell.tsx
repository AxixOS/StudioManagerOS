import { getEnv } from '@studio/config/env';
import { product } from '@studio/config/product';
import { LOCALES } from '@studio/core/settings';
import type { Membership } from '@studio/db';
import { Button } from '@studio/ui/button';
import {
  FlaskConical,
  Globe,
  LayoutDashboard,
  ListChecks,
  MessagesSquare,
  Palette,
  Tag,
  Users,
  CalendarDays,
  ReceiptText,
  Gift,
  Images,
  Printer,
  FileSignature,
  ClipboardList,
  Contact,
  Inbox,
  Mail,
  ListTodo,
  ChartColumn,
  DatabaseBackup,
  FileSpreadsheet,
  Sparkles,
  Truck,
  type LucideIcon,
} from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { setLocaleAction, signOutAction } from '@/features/auth/actions.ts';
import type { SignedInPerson } from '@/server/session.ts';
import { NavLink } from './nav-link.tsx';
import { navigationFor, type Item } from './navigation.ts';

// The reference admin's icons for the items it has (docs/inventory.md §2); new items follow the same set.
const ICONS: Record<Item, LucideIcon> = {
  dashboard: LayoutDashboard,
  proposals: ListChecks,
  messages: Mail,
  tasks: ListTodo,
  assistant: MessagesSquare,
  leads: Inbox,
  calendar: CalendarDays,
  invoices: ReceiptText,
  vouchers: Gift,
  galleries: Images,
  contracts: FileSignature,
  questionnaires: ClipboardList,
  reports: ChartColumn,
  accounting: FileSpreadsheet,
  studioData: DatabaseBackup,
  aiUsage: Sparkles,
  migration: Truck,
  prints: Printer,
  clients: Contact,
  studioProfile: Palette,
  website: Globe,
  services: Tag,
  team: Users,
  sandbox: FlaskConical,
};

/** The frame of the admin: the sidebar, and a bar with the studio, the language and the account. */
export async function StudioShell({
  membership,
  memberships,
  person,
  children,
}: {
  membership: Membership;
  memberships: Membership[];
  person: SignedInPerson;
  children: ReactNode;
}) {
  const t = await getTranslations();
  const locale = await getLocale();
  const navigation = navigationFor(membership.slug, membership.role, getEnv());

  return (
    <div className="grid min-h-dvh md:grid-cols-[15rem_1fr]">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2"
      >
        {t('shell.skipToContent')}
      </a>

      <aside className="border-b bg-sidebar p-4 md:border-r md:border-b-0">
        <p className="px-3 pb-4 text-sm font-semibold tracking-tight">{product.name}</p>
        <nav aria-label={t('shell.navigation')} className="grid gap-5">
          {navigation.map((group) => (
            <div key={group.section} className="grid gap-1">
              <p className="px-3 text-xs font-medium tracking-wider text-muted-foreground uppercase">
                {t(`shell.sections.${group.section}`)}
              </p>
              {group.items.map(({ item, href }) => {
                const Icon = ICONS[item];
                return (
                  <NavLink key={item} href={href}>
                    <Icon aria-hidden />
                    {t(`shell.items.${item}`)}
                  </NavLink>
                );
              })}
            </div>
          ))}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-5 py-3">
          <div className="min-w-0">
            <p className="truncate font-semibold">{membership.name}</p>
            <p className="text-xs text-muted-foreground">{t(`shell.roles.${membership.role}`)}</p>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {memberships.length > 1 && (
              <Button variant="ghost" size="sm" asChild>
                <Link href="/start">{t('shell.allStudios')}</Link>
              </Button>
            )}
            <form action={setLocaleAction} aria-label={t('shell.languages.label')} className="flex">
              {LOCALES.map((option) => (
                <Button
                  key={option}
                  variant="ghost"
                  size="sm"
                  name="locale"
                  value={option}
                  lang={option}
                  aria-pressed={option === locale}
                  className="aria-pressed:bg-accent"
                >
                  {t(`shell.languages.${option}`)}
                </Button>
              ))}
            </form>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/account" title={person.email}>
                {t('shell.account')}
              </Link>
            </Button>
            <form action={signOutAction}>
              <Button variant="outline" size="sm">
                {t('shell.actions.signOut')}
              </Button>
            </form>
          </div>
        </header>
        <main
          id="content"
          className="mx-auto w-full max-w-4xl min-w-0 flex-1 px-5 py-8 has-[[data-wide]]:max-w-[112rem]"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
