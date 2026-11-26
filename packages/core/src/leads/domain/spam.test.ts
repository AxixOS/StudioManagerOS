import { describe, expect, it } from 'vitest';
import { campaignFrom, sourceNamedBy } from './campaign.ts';
import {
  claimsAustriaFalsely,
  judgeSubmission,
  MIN_FILL_MS,
  SENDS_PER_HOUR,
  type Signals,
  type Submission,
} from './spam.ts';

const person: Submission = {
  name: 'Jana Vlček',
  email: 'jana@example.org',
  phone: '+43 660 1234567',
  message: 'We would like a family session in spring.',
};

const calm: Signals = {
  hiddenField: '',
  filledInMs: 45_000,
  sendsInLastHour: 0,
  sentRecently: false,
  blocks: [],
};

const judge = (submission: Partial<Submission>, signals: Partial<Signals> = {}) =>
  judgeSubmission({ ...person, ...submission }, { ...calm, ...signals });

describe('judging a form', () => {
  it('keeps an ordinary enquiry, whatever the name looks like', () => {
    for (const name of ['Jana Vlček', 'Gschwandtner', 'Öztürk', 'Brandt', 'Schmidt']) {
      expect(judge({ name })).toEqual({ action: 'keep', suspect: false, reasons: [] });
    }
  });

  it('drops a form whose hidden field was filled', () => {
    expect(judge({}, { hiddenField: 'https://spam.example' })).toEqual({
      action: 'drop',
      reason: 'hidden-field-filled',
    });
    // A field of spaces is what a browser that autofills nothing sends: it is not filled.
    expect(judge({}, { hiddenField: '  ' }).action).toBe('keep');
  });

  it('drops a form sent faster than anybody types, and one without a valid stamp', () => {
    expect(judge({}, { filledInMs: MIN_FILL_MS - 1 })).toEqual({
      action: 'drop',
      reason: 'too-fast',
    });
    expect(judge({}, { filledInMs: MIN_FILL_MS }).action).toBe('keep');
    expect(judge({}, { filledInMs: null })).toEqual({ action: 'drop', reason: 'no-stamp' });
  });

  it('does not hold an old or a future stamp against anybody', () => {
    expect(judge({}, { filledInMs: 13 * 60 * 60 * 1000 }).action).toBe('keep');
    expect(judge({}, { filledInMs: -5_000 }).action).toBe('keep');
  });

  it('drops the eleventh form from one sender within an hour', () => {
    expect(judge({}, { sendsInLastHour: SENDS_PER_HOUR - 1 }).action).toBe('keep');
    expect(judge({}, { sendsInLastHour: SENDS_PER_HOUR })).toEqual({
      action: 'drop',
      reason: 'too-many',
    });
  });

  it('drops what the studio blocked: an address, a domain and its subdomains, a word', () => {
    expect(judge({}, { blocks: [{ kind: 'email', value: 'jana@example.org' }] })).toEqual({
      action: 'drop',
      reason: 'blocked-address',
    });
    expect(
      judge(
        { email: 'x@mail.spam.example' },
        { blocks: [{ kind: 'domain', value: 'spam.example' }] },
      ),
    ).toEqual({ action: 'drop', reason: 'blocked-domain' });
    // A domain that only ends in the same letters is somebody else.
    expect(
      judge({ email: 'x@notspam.example' }, { blocks: [{ kind: 'domain', value: 'spam.example' }] })
        .action,
    ).toBe('keep');
    // A word is looked for in the name too.
    expect(
      judge({ name: 'Crypto Bonus' }, { blocks: [{ kind: 'word', value: 'crypto' }] }),
    ).toEqual({
      action: 'drop',
      reason: 'blocked-word',
    });
  });

  it('drops the same address again within ten minutes: one script walks every form', () => {
    expect(judge({}, { sentRecently: true })).toEqual({ action: 'drop', reason: 'repeat' });
  });

  it('tests the certain signals before the uncertain ones', () => {
    const both = { phone: '+43 9265758306', message: 'see www.spam.example' };
    expect(judge(both, { hiddenField: 'x' })).toEqual({
      action: 'drop',
      reason: 'hidden-field-filled',
    });
  });

  it('marks an enquiry suspect only when a false Austrian number and a link meet', () => {
    expect(judge({ phone: '+43 9265758306' })).toEqual({
      action: 'keep',
      suspect: false,
      reasons: ['false-austrian-number'],
    });
    expect(judge({ message: 'Our page: https://firm.example' })).toEqual({
      action: 'keep',
      suspect: false,
      reasons: ['link-in-message'],
    });
    expect(judge({ phone: '+43 9265758306', message: 'www.spam.example' })).toEqual({
      action: 'keep',
      suspect: true,
      reasons: ['false-austrian-number', 'link-in-message'],
    });
  });
});

describe('a number that claims Austria', () => {
  it('is false when it cannot be Austrian, and a foreign number is left alone', () => {
    expect(claimsAustriaFalsely('+43 9265758306')).toBe(true);
    expect(claimsAustriaFalsely('0043 9 1234567')).toBe(true);
    expect(claimsAustriaFalsely('+43 1 234')).toBe(true);
    expect(claimsAustriaFalsely('+43 660 1234567')).toBe(false);
    expect(claimsAustriaFalsely('+43 (1) 234-5678')).toBe(false);
    expect(claimsAustriaFalsely('+49 30 1234567')).toBe(false);
    expect(claimsAustriaFalsely(null)).toBe(false);
  });
});

describe('campaign tags', () => {
  it('keeps the tags an address carried, trimmed and short', () => {
    const query = new URLSearchParams(
      `utm_source=Instagram&utm_campaign=${'x'.repeat(150)}&utm_medium=%20&other=1`,
    );
    expect(campaignFrom(query)).toEqual({ source: 'Instagram', campaign: 'x'.repeat(100) });
    expect(campaignFrom(new URLSearchParams('ref=1'))).toBeNull();
  });

  it('names the studio’s lead source by utm_source, whatever its capitals', () => {
    const sources = [
      { id: '1', name: 'Google' },
      { id: '2', name: 'Instagram' },
    ];
    expect(sourceNamedBy({ source: 'instagram' }, sources)?.id).toBe('2');
    expect(sourceNamedBy({ source: 'newsletter' }, sources)).toBeUndefined();
    expect(sourceNamedBy(null, sources)).toBeUndefined();
  });
});
