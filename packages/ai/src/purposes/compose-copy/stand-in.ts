/**
 * What the stand-in answers for `onboarding.compose-copy`: the facts arranged
 * into the texts a homepage needs, by fixed rules. It writes nothing of its
 * own beyond a few joining words, so it cannot say more than the facts do.
 * See `../extract-services/stand-in.ts` for what the stand-in is and is not.
 */
import { voiceOf, type CopyInput, type WrittenCopy } from '@studio/core/onboarding';

const WORDS = {
  de: { and: 'und', more: 'und mehr', in: 'in' },
  en: { and: 'and', more: 'and more', in: 'in' },
} as const;

/** The few words of its own, in the person the site speaks in, or in nobody's. */
const SPOKEN = {
  de: {
    many: {
      services: 'Was wir fotografieren',
      about: 'Über uns',
      closing: 'Wir freuen uns auf eine Nachricht',
    },
    one: {
      services: 'Was ich fotografiere',
      about: 'Über mich',
      closing: 'Ich freue mich auf eine Nachricht',
    },
    none: { services: 'Leistungen', about: 'Über das Studio', closing: 'Kontakt aufnehmen' },
  },
  en: {
    many: {
      services: 'What we photograph',
      about: 'About us',
      closing: 'We look forward to hearing from you',
    },
    one: {
      services: 'What I photograph',
      about: 'About me',
      closing: 'I look forward to hearing from you',
    },
    none: { services: 'Services', about: 'About the studio', closing: 'Get in touch' },
  },
} as const;

const firstSentence = (text: string): string => /^[^.!?]+[.!?]+/.exec(text)?.[0]?.trim() ?? text;

export function arrangeByRules(input: CopyInput): WrittenCopy {
  const words = WORDS[input.language];
  const voice = voiceOf(
    [...input.about, ...input.services.map((service) => service.summary)],
    input.language,
  );
  const spoken = SPOKEN[input.language][voice ?? 'none'];
  const names = input.services.map((service) => service.name);
  const listed =
    names.length <= 2
      ? names.join(` ${words.and} `)
      : `${names.slice(0, 2).join(', ')} ${words.more}`;
  const where = input.place === null ? '' : ` ${words.in} ${input.place}`;
  const [opening, ...rest] = input.about;

  return {
    heroHeading: listed === '' ? input.studioName : listed,
    heroText: opening ?? `${input.studioName}${where}.`,
    servicesHeading: spoken.services,
    services: input.services
      .filter((service) => service.summary !== '')
      .map((service) => ({ name: service.name, text: firstSentence(service.summary) })),
    aboutHeading: rest.length === 0 ? null : spoken.about,
    aboutText: rest.length === 0 ? null : rest.join(' '),
    closingHeading: spoken.closing,
    closingText: null,
    searchDescription: `${input.studioName}${where}${listed === '' ? '' : `: ${listed}`}.`.slice(
      0,
      150,
    ),
  };
}
