import { product } from '@studio/config/product';
import { describe, expect, it } from 'vitest';
import {
  renderBookingEmail,
  renderReminderEmail,
  renderInvitationEmail,
  renderLeadEmail,
  renderMagicLinkEmail,
} from './render.tsx';
import { EMAIL_LOCALES } from './translator.ts';

const signInUrl =
  'http://localhost:3000/api/auth/magic-link/verify?token=TESTTOKEN&callbackURL=%2Fstart';
const joinUrl =
  'http://localhost:3000/join/0193a000-0000-7000-8000-00000000000a/0193a000-0000-7000-8000-0000000000f1';

const invitation = {
  url: joinUrl,
  studioName: 'Atelier Nord (demo)',
  inviterName: 'Nora Nord (demo)',
  role: 'staff',
  email: 'kim@atelier-nord.example',
  expiresAt: new Date('2026-11-20T23:30:00Z'),
  timeZone: 'Europe/Berlin',
} as const;

const UNFILLED = /\{\w+\}/;

describe('the sign-in email', () => {
  it.each(EMAIL_LOCALES)(
    'in %s carries the link in both bodies and no unfilled placeholder',
    async (locale) => {
      const email = await renderMagicLinkEmail({ locale, url: signInUrl, expiresInMinutes: 15 });
      expect(email.subject).toContain(product.name);
      expect(email.html).toContain('token=TESTTOKEN');
      expect(email.text).toContain(signInUrl);
      expect(email.text).toContain('15');
      for (const part of [email.subject, email.html, email.text]) {
        expect(part).not.toMatch(UNFILLED);
      }
      expect(email.html).toContain(`lang="${locale}"`);
    },
  );

  it('is German for a German reader', async () => {
    const email = await renderMagicLinkEmail({
      locale: 'de',
      url: signInUrl,
      expiresInMinutes: 15,
    });
    expect(email.subject).toBe(`Bei ${product.name} anmelden`);
    expect(email.text).toContain('Minuten');
  });
});

describe('the invitation email', () => {
  it.each(EMAIL_LOCALES)(
    'in %s names the studio, the inviter and the invited address',
    async (locale) => {
      const email = await renderInvitationEmail({ locale, ...invitation });
      expect(email.subject).toContain('Atelier Nord (demo)');
      expect(email.text).toContain('Nora Nord (demo)');
      expect(email.text).toContain('kim@atelier-nord.example');
      expect(email.text).toContain(joinUrl);
      for (const part of [email.subject, email.html, email.text]) {
        expect(part).not.toMatch(UNFILLED);
      }
    },
  );

  it('shows the expiry as a date in the time zone of the studio', async () => {
    // 23:30 UTC on the 20th is already the 21st in Berlin.
    const german = await renderInvitationEmail({ locale: 'de', ...invitation });
    expect(german.text).toContain('21. November 2026');
    const english = await renderInvitationEmail({ locale: 'en', ...invitation, timeZone: 'UTC' });
    expect(english.text).toContain('November 20, 2026');
  });

  it('still reads well when the inviter has no name yet', async () => {
    const email = await renderInvitationEmail({ locale: 'en', ...invitation, inviterName: '' });
    expect(email.text).toContain('You are invited to work with Atelier Nord (demo)');
  });
});

describe('the email that tells a studio about an enquiry', () => {
  const lead = {
    url: 'http://localhost:3000/studio/atelier-nord/leads/0193a000-0000-7000-8000-0000000000f2',
    studioName: 'Atelier Nord (demo)',
    name: 'Jana <b>Vlček</b>',
    form: 'contact',
    pagePath: '/kontakt',
    receivedAt: new Date('2026-11-18T09:30:00Z'),
    timeZone: 'Europe/Vienna',
  } as const;

  it.each(EMAIL_LOCALES)(
    'in %s names who wrote, the form and the page, and links to it',
    async (locale) => {
      const email = await renderLeadEmail({ locale, ...lead });
      expect(email.subject).toContain('Jana <b>Vlček</b>');
      expect(email.text).toContain('/kontakt');
      expect(email.text).toContain(lead.url);
      for (const part of [email.subject, email.html, email.text]) {
        expect(part).not.toMatch(UNFILLED);
      }
    },
  );

  it('shows what a visitor typed as text, never as markup', async () => {
    const email = await renderLeadEmail({ locale: 'en', ...lead });
    expect(email.html).not.toContain('<b>Vlček</b>');
    expect(email.html).toContain('&lt;b&gt;');
  });

  it('gives the time on the studio’s clock, and reads well for the waiting list without a page', async () => {
    const german = await renderLeadEmail({ locale: 'de', ...lead });
    expect(german.text).toContain('10:30');
    expect(german.text).toContain('über das Kontaktformular');
    const waiting = await renderLeadEmail({
      locale: 'en',
      ...lead,
      form: 'waiting-list',
      pagePath: null,
    });
    expect(waiting.text).toContain('wrote to Atelier Nord (demo) to join the waiting list, on');
  });
});

