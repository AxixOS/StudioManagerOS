import { getTranslations } from 'next-intl/server';
import Link from 'next/link';

const TABS = [
  { key: 'pages', path: '' },
  { key: 'photographs', path: '/photographs' },
  { key: 'redirects', path: '/redirects' },
  { key: 'legal', path: '/legal' },
  { key: 'footer', path: '/footer' },
  { key: 'import', path: '/import' },
] as const;

/**
 * The screens behind "Website Studio" in the sidebar: the pages with the site's
 * look, the photographs those pages show, the addresses that lead somewhere
 * else, and the way a studio brings over the website it already has. One
 * sidebar entry, as in the product this one replaces; all four are parts of the
 * website.
 *
 * The tabs go onto a second line where one is too short for them: on a phone,
 * and sooner in German or with a wider font. A row that could not wrap made the
 * whole page wider than the screen.
 */
export async function WebsiteTabs({
  slug,
  current,
}: {
  slug: string;
  current: (typeof TABS)[number]['key'];
}) {
  const t = await getTranslations();
  return (
    <nav aria-label={t('site.tabs.label')} className="border-b">
      <ul className="flex flex-wrap gap-x-1">
        {TABS.map((tab) => (
          <li key={tab.key}>
            <Link
              href={`/studio/${slug}/setup/website${tab.path}`}
              aria-current={tab.key === current ? 'page' : undefined}
              className="-mb-px inline-flex h-10 items-center border-b-2 border-transparent px-4 text-sm font-medium text-muted-foreground hover:text-foreground aria-[current=page]:border-foreground aria-[current=page]:text-foreground"
            >
              {t(`site.tabs.${tab.key}`)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
