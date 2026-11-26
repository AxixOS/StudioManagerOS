import type { Action } from '@studio/core/site';
import type { ReactNode } from 'react';

// At least 44 px tall: comfortably above the 24 px target size WCAG 2.2 asks for.
const BASE =
  'inline-flex min-h-11 items-center justify-center rounded-site px-5 py-2.5 text-base font-semibold no-underline transition-colors';

const STYLES = {
  primary: 'bg-brand text-on-brand hover:bg-brand-strong',
  secondary: 'border border-brand text-brand hover:bg-brand hover:text-on-brand',
  // On a brand-coloured band the two colours swap, and so does the focus ring.
  primaryOnBrand: 'bg-on-brand text-brand outline-on-brand hover:bg-ground',
  secondaryOnBrand:
    'border border-on-brand text-on-brand outline-on-brand hover:bg-on-brand hover:text-brand',
} as const;

interface ActionLinkProps {
  action: Action;
  variant?: 'primary' | 'secondary';
  /** Set inside a block whose background is the brand colour. */
  onBrand?: boolean;
}

/**
 * A button that leads somewhere. It is a plain link: a public page needs no
 * script to move to the next one, and the address was validated when it was saved.
 */
export function ActionLink({
  action,
  variant = 'primary',
  onBrand = false,
}: ActionLinkProps): ReactNode {
  const style = STYLES[onBrand ? (`${variant}OnBrand` as const) : variant];
  return (
    <a href={action.href} className={`${BASE} ${style}`}>
      {action.label}
    </a>
  );
}
