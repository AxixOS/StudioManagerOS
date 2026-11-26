/** @jsxRuntime automatic */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PortalContract, PortalQuestionnaire } from './chrome/portal-paperwork.tsx';
import { SIGN_SCRIPT } from './chrome/sign-script.ts';
import { siteTranslator } from './translator.ts';

const t = siteTranslator('en');
const contract = (state: 'sign' | 'executed', problem: 'consent' | null = null) =>
  renderToStaticMarkup(
    <PortalContract
      title="Photography contract"
      document={<article>The contract</article>}
      state={state}
      until="24 December 2026"
      consent="I have read this contract and sign it electronically."
      contentHash={'a'.repeat(64)}
      action="/_portal/c/abc"
      problem={problem}
      typed="Eva Huber"
      t={t}
    />,
  );

describe('the contract page in the portal (ADR 0058)', () => {
  it('signs with a typed name without any script; the drawing pad waits hidden for it', () => {
    const html = contract('sign');
    expect(html).toContain('name="typed"');
    expect(html).toContain('value="Eva Huber"');
    expect(html).toMatch(/<div data-sign-pad="" hidden=""/);
    expect(html).toContain('name="consent"');
    expect(html).toContain('I have read this contract and sign it electronically.');
    expect(html).toContain('name="hash" value="' + 'a'.repeat(64) + '"');
    expect(html).toContain(`<script>${SIGN_SCRIPT}</script>`);
  });

  it('says what was wrong, and offers nothing to sign once it is signed', () => {
    expect(contract('sign', 'consent')).toContain('Please tick the box to sign.');
    const done = contract('executed');
    expect(done).not.toContain('<form');
    expect(done).not.toContain('<script');
    expect(done).toContain('Signed by both');
  });

  it('runs a script that only draws and fills one field: it fetches, writes and loads nothing', () => {
    expect(SIGN_SCRIPT).not.toMatch(
      /fetch|XMLHttpRequest|innerHTML|document\.write|eval|import\(|submit\(/,
    );
    expect(SIGN_SCRIPT).toContain("addEventListener('pointerdown'");
    expect(SIGN_SCRIPT).toContain('s.length>3000');
  });
});

describe('the questionnaire page in the portal (ADR 0058)', () => {
  const questions = [
    {
      key: 'names001',
      kind: 'short' as const,
      label: 'Who is coming?',
      help: '',
      required: true,
      options: [],
    },
    {
      key: 'place001',
      kind: 'choice' as const,
      label: 'Where?',
      help: 'Inside or out',
      required: false,
      options: ['Studio', 'Outdoors'],
    },
  ];
  it('is ordinary fields, keeps what was typed and names what is wrong', () => {
    const html = renderToStaticMarkup(
      <PortalQuestionnaire
        title="Before your session"
        intro=""
        state="open"
        until="8 December 2026"
        questions={questions}
        values={{ names001: ['Eva'], place001: ['Outdoors'] }}
        problems={{ place001: 'answer_invalid' }}
        answered={[]}
        action="/_portal/q/abc"
        t={t}
      />,
    );
    expect(html).not.toContain('<script');
    expect(html).toContain('name="q-names001"');
    expect(html).toContain('value="Eva"');
    const outdoors = /<input[^>]*value="Outdoors"[^>]*>/.exec(html)?.[0] ?? '';
    expect(outdoors).toContain('checked=""');
    expect(html).toContain('Please check this answer.');
    expect(html).toContain('Some answers need another look.');
  });
});
