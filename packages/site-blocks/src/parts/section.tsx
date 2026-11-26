import type { BlockType } from '@studio/core/site';
import type { ReactNode } from 'react';

/** What a block stands on: the page, a tinted band, or the studio's brand colour. */
export type Tone = 'ground' | 'band' | 'brand';

const TONES: Record<Tone, string> = {
  ground: 'bg-ground',
  // The editorial layout has no stripes: its rhythm comes from space instead.
  band: 'bg-band editorial:bg-ground',
  brand: 'bg-brand text-on-brand',
};

/** The measure every block is set in. */
export const CONTAINER = 'mx-auto w-full max-w-6xl px-5 sm:px-8';

interface SectionProps {
  id: string;
  type: BlockType;
  tone?: Tone;
  children: ReactNode;
}

/** One block on the page. Its id is the block's own, so `#prices` scrolls to it. */
export function Section({ id, type, tone = 'ground', children }: SectionProps): ReactNode {
  return (
    <section
      id={id}
      data-block={type}
      className={`${TONES[tone]} py-14 sm:py-20 editorial:py-16 sm:editorial:py-28`}
    >
      <div className={CONTAINER}>{children}</div>
    </section>
  );
}

interface HeadingProps {
  heading: string | undefined;
  intro?: string | undefined;
}

/** A block's own heading: centred in the classic layout, set large and left in the editorial one. */
export function SectionHeading({ heading, intro }: HeadingProps): ReactNode {
  if (heading === undefined) return null;
  return (
    <div className="mx-auto mb-10 max-w-2xl text-center sm:mb-12 editorial:mx-0 editorial:max-w-3xl editorial:text-left">
      <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl editorial:text-4xl sm:editorial:text-5xl">
        {heading}
      </h2>
      {intro !== undefined && <p className="mt-4 text-lg text-muted">{intro}</p>}
    </div>
  );
}
