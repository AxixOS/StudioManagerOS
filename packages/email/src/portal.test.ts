import { describe, expect, it } from 'vitest';
import { renderPortalLinkEmail, renderSelectionEmail } from './render.tsx';
import { EMAIL_LOCALES } from './translator.ts';

const UNFILLED = /\{[a-z]+\}/i;
const URL = 'http://harbour-light.localhost:3000/_portal/in/abc';
const link = {
  studioName: 'Harbour Light Studio (demo)',
  url: URL,
  title: 'Anna and Ben, wedding',
  lastDay: new Date('2027-02-20T00:00:00Z'),
  expiresIn: { days: 7 },
} as const;

describe('a portal link’s emails (ADR 0053)', () => {
  it.each(EMAIL_LOCALES)('in %s have every placeholder filled', async (locale) => {
    for (const kind of [
      'asked',
      'gallery',
      'reminder',
      'contract',
      'questionnaire',
      'questionnaire-reminder',
    ] as const) {
      const email = await renderPortalLinkEmail({
        ...link,
        kind,
        locale,
        ...(kind === 'asked' ? { title: null, lastDay: null, expiresIn: { minutes: 15 } } : {}),
      });
      for (const part of [email.subject, email.html, email.text])
        expect(part).not.toMatch(UNFILLED);
      expect(email.text).toContain(URL);
    }
  });

  it('names the gallery and its last day, and says the link works once', async () => {
    const sent = await renderPortalLinkEmail({ ...link, kind: 'gallery', locale: 'en' });
    expect(sent.subject).toBe(
      'Your photographs from Harbour Light Studio (demo): Anna and Ben, wedding',
    );
    expect(sent.text).toContain('You can see them until February 20, 2027.');
    expect(sent.text).toContain('The link works once, for 7 days.');
    const reminder = await renderPortalLinkEmail({ ...link, kind: 'reminder', locale: 'de' });
    expect(reminder.subject).toBe('Anna and Ben, wedding schließt am 20. Februar 2027');
    const asked = await renderPortalLinkEmail({
      ...link,
      kind: 'asked',
      locale: 'en',
      title: null,
      lastDay: null,
      expiresIn: { minutes: 15 },
    });
    expect(asked.text).toContain('The link works once, for 15 minutes.');
    expect(asked.text).toContain('you can ignore this email');
  });

  it('names a contract or a questionnaire and the last day it is open (ADR 0058)', async () => {
    const paper = { ...link, title: 'Photography contract' };
    const contract = await renderPortalLinkEmail({ ...paper, kind: 'contract', locale: 'en' });
    expect(contract.subject).toBe(
      'Harbour Light Studio (demo) sends you a contract to sign: Photography contract',
    );
    expect(contract.text).toContain('You can sign it until February 20, 2027.');
    const reminder = await renderPortalLinkEmail({
      ...paper,
      title: 'Before your session',
      kind: 'questionnaire-reminder',
      locale: 'de',
    });
    expect(reminder.subject).toBe('Before your session: offen bis 20. Februar 2027');
  });
});

describe('a selection’s email to the owners (ADR 0054)', () => {
  it.each(EMAIL_LOCALES)(
    'in %s counts the photographs and names who chose them',
    async (locale) => {
      const email = await renderSelectionEmail({
        locale,
        url: 'http://localhost:3000/studio/harbour-light/galleries/x',
        studioName: 'Harbour Light Studio (demo)',
        galleryTitle: 'Anna and Ben, wedding',
        viewerEmail: 'anna@example.org',
        count: 12,
      });
      for (const part of [email.subject, email.html, email.text])
        expect(part).not.toMatch(UNFILLED);
      expect(email.subject).toContain('12');
      expect(email.text).toContain('anna@example.org');
    },
  );
});
