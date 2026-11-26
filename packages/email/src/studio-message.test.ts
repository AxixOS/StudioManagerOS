import { describe, expect, it } from 'vitest';
import { renderStudioMessage } from './render.tsx';
import { EMAIL_LOCALES } from './translator.ts';

const UNFILLED = /\{[a-z]+\}/i;

describe('a studio’s own email (ADR 0059)', () => {
  it.each(EMAIL_LOCALES)(
    'in %s says why it came and how to stop it, when it is marketing',
    async (locale) => {
      const email = await renderStudioMessage({
        locale,
        studioName: 'Harbour Light Studio (demo)',
        subject: 'Time for another portrait?',
        paragraphs: ['Hello Eva,', 'It has been a year.\nShall we?'],
        unsubscribeUrl: 'http://harbour-light.localhost:3000/_portal/unsubscribe/abc',
      });
      for (const part of [email.subject, email.html, email.text])
        expect(part).not.toMatch(UNFILLED);
      expect(email.subject).toBe('Time for another portrait?');
      expect(email.text).toContain('It has been a year.');
      expect(email.text).toContain('http://harbour-light.localhost:3000/_portal/unsubscribe/abc');
    },
  );

  it('carries no unsubscribe link when it is about something the client booked', async () => {
    const email = await renderStudioMessage({
      locale: 'en',
      studioName: 'Harbour Light Studio (demo)',
      subject: 'See you soon',
      paragraphs: ['Hello Eva,'],
      unsubscribeUrl: null,
    });
    expect(email.text).not.toContain('Unsubscribe');
  });
});
