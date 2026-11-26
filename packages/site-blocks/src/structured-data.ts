/**
 * What a public page tells search engines about itself, as schema.org data.
 *
 * Every statement is built from stored data: the page's address, its published
 * blocks, the prices the studio entered. Nothing is written for search engines
 * that a visitor cannot also see on the page, and there is no rating markup at
 * all, because a studio's own page cannot vouch for its own reviews.
 */
import { minorToDecimal } from '@studio/core/money';
import {
  imagesOf,
  largestVariant,
  plainText,
  resolveImage,
  type Block,
  type BlockOf,
  type Image,
} from '@studio/core/site';
import type { Page, Site } from './chrome/header.tsx';

type Node = Record<string, unknown>;

/** `/` on a site is the origin with a trailing slash; every other address is the origin plus the path. */
export const pageUrl = (origin: string, path: string): string =>
  path === '/' ? `${origin}/` : `${origin}${path}`;

const blocksOf = <Type extends Block['type']>(page: Page, type: Type): BlockOf<Type>[] =>
  page.blocks.filter((block): block is BlockOf<Type> => block.type === type);

function breadcrumbs(origin: string, page: Page): Node | undefined {
  if (page.trail.length === 0) return undefined;
  const steps = [...page.trail, { title: page.title, path: page.path }];
  return {
    '@type': 'BreadcrumbList',
    itemListElement: steps.map((step, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: step.title,
      item: pageUrl(origin, step.path),
    })),
  };
}

function questions(page: Page): Node | undefined {
  const items = blocksOf(page, 'faq').flatMap((block) => block.items);
  if (items.length === 0) return undefined;
  return {
    '@type': 'FAQPage',
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: plainText(item.answer) },
    })),
  };
}

/** One Service per row of a price list. A row without a stated price carries no offer. */
function services(origin: string, page: Page): Node[] {
  return blocksOf(page, 'price-list')
    .flatMap((block) => block.groups)
    .flatMap((group) => group.items)
    .map((item) => {
      const service: Node = {
        '@type': 'Service',
        name: item.name,
        provider: { '@id': `${origin}/#organization` },
      };
      if (item.description !== undefined) service.description = item.description;
      if (item.pricing.kind === 'fixed') {
        service.offers = {
          '@type': 'Offer',
          price: minorToDecimal(item.pricing.amountMinor, item.pricing.currency),
          priceCurrency: item.pricing.currency,
        };
      } else if (item.pricing.kind === 'from') {
        service.offers = {
          '@type': 'AggregateOffer',
          lowPrice: minorToDecimal(item.pricing.amountMinor, item.pricing.currency),
          priceCurrency: item.pricing.currency,
        };
      }
      return service;
    });
}

/** Where a picture lies, as a whole address. A drawn demo picture is served by the site itself. */
function pictureAddress(
  origin: string,
  mediaUrl: string,
  page: Page,
  image: Image,
): string | undefined {
  if (image.source === 'demo') {
    return resolveImage(image, { pictures: {}, baseUrl: '' })?.src.replace(/^\//, `${origin}/`);
  }
  const picture = page.pictures[image.ref];
  const largest = picture === undefined ? undefined : largestVariant(picture);
  return largest === undefined || mediaUrl === '' ? undefined : `${mediaUrl}/${largest.path}`;
}

/**
 * A blog post as an article: its title, the day it went public, the day it last
 * changed, and the pictures it shows, largest size first. Written by the studio,
 * which is said by reference to the studio described on the homepage.
 */
function article(origin: string, mediaUrl: string, page: Page): Node | undefined {
  if (page.kind !== 'post' || page.published === null) return undefined;
  const url = pageUrl(origin, page.path);
  const images = page.blocks
    .flatMap((block) => imagesOf(block))
    .map((image) => pictureAddress(origin, mediaUrl, page, image))
    .filter((address): address is string => address !== undefined);
  const node: Node = {
    '@type': 'BlogPosting',
    '@id': `${url}#article`,
    headline: page.title,
    url,
    mainEntityOfPage: { '@id': url },
    inLanguage: page.locale,
    datePublished: page.published,
    dateModified: page.updatedAt,
    author: { '@id': `${origin}/#organization` },
    publisher: { '@id': `${origin}/#organization` },
  };
  if (page.seoDescription !== null) node.description = page.seoDescription;
  if (images.length > 0) node.image = [...new Set(images)];
  return node;
}

/**
 * The page as a graph of schema.org nodes. `mediaUrl` is where uploaded
 * photographs are read from; without it, an article names only drawn pictures.
 */
export function structuredData(origin: string, site: Site, page: Page, mediaUrl = ''): Node {
  const url = pageUrl(origin, page.path);
  const isHome = site.homes.some((home) => home.path === page.path);
  const webPage: Node = {
    '@type': 'WebPage',
    '@id': url,
    url,
    name: page.seoTitle ?? page.title,
    inLanguage: page.locale,
    dateModified: page.updatedAt,
    isPartOf: { '@id': `${origin}/#website` },
  };
  if (page.seoDescription !== null) webPage.description = page.seoDescription;

  const graph: (Node | undefined)[] = [
    webPage,
    // The site and the studio are described once, on a homepage, and referred to from everywhere else.
    isHome
      ? {
          '@type': 'WebSite',
          '@id': `${origin}/#website`,
          url: `${origin}/`,
          name: site.name,
          publisher: { '@id': `${origin}/#organization` },
        }
      : undefined,
    isHome
      ? {
          '@type': 'Organization',
          '@id': `${origin}/#organization`,
          name: site.name,
          url: `${origin}/`,
        }
      : undefined,
    breadcrumbs(origin, page),
    article(origin, mediaUrl, page),
    questions(page),
    ...services(origin, page),
  ];
  return {
    '@context': 'https://schema.org',
    '@graph': graph.filter((node) => node !== undefined),
  };
}

/**
 * The data as the text of a `<script type="application/ld+json">`. A `<` is
 * written as an escape, so no title or answer can close the script tag.
 */
export function structuredDataJson(
  origin: string,
  site: Site,
  page: Page,
  mediaUrl: string,
): string {
  return JSON.stringify(structuredData(origin, site, page, mediaUrl)).replace(/</g, '\\u003c');
}
