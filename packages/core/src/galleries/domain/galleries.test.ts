import { describe, expect, it } from 'vitest';
import {
  hashPortalToken,
  hashSessionToken,
  linkState,
  newSessionToken,
  PORTAL_TOKEN,
  portalTokenFor,
  sessionCookieName,
} from '../../portal/domain/portal.ts';
import {
  closesAfter,
  downloadName,
  lastOpenDay,
  gallerySizeKey,
  gallerySizesFor,
  openness,
  selectionProblem,
  settingsSchema,
  zipContents,
  zipEntryNames,
  zipName,
} from './galleries.ts';

const NOW = new Date('2026-11-23T12:00:00Z');
const LINK = '01890000-0000-7000-8000-00000000000a';

describe('a portal link (ADR 0053)', () => {
  it('is made from its id with the secret, the same every time, and only its hash is kept', () => {
    const token = portalTokenFor('secret', LINK);
    expect(token).toMatch(PORTAL_TOKEN);
    expect(portalTokenFor('secret', LINK)).toBe(token);
    expect(portalTokenFor('other secret', LINK)).not.toBe(token);
    expect(hashPortalToken(token)).not.toBe(token);
    expect(hashPortalToken(token)).toMatch(PORTAL_TOKEN);
  });

  it('opens once, and not after its time', () => {
    const later = new Date(NOW.getTime() + 60_000);
    expect(linkState({ usedAt: null, expiresAt: later }, NOW)).toBe('open');
    expect(linkState({ usedAt: NOW, expiresAt: later }, NOW)).toBe('used');
    expect(linkState({ usedAt: null, expiresAt: NOW }, NOW)).toBe('expired');
  });

  it('starts a session whose token is random, kept as a hash of another kind', () => {
    const token = newSessionToken();
    expect(token).toMatch(PORTAL_TOKEN);
    expect(newSessionToken()).not.toBe(token);
    // A link's hash and a session's hash of the same text never match: neither opens the other.
    expect(hashSessionToken(token)).not.toBe(hashPortalToken(token));
    expect(sessionCookieName(true)).toBe('__Host-portal');
    expect(sessionCookieName(false)).toBe('portal');
  });
});

describe('a gallery (ADR 0054)', () => {
  const settings = {
    title: 'Wedding, Anna and Ben',
    watermark: false,
    downloads: 'original',
    selecting: true,
    selectionMax: null,
    openUntil: null,
  } as const;

  it('takes its settings, and a watermarked gallery has no downloads', () => {
    expect(settingsSchema.parse(settings).title).toBe('Wedding, Anna and Ben');
    const proofs = settingsSchema.safeParse({ ...settings, watermark: true });
    expect(proofs.success).toBe(false);
    expect(proofs.error?.issues[0]?.message).toBe('proofs_have_no_downloads');
    expect(
      settingsSchema.safeParse({ ...settings, watermark: true, downloads: 'none' }).success,
    ).toBe(true);
  });

  it('is a draft until sent, open until its moment, and closed from then on', () => {
    const sent = { sentAt: NOW, deletedAt: null };
    expect(openness({ sentAt: null, openUntil: null, deletedAt: null }, NOW)).toBe('draft');
    expect(openness({ ...sent, openUntil: new Date(NOW.getTime() + 1) }, NOW)).toBe('open');
    expect(openness({ ...sent, openUntil: NOW }, NOW)).toBe('closed');
    expect(openness({ ...sent, openUntil: null, deletedAt: NOW }, NOW)).toBe('closed');
  });

  it('closes at the end of its last day on the studio’s clock, and says which day that was', () => {
    const closes = closesAfter('2027-02-20', 'Europe/Vienna');
    expect(closes?.toISOString()).toBe('2027-02-20T23:00:00.000Z');
    expect(lastOpenDay(closes ?? NOW, 'Europe/Vienna')).toBe('2027-02-20');
    expect(closesAfter('2027-07-01', 'Europe/London')?.toISOString()).toBe(
      '2027-07-01T23:00:00.000Z',
    );
    expect(closesAfter('no day', 'Europe/Vienna')).toBeUndefined();
  });

  it('takes a selection of at least one, and at most what the studio allows', () => {
    expect(selectionProblem(0, null)).toBe('none_picked');
    expect(selectionProblem(12, null)).toBeNull();
    expect(selectionProblem(12, 10)).toBe('too_many');
    expect(selectionProblem(10, 10)).toBeNull();
  });

  it('keeps its sizes in the private bucket under the public name, never an id or a file name', () => {
    const name = 'f'.repeat(32);
    expect(gallerySizeKey(name, 1, { kind: 'show', width: 1600 })).toBe(
      `galleries/${name}/1/1600.webp`,
    );
    expect(gallerySizeKey(name, 1, { kind: 'proof', width: 480 })).toBe(
      `galleries/${name}/1/proof-480.webp`,
    );
    expect(gallerySizeKey(name, 1, { kind: 'web' })).toBe(`galleries/${name}/1/web.jpg`);
  });

  it('makes no size larger than the photograph', () => {
    expect(gallerySizesFor(6000)).toEqual([
      { kind: 'show', width: 480 },
      { kind: 'show', width: 1600 },
      { kind: 'show', width: 2400 },
      { kind: 'proof', width: 480 },
      { kind: 'proof', width: 1600 },
      { kind: 'web' },
    ]);
    expect(gallerySizesFor(1000)).toEqual([
      { kind: 'show', width: 480 },
      { kind: 'show', width: 1000 },
      { kind: 'proof', width: 480 },
      { kind: 'proof', width: 1000 },
      { kind: 'web' },
    ]);
  });

  it('names a download after the studio’s file, and a ZIP’s entries apart', () => {
    expect(downloadName('IMG_0042.CR3.jpg', 'original')).toBe('IMG_0042.CR3.jpg');
    expect(downloadName('IMG_0042.png', 'web')).toBe('IMG_0042.jpg');
    expect(downloadName('a/b:c.jpg', 'original')).toBe('a_b_c.jpg');
    expect(zipEntryNames(['a.jpg', 'A.jpg', 'a.jpg', 'b.jpg'])).toEqual([
      'a.jpg',
      'A (2).jpg',
      'a (3).jpg',
      'b.jpg',
    ]);
    expect(zipName('Wedding: Anna/Ben')).toBe('Wedding_ Anna_Ben.zip');
  });

  it('knows a ZIP by what it holds', () => {
    const one = zipContents(['a', 'b'], 'original', 1);
    expect(zipContents(['a', 'b'], 'original', 1)).toBe(one);
    expect(zipContents(['b', 'a'], 'original', 1)).not.toBe(one);
    expect(zipContents(['a', 'b'], 'web', 1)).not.toBe(one);
    expect(zipContents(['a', 'b'], 'original', 2)).not.toBe(one);
  });
});
