import { describe, expect, it } from 'vitest';
import { renderContractExecutedEmail } from './render.tsx';
import { EMAIL_LOCALES } from './translator.ts';

const UNFILLED = /\{[a-z]+\}/i;
const HASH = 'a'.repeat(64);

describe('an executed contract’s email (ADR 0058)', () => {
  it.each(EMAIL_LOCALES)(
    'in %s names the contract and its hash, with every placeholder filled',
    async (locale) => {
      const email = await renderContractExecutedEmail({
        locale,
        studioName: 'Harbour Light Studio (demo)',
        clientName: 'Eva Huber',
        title: 'Photography contract',
        contentHash: HASH,
      });
      for (const part of [email.subject, email.html, email.text])
        expect(part).not.toMatch(UNFILLED);
      expect(email.subject).toContain('Photography contract');
      expect(email.text).toContain(HASH);
    },
  );
});
