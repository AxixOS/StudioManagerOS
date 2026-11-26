import { describe, expect, it } from 'vitest';
import { isAllowedHref } from './link.ts';
import { pagePathFrom, pagePathSchema, pathsAbove } from './path.ts';

const codeOf = (path: string): string | undefined => {
  const parsed = pagePathSchema.safeParse(path);
  return parsed.success ? undefined : parsed.error.issues[0]?.message;
};

describe('a page’s address', () => {
  it.each([
    '/',
    '/preise',
    '/en',
    '/en/prices',
    '/fotoshootings/business',
    '/a-b-c/d2',
    '/blog/kosten--ai-v1',
  ])('accepts %s', (path) => {
    expect(codeOf(path)).toBeUndefined();
  });

  it.each([
    ['', 'path_invalid'],
    ['preise', 'path_invalid'],
    ['/Preise', 'path_invalid'],
    ['/preise/', 'path_invalid'],
    ['//preise', 'path_invalid'],
    ['/a-', 'path_invalid'],
    ['/a_b', 'path_invalid'],
    ['/-a', 'path_invalid'],
    ['/über-uns', 'path_invalid'],
    ['/a b', 'path_invalid'],
    ['/robots.txt', 'path_invalid'],
    ['/a/b/c/d/e/f', 'path_too_deep'],
    ['/api', 'path_reserved'],
    ['/api/anything', 'path_reserved'],
    ['/portal', 'path_reserved'],
    ['/demo-media/x', 'path_reserved'],
    [`/${'a'.repeat(200)}`, 'path_too_long'],
  ])('refuses %j as %s', (path, code) => {
    expect(codeOf(path)).toBe(code);
  });

  it('a reserved word is free further down the address', () => {
    expect(codeOf('/services/api')).toBeUndefined();
  });

  it('is rebuilt from the parts of a request', () => {
    expect(pagePathFrom(undefined)).toBe('/');
    expect(pagePathFrom([])).toBe('/');
    expect(pagePathFrom(['en', 'prices'])).toBe('/en/prices');
  });

  it('a request no page can match is known before any query runs', () => {
    expect(pagePathFrom(['EN'])).toBeUndefined();
    expect(pagePathFrom(['favicon.ico'])).toBeUndefined();
    expect(pagePathFrom(['a', ''])).toBeUndefined();
    expect(pagePathFrom(['wp-login.php'])).toBeUndefined();
  });

  it('knows the addresses above it, nearest last', () => {
    expect(pathsAbove('/')).toEqual([]);
    expect(pathsAbove('/preise')).toEqual([]);
    expect(pathsAbove('/a/b/c')).toEqual(['/a', '/a/b']);
  });
});

describe('where a link may lead', () => {
  it.each([
    '/preise',
    '/preise#faq',
    '/en/prices?from=menu',
    '#faq',
    'https://example.com/a?b=c',
    'mailto:hello@atelier-nord.example',
    'tel:+43123456789',
  ])('allows %s', (href) => {
    expect(isAllowedHref(href)).toBe(true);
  });

  it.each([
    'javascript:alert(1)',
    'JAVASCRIPT:alert(1)',
    'http://example.com',
    '//evil.example',
    '/\\evil.example',
    'data:text/html,<script>1</script>',
    'ftp://example.com',
    'vbscript:x',
    '#Bad Anchor',
    'preise',
    '',
  ])('refuses %j', (href) => {
    expect(isAllowedHref(href)).toBe(false);
  });
});
