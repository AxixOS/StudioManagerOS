import type { Prose, RichText, RichTextNode, RichTextSpan } from '@studio/core/site';
import type { ReactNode } from 'react';

const LINK = 'font-medium text-brand underline underline-offset-4 hover:text-brand-strong';

/** One run of text with its styles. A link is outermost, so the whole run is clickable. */
function Span({ span }: { span: RichTextSpan }): ReactNode {
  let node: ReactNode = span.text;
  let href: string | undefined;
  for (const mark of span.marks ?? []) {
    if (mark.type === 'bold') node = <strong className="font-semibold">{node}</strong>;
    else if (mark.type === 'italic') node = <em>{node}</em>;
    else href = mark.attrs.href;
  }
  return href === undefined ? (
    node
  ) : (
    <a href={href} className={LINK}>
      {node}
    </a>
  );
}

const spans = (content: readonly RichTextSpan[]): ReactNode =>
  content.map((span, index) => <Span key={index} span={span} />);

function Node({ node }: { node: RichTextNode }): ReactNode {
  switch (node.type) {
    case 'paragraph':
      return <p className="mt-4 first:mt-0">{spans(node.content)}</p>;
    case 'heading':
      return node.attrs.level === 2 ? (
        <h2 className="mt-10 text-2xl font-semibold tracking-tight first:mt-0 sm:text-3xl">
          {spans(node.content)}
        </h2>
      ) : (
        <h3 className="mt-8 text-xl font-semibold first:mt-0">{spans(node.content)}</h3>
      );
    case 'bulletList':
    case 'orderedList': {
      const List = node.type === 'bulletList' ? 'ul' : 'ol';
      const marker = node.type === 'bulletList' ? 'list-disc' : 'list-decimal';
      return (
        <List className={`mt-4 space-y-2 pl-6 first:mt-0 ${marker}`}>
          {node.content.map((item, index) => (
            <li key={index}>
              {item.content.map((paragraph, part) => (
                <p key={part}>{spans(paragraph.content)}</p>
              ))}
            </li>
          ))}
        </List>
      );
    }
  }
}

/**
 * Formatted text, built element by element from the stored tree. No string is
 * ever inserted as HTML, so nothing a studio types can become markup.
 */
export function RichTextBody({ document }: { document: RichText | Prose }): ReactNode {
  return (
    <div>
      {document.content.map((node, index) => (
        <Node key={index} node={node} />
      ))}
    </div>
  );
}
