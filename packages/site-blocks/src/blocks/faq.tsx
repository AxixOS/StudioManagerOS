import type { BlockOf } from '@studio/core/site';
import type { ReactNode } from 'react';
import { ActionLink } from '../parts/action.tsx';
import { RichTextBody } from '../parts/rich-text.tsx';
import { Section, SectionHeading } from '../parts/section.tsx';

/**
 * Questions that open and close. `<details>` does that by itself: it works
 * with the keyboard, tells a screen reader whether it is open, and needs no
 * script. The answers are in the page from the start, so a search engine reads
 * the same words a visitor does.
 */
export function Faq({ block }: { block: BlockOf<'faq'> }): ReactNode {
  return (
    <Section id={block.id} type="faq">
      <SectionHeading heading={block.heading} />
      <div className="mx-auto max-w-3xl border-t border-line editorial:mx-0">
        {block.items.map((item) => (
          <details key={item.question} className="group border-b border-line">
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-6 py-4 [&::-webkit-details-marker]:hidden">
              <h3 className="text-lg font-medium">{item.question}</h3>
              <svg
                viewBox="0 0 20 20"
                aria-hidden="true"
                className="size-5 shrink-0 fill-none stroke-brand stroke-2 transition-transform group-open:rotate-45"
              >
                <path d="M10 3v14M3 10h14" strokeLinecap="round" />
              </svg>
            </summary>
            <div className="max-w-2xl pb-6">
              <RichTextBody document={item.answer} />
            </div>
          </details>
        ))}
      </div>
    </Section>
  );
}

/** One thing to do next, on the studio's brand colour. */
export function Cta({ block }: { block: BlockOf<'cta'> }): ReactNode {
  return (
    <Section id={block.id} type="cta" tone="brand">
      <div className="mx-auto max-w-2xl text-center editorial:mx-0 editorial:max-w-3xl editorial:text-left">
        <h2 className="text-3xl font-semibold tracking-tight text-on-brand sm:text-4xl">
          {block.heading}
        </h2>
        {block.text !== undefined && <p className="mt-4 text-lg">{block.text}</p>}
        <div className="mt-8 flex flex-wrap justify-center gap-3 editorial:justify-start">
          <ActionLink action={block.action} onBrand />
          {block.secondaryAction !== undefined && (
            <ActionLink action={block.secondaryAction} variant="secondary" onBrand />
          )}
        </div>
      </div>
    </Section>
  );
}
