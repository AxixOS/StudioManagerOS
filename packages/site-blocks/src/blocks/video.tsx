import type { BlockOf } from '@studio/core/site';
import type { ReactNode } from 'react';
import { Picture } from '../parts/picture.tsx';
import { Section, SectionHeading } from '../parts/section.tsx';
import type { BlockContext } from './context.ts';

type Provider = BlockOf<'video'>['provider'];

const PROVIDER_NAMES: Record<Provider, string> = { youtube: 'YouTube', vimeo: 'Vimeo' };

/** Each host's own player address. YouTube's cookie-free domain; Vimeo with tracking off. */
export function embedUrl(provider: Provider, videoId: string): string {
  return provider === 'youtube'
    ? `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0`
    : `https://player.vimeo.com/video/${videoId}?autoplay=1&dnt=1`;
}

/** How the player looks once it has taken the picture's place. */
const PLAYER = 'aspect-video w-full rounded-site editorial:rounded-none';

/**
 * All the script a public page runs, written out in full so anybody can read
 * it. When the play link is pressed, the player takes the picture's place.
 *
 * Without it the link still works: it leads to the same player, on a page of
 * its own. Somebody who asks for a new tab (another button, or a key held
 * down) gets exactly that. It listens once, however many videos a page has.
 */
export const PLAY_SCRIPT =
  '(function(){' +
  'if(window.__sitePlay)return;window.__sitePlay=1;' +
  "document.addEventListener('click',function(e){" +
  'if(e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;' +
  "var a=e.target instanceof Element?e.target.closest('a[data-play]'):null;" +
  'if(!a)return;' +
  'e.preventDefault();' +
  "var f=document.createElement('iframe');" +
  'f.src=a.href;' +
  "f.title=a.getAttribute('data-title')||'';" +
  "f.className=a.getAttribute('data-play')||'';" +
  "f.allow='autoplay; encrypted-media; picture-in-picture; fullscreen';" +
  "f.referrerPolicy='strict-origin-when-cross-origin';" +
  'a.replaceWith(f);' +
  'f.focus();' +
  '});' +
  '})();';

interface Props {
  block: BlockOf<'video'>;
  context: BlockContext;
}

/**
 * A video hosted elsewhere, behind a play link, with a line saying where it
 * comes from. The video host is contacted only when the visitor presses play,
 * so opening the page tells that host nothing.
 */
export function Video({ block, context }: Props): ReactNode {
  const { t } = context;
  return (
    <Section id={block.id} type="video">
      <SectionHeading heading={block.heading} />
      <div className="mx-auto max-w-4xl editorial:mx-0 editorial:max-w-none">
        <a
          href={embedUrl(block.provider, block.videoId)}
          aria-label={t('video.play', { title: block.title })}
          data-play={PLAYER}
          data-title={block.title}
          // The address is the video host's. Pressing play must not tell it which page this is.
          referrerPolicy="strict-origin-when-cross-origin"
          className="group relative block w-full overflow-hidden rounded-site editorial:rounded-none"
        >
          <Picture
            image={block.poster}
            media={context.media}
            sizes="(min-width: 56rem) 56rem, 100vw"
            className="aspect-video w-full object-cover"
          />
          <span className="absolute inset-0 grid place-items-center">
            <span className="grid size-20 place-items-center rounded-full bg-brand text-on-brand transition-colors group-hover:bg-brand-strong">
              <svg viewBox="0 0 24 24" aria-hidden="true" className="ml-1 size-8 fill-current">
                <path d="M7 4.5v15l13-7.5z" />
              </svg>
            </span>
          </span>
        </a>
        <script dangerouslySetInnerHTML={{ __html: PLAY_SCRIPT }} />
        <p className="mt-3 text-sm text-muted">
          {t('video.notice', { provider: PROVIDER_NAMES[block.provider] })}
        </p>
      </div>
    </Section>
  );
}
