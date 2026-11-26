import type { BlockOf } from '@studio/core/site';
import type { ReactNode } from 'react';
import { formatPricing } from '../format.ts';
import { Section, SectionHeading } from '../parts/section.tsx';
import type { BlockContext } from './context.ts';

interface Props {
  block: BlockOf<'price-list'>;
  context: BlockContext;
}

/**
 * Prices as a real table, so a screen reader can say which price belongs to
 * which service. A row without a stated price says "on request" in words:
 * nothing here ever shows a number the studio did not enter.
 */
export function PriceList({ block, context }: Props): ReactNode {
  const { t, locale } = context;
  return (
    <Section id={block.id} type="price-list" tone="band">
      <SectionHeading heading={block.heading} intro={block.intro} />
      <div className="mx-auto grid max-w-3xl gap-10 editorial:mx-0">
        {block.groups.map((group, index) => (
          <table key={group.title ?? index} className="w-full border-collapse text-left">
            {group.title !== undefined && (
              <caption className="mb-2 text-left font-heading text-xl font-semibold text-heading">
                {group.title}
              </caption>
            )}
            <thead className="sr-only">
              <tr>
                <th scope="col">{t('prices.service')}</th>
                <th scope="col">{t('prices.price')}</th>
              </tr>
            </thead>
            <tbody>
              {group.items.map((item, row) => (
                // Two rows may share a name and differ in what they cover.
                <tr key={`${String(row)}-${item.name}`} className="border-b border-line align-top">
                  <th scope="row" className="py-4 pr-6 font-medium text-heading">
                    {item.name}
                    {item.description !== undefined && (
                      <span className="mt-1 block text-base font-normal text-muted">
                        {item.description}
                      </span>
                    )}
                  </th>
                  <td className="py-4 text-right font-semibold whitespace-nowrap text-heading tabular-nums">
                    {formatPricing(item.pricing, locale, t)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
        {block.note !== undefined && <p className="text-base text-muted">{block.note}</p>}
      </div>
    </Section>
  );
}
