import type { ReactNode } from 'react';

const STAR = 'M10 1.5l2.6 5.4 5.9.8-4.3 4.1 1.1 5.8L10 14.8l-5.3 2.8 1.1-5.8L1.5 7.7l5.9-.8z';

interface StarsProps {
  /** A whole number from 1 to 5. There is no default: no rating, no stars. */
  rating: number;
  /** Says the rating in words, e.g. "4 out of 5 stars". */
  label: string;
}

export function Stars({ rating, label }: StarsProps): ReactNode {
  return (
    <span role="img" aria-label={label} className="inline-flex gap-0.5">
      {[1, 2, 3, 4, 5].map((position) => (
        <svg
          key={position}
          viewBox="0 0 20 20"
          aria-hidden="true"
          className={`size-5 ${position <= rating ? 'fill-accent' : 'fill-line'}`}
        >
          <path d={STAR} />
        </svg>
      ))}
    </span>
  );
}
