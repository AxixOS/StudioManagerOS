import { sampleBlocks } from '@studio/core/testing';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { BookingContext } from './blocks/context.ts';
import { PageContent } from './chrome/frame.tsx';
import type { Page } from './chrome/header.tsx';

const page: Page = {
  locale: 'en',
  kind: 'page',
  path: '/book',
  title: 'Book',
  seoTitle: null,
  seoDescription: null,
  blocks: [sampleBlocks.booking],
  pictures: {},
  updatedAt: '2026-11-18T09:00:00.000Z',
  published: '2026-11-18',
  posts: [],
  trail: [],
  alternates: [],
};

const availability: BookingContext['availability'] = {
  timeZone: 'Europe/Vienna',
  types: [
    {
      key: 'portrait',
      name: 'Portrait session',
      description: 'An hour in the studio.',
      durationMinutes: 60,
      location: 'In the studio',
      price: { amountMinor: 18_000, currency: 'EUR' },
    },
  ],
  chosen: 'portrait',
  days: [
    { day: '2026-11-24', free: 3 },
    { day: '2026-11-25', free: 8 },
  ],
  times: [
    { start: '2026-11-24T08:00:00.000Z', local: '09:00' },
    { start: '2026-11-24T09:00:00.000Z', local: '10:00' },
  ],
};

const booking = (change: Partial<BookingContext> = {}): BookingContext => ({
  availability,
  day: '2026-11-24',
  action: '/book',
  stamp: '1789000000000.signature',
  campaign: {},
  ...change,
});

const render = (context?: BookingContext): string =>
  renderToStaticMarkup(
    <PageContent
      page={page}
      mediaUrl="https://media.example"
      {...(context === undefined ? {} : { booking: context })}
    />,
  );

describe('a booking block', () => {
  it('leads by plain links from a session to a day, marking the ones chosen', () => {
    const html = render(booking());
    expect(html).toContain('href="/book?type=portrait#booking"');
    expect(html).toContain('href="/book?type=portrait&amp;day=2026-11-25#booking"');
    expect(html).toMatch(/aria-current="true"[^>]*>Tue, Nov 24</);
    expect(html).toContain('60 minutes · €180 · In the studio');
  });

  it('offers the free times of the chosen day in one form that posts to the page', () => {
    const html = render(booking());
    expect(html).toMatch(
      /<form(?=[^>]*method="post")(?=[^>]*action="\/book\?type=portrait&amp;day=2026-11-24#booking")/,
    );
    expect(html).toContain('value="2026-11-24T08:00:00.000Z"');
    expect(html).toContain('name="booking-type" value="portrait"');
    expect(html).toContain('name="form-stamp" value="1789000000000.signature"');
    expect(html).toMatch(/<input(?=[^>]*name="website")(?=[^>]*tabindex="-1")/);
  });

  it('shows its thank-you once booked, and says when a time was taken meanwhile', () => {
    expect(render(booking({ booked: { block: 'booking' } }))).toContain(
      sampleBlocks.booking.thanks,
    );
    const taken = render(
      booking({
        refused: { block: 'booking', taken: true, values: { name: 'Eva' }, problems: {} },
      }),
    );
    expect(taken).toContain('role="alert"');
    expect(taken).toContain('just been booked by somebody else');
    expect(taken).toContain('value="Eva"');
  });

  it('books nothing where there is nothing to book, as in the editor', () => {
    const html = render();
    expect(html).toContain('Nothing can be booked online at the moment.');
    expect(html).not.toContain('<form');
  });
});
