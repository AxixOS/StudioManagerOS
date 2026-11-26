import { getRequestConfig } from 'next-intl/server';
import { resolveLocale } from './locale.ts';
import { messagesFor } from './messages.ts';

// next-intl calls this once per request (ADR 0014).
export default getRequestConfig(async () => {
  const locale = await resolveLocale();
  return { locale, messages: messagesFor(locale) };
});
