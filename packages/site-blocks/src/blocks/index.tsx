/**
 * The one renderer (non-negotiable 9). Every public page, whatever it is for,
 * is drawn by this list: one function per block type.
 *
 * The list is typed against the block vocabulary, so a block type without a
 * renderer does not compile.
 */
import type { Block, BlockOf, BlockType } from '@studio/core/site';
import type { ReactNode } from 'react';
import type { BlockContext } from './context.ts';
import { Cta, Faq } from './faq.tsx';
import { Booking } from './booking.tsx';
import { VoucherShop } from './voucher-shop.tsx';
import { Form } from './form.tsx';
import { Hero } from './hero.tsx';
import { Portfolio } from './portfolio.tsx';
import { Posts } from './posts.tsx';
import { PriceList } from './price-list.tsx';
import { Reviews, TrustFacts } from './proof.tsx';
import { Services } from './services.tsx';
import { ImageText, RichTextBlock } from './text.tsx';
import { Video } from './video.tsx';

type Renderers = {
  [Type in BlockType]: (props: { block: BlockOf<Type>; context: BlockContext }) => ReactNode;
};

const RENDERERS: Renderers = {
  hero: Hero,
  'rich-text': RichTextBlock,
  'image-text': ImageText,
  services: Services,
  'price-list': PriceList,
  portfolio: Portfolio,
  reviews: Reviews,
  'trust-facts': TrustFacts,
  faq: Faq,
  cta: Cta,
  video: Video,
  posts: Posts,
  form: Form,
  booking: Booking,
  'voucher-shop': VoucherShop,
};

function BlockView({ block, context }: { block: Block; context: BlockContext }): ReactNode {
  // The pair is right by construction: the renderer is looked up by the block's own type.
  const Renderer = RENDERERS[block.type] as (props: {
    block: Block;
    context: BlockContext;
  }) => ReactNode;
  return <Renderer block={block} context={context} />;
}

export function Blocks({
  blocks,
  context,
}: {
  blocks: readonly Block[];
  context: Omit<BlockContext, 'opensPage'>;
}): ReactNode {
  return blocks.map((block, index) => (
    <BlockView key={block.id} block={block} context={{ ...context, opensPage: index === 0 }} />
  ));
}

export type { BlockContext } from './context.ts';
