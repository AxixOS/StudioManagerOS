/** What the portal's pages and presses answer with (ADR 0053), shared by its two halves. */
import type { SiteVisitorActor } from '@studio/core/kernel';
import type { ReactNode } from 'react';

export interface PortalContext {
  visitor: SiteVisitorActor;
  origin: string;
  studioName: string;
  locale: 'de' | 'en';
}

export type PortalAnswer =
  | {
      kind: 'page';
      title: string;
      node: ReactNode;
      status: number;
      refresh?: { seconds: number; to: string };
    }
  | { kind: 'redirect'; location: string; cookie?: string };

/** A field of a posted form as text: `''` for a field that is missing or is a file. */
export const field = (data: FormData, name: string): string => {
  const value = data.get(name);
  return typeof value === 'string' ? value : '';
};

export const page = (title: string, node: ReactNode, status = 200): PortalAnswer => ({
  kind: 'page',
  title,
  node,
  status,
});
export const back = (location: string, cookie?: string): PortalAnswer => ({
  kind: 'redirect',
  location,
  ...(cookie === undefined ? {} : { cookie }),
});
