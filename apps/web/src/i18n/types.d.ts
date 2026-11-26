import type { Locale } from '@studio/core';
import type { Messages } from './messages.ts';

// Makes `t('…')` a type error for a key that does not exist.
declare module 'next-intl' {
  interface AppConfig {
    Locale: Locale;
    Messages: Messages;
  }
}
