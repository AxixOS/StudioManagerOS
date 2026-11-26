/**
 * What a site says about who runs it, through the commands and against
 * Postgres (plan decision 9): the profile is a publication a person approves,
 * the imprint and the privacy policy are made from it, and a page of the
 * studio's own at the same address wins.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commands } from '../src/commands.ts';
import type { LegalProfile } from '../src/site/domain/index.ts';
import { codeOf } from './helpers.ts';
import { createPage, createSiteHarness, publish, visit, type SiteHarness } from './site-helpers.ts';

let site: SiteHarness;

/** An invented studio. Every detail belongs to nobody. */
const profile: LegalProfile = {
  businessName: 'Lichtwerk Fotostudio e.U.',
  representative: 'Lena Beispiel',
  street: 'Beispielgasse 1',
  postcode: '1070',
  city: 'Wien',
  country: 'Österreich',
  email: 'hallo@lichtwerk.example',
  phone: null,
  vatId: 'ATU00000000',
  registerNumber: null,
  registerCourt: null,
  gisaNumber: null,
  trade: 'Berufsfotograf',
  tradeAuthority: 'Magistratisches Bezirksamt für den 7. Bezirk',
  chamber: 'Wirtschaftskammer Wien',
  editorialLine: 'Information über die Leistungen des Studios.',
};

beforeAll(async () => {
  site = await createSiteHarness('site-legal');
  const home = await createPage(site, { path: '/', title: 'Startseite' });
  await publish(site, home);
  // The English side: a translation of the homepage, so its address is the English home.
  await publish(
    site,
    await createPage(site, { path: '/en', title: 'Home', locale: 'en', translationOf: home }),
  );
});

afterAll(async () => {
  await site.close();
});

async function setLegal(input: { profile: LegalProfile; analyticsId: string | null }) {
  const proposed = await site.kernel.run(commands.site.setLegal, input, site.owner);
  if (proposed.status !== 'proposed')
    throw new Error('Changing the legal profile must be proposed.');
  return proposed.proposal;
}

describe('the legal pages of a site', () => {
  it('do not exist until the studio has given its profile', async () => {
    expect((await visit(site, '/impressum')).page).toBeNull();
    expect((await visit(site, '/')).site.legal).toEqual([]);
  });

  it('come with a profile a person approved, made from it, in each language', async () => {
    const proposal = await setLegal({ profile, analyticsId: null });
    expect(proposal.preview.facts).toEqual(
      expect.arrayContaining([{ key: 'business', value: 'Lichtwerk Fotostudio e.U.' }]),
    );
    // Proposed, not yet approved: nothing changed.
    expect((await visit(site, '/impressum')).page).toBeNull();
    await site.kernel.approve(proposal.id, site.owner);

    const imprint = await visit(site, '/impressum');
    expect(imprint.page?.title).toBe('Impressum');
    expect(JSON.stringify(imprint.page?.blocks)).toContain('UID-Nummer: ATU00000000');
    expect(imprint.site.legal).toEqual([
      { title: 'Impressum', path: '/impressum' },
      { title: 'Datenschutzerklärung', path: '/datenschutz' },
    ]);
    const english = await visit(site, '/en/privacy');
    expect(english.page?.title).toBe('Privacy policy');
    expect(english.site.legal.map((link) => link.path)).toEqual(['/en/imprint', '/en/privacy']);
    // An address under a language the site does not have is no legal page.
    expect((await visit(site, '/imprint')).page).toBeNull();
  });

  it('give way to a page of the studio’s own at the same address', async () => {
    await publish(
      site,
      await createPage(site, { path: '/datenschutz', title: 'Unser Datenschutz' }),
    );
    expect((await visit(site, '/datenschutz')).page?.title).toBe('Unser Datenschutz');
  });

  it('say what analytics the studio uses, and the site carries its ID for the consent notice', async () => {
    await site.kernel.approve(
      (await setLegal({ profile, analyticsId: 'G-TEST1234' })).id,
      site.owner,
    );
    const privacy = await visit(site, '/en/privacy');
    expect(JSON.stringify(privacy.page?.blocks)).toContain('Google Analytics');
    expect(privacy.site.analyticsId).toBe('G-TEST1234');
  });

  it('refuse a register number without its court, and an analytics ID that is none', async () => {
    const ask = (input: unknown) =>
      codeOf(site.kernel.runByName('site.set-legal', input, site.owner));
    expect(
      await ask({ profile: { ...profile, registerNumber: 'FN 000000a' }, analyticsId: null }),
    ).toBe('invalid_input:legal');
    expect(await ask({ profile, analyticsId: 'UA-12345-1' })).toBe('invalid_input');
  });

  it('include the booking terms while something can be booked, and the site says where they are', async () => {
    // Nothing can be booked yet: no terms, nowhere.
    expect((await visit(site, '/agb')).page).toBeNull();
    expect((await visit(site, '/')).site.terms).toBeNull();

    const added = await site.kernel.run(
      commands.bookingType.add,
      {
        name: 'Portrait',
        description: null,
        durationMinutes: 60,
        bufferBeforeMinutes: 0,
        bufferAfterMinutes: 0,
        noticeMinutes: 0,
        horizonDays: 30,
        dailyCap: null,
        stepMinutes: 60,
        location: null,
        price: null,
        cancelUntilHours: 48,
        bookable: true,
      },
      site.owner,
    );
    if (added.status !== 'done') throw new Error('bookingType.add did not run.');
    const home = await visit(site, '/');
    expect(home.site.terms).toBe('/agb');
    expect(home.site.legal.map((link) => link.path)).toEqual([
      '/impressum',
      '/datenschutz',
      '/agb',
    ]);
    const terms = await visit(site, '/en/terms');
    expect(terms.page?.title).toBe('Terms and conditions');
    expect(JSON.stringify(terms.page?.blocks)).toContain('Lichtwerk Fotostudio e.U.');

    // Offered no more on the site: the terms go with it.
    await site.kernel.run(
      commands.bookingType.remove,
      { bookingTypeId: added.output.id, removed: true },
      site.owner,
    );
    expect((await visit(site, '/agb')).page).toBeNull();
    expect((await visit(site, '/')).site.terms).toBeNull();
  });

  it('are changed by an owner only', async () => {
    expect(
      await codeOf(
        site.kernel.run(commands.site.setLegal, { profile, analyticsId: null }, site.staff),
      ),
    ).toBe('forbidden');
  });
});
