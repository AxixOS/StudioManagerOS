'use client';

import { Button } from '@studio/ui/button';
import { ExternalLink, Monitor, Smartphone } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useWords } from './context.tsx';

/**
 * The page as the one renderer draws it, next to the form. It is the working
 * copy, drawn on the server by the same code as the public site, inside the
 * site's own look, and only for somebody who is signed in.
 *
 * It follows the saving: each time a save has arrived the frame is asked for
 * the page again, at the place the person had scrolled to.
 */
export function Preview({
  slug,
  pageId,
  stamp,
  ready,
  missing,
}: {
  slug: string;
  pageId: string;
  /** Changes whenever the server holds something new for this page. */
  stamp: string;
  /** Whether the working copy is a finished page. While it is not, the frame keeps the last one. */
  ready: boolean;
  missing: number;
}) {
  const words = useWords();
  const [phone, setPhone] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const scrolled = useRef(0);
  const shown = useRef(stamp);
  const address = `/draft/${slug}/${pageId}`;

  useEffect(() => {
    const view = frame.current?.contentWindow;
    // Nothing new on the server, or something still missing: the frame keeps what it shows.
    if (view === null || view === undefined || !ready || shown.current === stamp) return;
    shown.current = stamp;
    scrolled.current = view.scrollY;
    // Replaced, not opened: a reload of the frame must not become a step of the Back button.
    view.location.replace(`${address}?at=${encodeURIComponent(stamp)}`);
  }, [address, stamp, ready]);

  return (
    <section
      aria-labelledby="preview-heading"
      className="grid gap-3 xl:sticky xl:top-4 xl:self-start"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="preview-heading" className="text-sm font-semibold">
          {words('site.editor.preview.heading')}
        </h2>
        <div className="flex gap-1">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-pressed={!phone}
            aria-label={words('site.editor.preview.wide')}
            title={words('site.editor.preview.wide')}
            className="aria-pressed:bg-accent"
            onClick={() => {
              setPhone(false);
            }}
          >
            <Monitor aria-hidden />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-pressed={phone}
            aria-label={words('site.editor.preview.phone')}
            title={words('site.editor.preview.phone')}
            className="aria-pressed:bg-accent"
            onClick={() => {
              setPhone(true);
            }}
          >
            <Smartphone aria-hidden />
          </Button>
          <Button type="button" size="sm" variant="ghost" asChild>
            <a href={address} target="_blank" rel="noreferrer">
              <ExternalLink aria-hidden />
              {words('site.editor.preview.open')}
            </a>
          </Button>
        </div>
      </div>
      {!ready && (
        <p className="text-sm text-muted-foreground">
          {words('site.editor.preview.behind', { count: missing })}
        </p>
      )}
      <div className="overflow-hidden rounded-lg border bg-muted">
        <iframe
          ref={frame}
          title={words('site.editor.preview.heading')}
          src={address}
          onLoad={() => {
            frame.current?.contentWindow?.scrollTo(0, scrolled.current);
          }}
          className={
            phone
              ? 'mx-auto block h-[min(52.75rem,80dvh)] w-[24.375rem] max-w-full bg-white'
              : 'block h-[80dvh] w-full bg-white'
          }
        />
      </div>
    </section>
  );
}
