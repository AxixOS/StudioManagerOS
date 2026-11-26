import type { BlockOf } from '@studio/core/site';
import { sampleBlocks } from '@studio/core/testing';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { FormContext } from './blocks/context.ts';
import { FORM_FIELDS } from './blocks/form.tsx';
import { PageContent } from './chrome/frame.tsx';
import type { Page } from './chrome/header.tsx';

const contact = sampleBlocks.form;
const waiting: BlockOf<'form'> = {
  ...contact,
  id: 'warteliste',
  form: 'waiting-list',
  asks: 'nothing-more',
};

const page = (blocks: BlockOf<'form'>[], locale: 'de' | 'en' = 'en'): Page => ({
  locale,
  kind: 'page',
  path: '/contact',
  title: 'Contact',
  seoTitle: null,
  seoDescription: null,
  blocks,
  pictures: {},
  updatedAt: '2026-11-18T09:00:00.000Z',
  published: '2026-11-18',
  posts: [],
  trail: [],
  alternates: [],
});

const forms: FormContext = {
  action: '/contact',
  stamp: '1789000000000.signature',
  campaign: { source: 'Instagram' },
};

const render = (blocks: BlockOf<'form'>[], context?: FormContext, locale: 'de' | 'en' = 'en') =>
  renderToStaticMarkup(
    <PageContent
      page={page(blocks, locale)}
      mediaUrl="https://media.example"
      {...(context === undefined ? {} : { forms: context })}
    />,
  );

describe('a form on a public page', () => {
  it('posts to its own page, back to itself, with its stamp and the page’s campaign tags', () => {
    const html = render([contact], forms);
    expect(html).toMatch(/<form(?=[^>]*method="post")(?=[^>]*action="\/contact#write")[^>]*>/);
    expect(html).toContain(`name="${FORM_FIELDS.stamp}" value="1789000000000.signature"`);
    expect(html).toContain('name="utm_source" value="Instagram"');
    expect(html).toContain(`name="${FORM_FIELDS.block}" value="write"`);
  });

  it('asks what the studio chose, and a waiting list asks for a day', () => {
    const asked = render([contact], forms);
    for (const field of ['name', 'email', 'phone', 'company', 'message']) {
      expect(asked).toContain(`name="${FORM_FIELDS[field as keyof typeof FORM_FIELDS]}"`);
    }
    expect(asked).not.toContain(`name="${FORM_FIELDS.preferredDate}"`);
    const list = render([waiting], forms);
    expect(list).toMatch(/<input(?=[^>]*type="date")(?=[^>]*name="preferred-date")[^>]*>/);
    expect(list).not.toContain(`name="${FORM_FIELDS.phone}"`);
    expect(list).toContain('Join the waiting list');
  });

  it('hides the field for bots from people and from assistive technology, out of the tab order', () => {
    const html = render([contact], forms);
    expect(html).toMatch(
      /<div aria-hidden="true"[^>]*><label[^>]*>[^<]+<\/label><input(?=[^>]*name="website")(?=[^>]*tabindex="-1")[^>]*>/,
    );
  });

  it('shows the thank-you in place of the form once it was sent, and only for that form', () => {
    const html = render([contact, waiting], { ...forms, sent: 'write' });
    expect(html).toContain(`role="status"`);
    expect(html).toContain(contact.thanks);
    expect(html.match(/<form /g)).toHaveLength(1);
  });

  it('comes back with what was typed, and says what is wrong where it is wrong', () => {
    const html = render([contact], {
      ...forms,
      returned: {
        block: 'write',
        values: {
          name: 'Robin <b>Example</b>',
          email: 'robin@localhost',
          message: 'A team portrait',
        },
        problems: { email: 'email_invalid', phone: 'something_new' },
      },
    });
    expect(html).toContain('role="alert"');
    expect(html).toContain('value="Robin &lt;b&gt;Example&lt;/b&gt;"');
    expect(html).toContain('>A team portrait</textarea>');
    expect(html).toMatch(/aria-invalid="true" aria-describedby="write-email-problem"/);
    expect(html).toContain('This does not look like an email address.');
    // A code the site has no words for still says something is wrong.
    expect(html).toContain('id="write-phone-problem"');
  });

  it('is drawn but sends nothing where there is nowhere to send it, as in the editor', () => {
    const html = render([contact]);
    expect(html).not.toContain('action=');
    expect(html).not.toContain(FORM_FIELDS.stamp);
    expect(html).toMatch(/<button type="submit" disabled=""/);
  });

  it('says its fixed words in the page’s language, addressing nobody', () => {
    const html = render([contact], forms, 'de');
    for (const word of ['E-Mail', 'Telefon', 'Firma', 'Nachricht', 'Senden', '(optional)']) {
      expect(html).toContain(word);
    }
    expect(html).not.toMatch(/\b(Sie|Ihr|Ihre|du|dein)\b/);
  });
});
