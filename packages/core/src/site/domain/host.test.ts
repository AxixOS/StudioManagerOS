import { describe, expect, it } from 'vitest';
import { hostNameOf, routeRequest, siteOrigin } from './host.ts';

const APP = 'http://localhost:3000';
const route = (host: string | null, pathname = '/') =>
  routeRequest({ host, pathname, appUrl: APP });

describe('the host name of a request', () => {
  it.each([
    ['atelier-nord.localhost:3000', 'atelier-nord.localhost'],
    ['Atelier-Nord.LOCALHOST', 'atelier-nord.localhost'],
    ['www.example.com.', 'www.example.com'],
    [' studio.example.com ', 'studio.example.com'],
    ['localhost', 'localhost'],
  ])('reads %j as %s', (header, name) => {
    expect(hostNameOf(header)).toBe(name);
  });

  it.each([
    null,
    undefined,
    '',
    'evil.example/../../studio/atelier-nord',
    'evil.example/x',
    '..',
    'a..b',
    '-bad.example',
    'bad-.example',
    'under_score.example',
    'host name.example',
    'ex%61mple.com',
    '[::1]:3000',
    'example.com:99999999',
    `${'a'.repeat(64)}.example`,
    `${'a.'.repeat(130)}com`,
  ])('refuses %j', (header) => {
    expect(hostNameOf(header)).toBeUndefined();
  });
});

describe('where a request goes', () => {
  it('the app’s own host is the admin, whatever the port or the case', () => {
    expect(route('localhost:3000', '/studio/atelier-nord')).toEqual({ kind: 'app' });
    expect(route('LOCALHOST:3000', '/sign-in')).toEqual({ kind: 'app' });
    expect(route('localhost', '/')).toEqual({ kind: 'app' });
  });

  it('every other host is a studio’s site, served by the internal route', () => {
    expect(route('atelier-nord.localhost:3000', '/')).toEqual({
      kind: 'site',
      host: 'atelier-nord.localhost',
      rewrite: '/site/atelier-nord.localhost',
    });
    expect(route('www.example.com', '/en/prices')).toEqual({
      kind: 'site',
      host: 'www.example.com',
      rewrite: '/site/www.example.com/en/prices',
    });
  });

  it('a studio’s host can never reach the admin: its every path stays under its own name', () => {
    for (const pathname of ['/studio/atelier-nord', '/sign-in', '/api/auth/session', '/healthz']) {
      const decided = route('harbour-light.localhost', pathname);
      expect(decided).toMatchObject({
        kind: 'site',
        rewrite: `/site/harbour-light.localhost${pathname}`,
      });
    }
    // Not even by naming the internal route, or another studio in it.
    expect(route('harbour-light.localhost', '/site/atelier-nord.localhost')).toMatchObject({
      rewrite: '/site/harbour-light.localhost/site/atelier-nord.localhost',
    });
  });

  it('the internal route cannot be asked for directly on the app’s host', () => {
    expect(route('localhost:3000', '/site')).toEqual({ kind: 'not-found' });
    expect(route('localhost:3000', '/site/atelier-nord.localhost')).toEqual({ kind: 'not-found' });
    expect(route('localhost:3000', '/site/atelier-nord.localhost/preise')).toEqual({
      kind: 'not-found',
    });
    // A page of the admin that merely starts with the same letters is not the internal route.
    expect(route('localhost:3000', '/sitemap.xml')).toEqual({ kind: 'app' });
  });

  it('a header that is not a host name goes nowhere', () => {
    expect(route(null)).toEqual({ kind: 'not-found' });
    expect(route('evil.example/../../studio/atelier-nord')).toEqual({ kind: 'not-found' });
    expect(route('[::1]:3000')).toEqual({ kind: 'not-found' });
  });
});

describe('the origin of a studio’s site', () => {
  it('is the studio’s host with the app’s scheme and port', () => {
    expect(siteOrigin('http://localhost:3000', 'atelier-nord.localhost')).toBe(
      'http://atelier-nord.localhost:3000',
    );
    expect(siteOrigin('https://app.example.com', 'www.atelier-nord.example')).toBe(
      'https://www.atelier-nord.example',
    );
    expect(siteOrigin('https://app.example.com/', 'studio.example.com')).toBe(
      'https://studio.example.com',
    );
  });
});
