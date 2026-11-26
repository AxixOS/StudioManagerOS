/**
 * Every purpose a model can be called for. A purpose that is not listed here
 * does not exist: `run()` takes a name from this list and nothing else.
 */
import type { z } from 'zod';
import { composeCopy } from './compose-copy/index.ts';
import { describePhotograph } from './describe-photograph/index.ts';
import { assistantChat } from './assistant-chat/index.ts';
import { extractServices } from './extract-services/index.ts';
import { writeBlogPost } from './writing-blog-post/index.ts';
import { writeLandingPage } from './writing-landing-page/index.ts';
import { writeSection } from './writing-section/index.ts';
import { writeTranslation } from './writing-translation/index.ts';

/** By name. A test holds each key to the name its purpose gives itself. */
export const PURPOSES = {
  'onboarding.extract-services': extractServices,
  'onboarding.compose-copy': composeCopy,
  'onboarding.describe-photograph': describePhotograph,
  'writing.section': writeSection,
  'writing.landing-page': writeLandingPage,
  'writing.blog-post': writeBlogPost,
  'writing.translation': writeTranslation,
} as const;

export type PurposeName = keyof typeof PURPOSES;
export const PURPOSE_NAMES = Object.keys(PURPOSES) as PurposeName[];

export type InputOf<Name extends PurposeName> = z.input<(typeof PURPOSES)[Name]['input']>;
export type OutputOf<Name extends PurposeName> = z.output<(typeof PURPOSES)[Name]['output']>;

export { definePurpose, type Payer, type Purpose } from './purpose.ts';

/** The purposes that hold a conversation with tools (ADR 0056). */
export const CHAT_PURPOSES = {
  'assistant.chat': assistantChat,
} as const;
export type ChatPurposeName = keyof typeof CHAT_PURPOSES;
export { defineChatPurpose, type ChatPurpose } from './chat-purpose.ts';