describe('the emails about a booking', () => {
  const booking = {
    studioName: 'Atelier Nord (demo)',
    typeName: 'Business portrait',
    startsAt: new Date('2026-11-24T08:00:00Z'),
    location: 'In the studio',
    clientName: 'Eva Huber',
    url: 'http://atelier-nord.localhost:3000/_booking/TESTTOKEN',
    changeableUntil: new Date('2026-11-22T08:00:00Z'),
    sentAt: new Date('2026-11-18T10:00:00Z'),
    timeZone: 'Europe/Vienna',
  } as const;
  const MAILS = ['confirmed', 'reminder', 'moved', 'cancelled', 'owner'] as const;

  it.each(EMAIL_LOCALES.flatMap((locale) => MAILS.map((mail) => [locale, mail] as const)))(
    'in %s, the %s email has every placeholder filled',
    async (locale, mail) => {
      const email = await renderBookingEmail({ locale, mail, ...booking });
      for (const part of [email.subject, email.html, email.text]) {
        expect(part).not.toMatch(UNFILLED);
      }
    },
  );

  it('gives the time on the studio’s clock, where it is, and how long it can still be changed', async () => {
    const email = await renderBookingEmail({ locale: 'en', mail: 'confirmed', ...booking });
    // 08:00 UTC is 09:00 in Vienna in November.
    expect(email.text).toContain('9:00');
    expect(email.text).toContain('Where: In the studio');
    expect(email.text).toContain('until Sunday, November 22, 2026 at 9:00');
    expect(email.text).toContain('/_booking/TESTTOKEN');
    const german = await renderBookingEmail({ locale: 'de', mail: 'confirmed', ...booking });
    expect(german.subject).toContain('Gebucht: Business portrait');
    expect(german.text).toContain('09:00');
  });

  it('carries no link where there is none to give', async () => {
    const reminder = await renderBookingEmail({
      locale: 'en',
      mail: 'reminder',
      ...booking,
      url: null,
    });
    expect(reminder.text).not.toContain('Change or cancel');
    expect(reminder.text).toContain('use the link in your confirmation');
  });

  it('offers no change once the limit has passed, and points to the studio instead', async () => {
    // Booked the day before, or reminded a day ahead of a type that closes two days ahead.
    const late = { ...booking, sentAt: new Date('2026-11-23T08:00:00Z') };
    for (const mail of ['confirmed', 'reminder', 'moved'] as const) {
      const email = await renderBookingEmail({ locale: 'en', mail, ...late });
      expect(email.text, mail).not.toContain('Change or cancel');
      expect(email.text, mail).not.toContain('/_booking/TESTTOKEN');
      expect(email.text, mail).not.toContain('until Sunday, November 22');
      expect(email.text, mail).toContain(
        'To change or cancel it now, please get in touch with Atelier Nord (demo).',
      );
    }
    // The studio's own notice still leads to its calendar.
    const owner = await renderBookingEmail({ locale: 'en', mail: 'owner', ...late });
    expect(owner.text).toContain('/_booking/TESTTOKEN');
    expect(owner.text).not.toContain('get in touch');
  });
});

describe('a payment reminder', () => {
  const reminder = {
    studioName: 'Atelier Nord (demo)',
    clientName: 'Eva Huber',
    number: '2026-0007',
    balance: '€ 130,00',
    dueDate: new Date('2026-12-03T00:00:00Z'),
    overdue: false,
    payment: { accountHolder: 'Atelier Nord (demo)', iban: 'AT61 1904 3002 3457 3201', bic: null },
  } as const;

  it.each(EMAIL_LOCALES)('in %s has every placeholder filled', async (locale) => {
    for (const overdue of [false, true]) {
      const email = await renderReminderEmail({ ...reminder, locale, overdue });
      for (const part of [email.subject, email.html, email.text]) {
        expect(part).not.toMatch(UNFILLED);
      }
    }
  });

  it('states what is still open, by when, and where to pay', async () => {
    const before = await renderReminderEmail({ ...reminder, locale: 'en' });
    expect(before.subject).toBe(
      'Reminder: invoice 2026-0007 from Atelier Nord (demo) is due on December 3, 2026',
    );
    expect(before.text).toContain('€ 130,00 is still open');
    expect(before.text).toContain('AT61 1904 3002 3457 3201');
    expect(before.text).toContain('Reference: 2026-0007');
    const after = await renderReminderEmail({ ...reminder, locale: 'de', overdue: true });
    expect(after.subject).toBe('Überfällig: Rechnung 2026-0007 von Atelier Nord (demo)');
    expect(after.text).toContain('war am 3. Dezember 2026 fällig');
  });

  it('says nothing about an account the studio has not given', async () => {
    const email = await renderReminderEmail({ ...reminder, locale: 'en', payment: null });
    expect(email.text).not.toContain('IBAN');
  });
});
