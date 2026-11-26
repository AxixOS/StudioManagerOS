'use client';

import { isAllowedHref, richTextFromEditor } from '@studio/core/site';
import { Button } from '@studio/ui/button';
import { Input } from '@studio/ui/form';
import { ListItem } from '@tiptap/extension-list';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Bold, Heading2, Heading3, Italic, Link2, List, ListOrdered } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { isRecord, useProblem, useSetter, useWords, type Json, type Place } from './context.tsx';

/**
 * A list item holds paragraphs and nothing else: the block vocabulary has no
 * list inside a list, so the editor does not offer one.
 */
const FlatListItem = ListItem.extend({ content: 'paragraph+' });

/** The editor writes exactly what a page may hold: no quote, no code, no line break inside a paragraph. */
const extensions = (headings: boolean) => [
  StarterKit.configure({
    blockquote: false,
    code: false,
    codeBlock: false,
    hardBreak: false,
    horizontalRule: false,
    strike: false,
    underline: false,
    listItem: false,
    heading: headings ? { levels: [2, 3] } : false,
    link: {
      openOnClick: false,
      autolink: false,
      // The same rule the vocabulary holds a link to: a page, an anchor, https, mailto or tel.
      isAllowedUri: (url) => isAllowedHref(url),
    },
  }),
  FlatListItem,
];

function Tool({
  label,
  on,
  onClick,
  children,
}: {
  label: string;
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      aria-label={label}
      aria-pressed={on}
      title={label}
      className="aria-pressed:bg-accent"
      // Pressing the mouse on a tool must not take the cursor out of the text. Otherwise
      // the next keystrokes go to the button: a space would press it again, and letters
      // would be lost. Reached with the keyboard, the button is focused as any other.
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

function Toolbar({ editor, headings, id }: { editor: Editor; headings: boolean; id: string }) {
  const words = useWords();
  const [link, setLink] = useState<string>();
  const on = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current.isActive('bold'),
      italic: current.isActive('italic'),
      h2: current.isActive('heading', { level: 2 }),
      h3: current.isActive('heading', { level: 3 }),
      bullets: current.isActive('bulletList'),
      numbers: current.isActive('orderedList'),
      link: current.isActive('link'),
      href: current.getAttributes('link').href as string | undefined,
    }),
  });
  const chain = () => editor.chain().focus();
  const linkId = `${id}-link`;

  return (
    <div className="border-b">
      <div
        role="toolbar"
        aria-label={words('site.editor.format.toolbar')}
        className="flex flex-wrap gap-0.5 p-1"
      >
        <Tool
          label={words('site.editor.format.bold')}
          on={on.bold}
          onClick={() => chain().toggleBold().run()}
        >
          <Bold aria-hidden />
        </Tool>
        <Tool
          label={words('site.editor.format.italic')}
          on={on.italic}
          onClick={() => chain().toggleItalic().run()}
        >
          <Italic aria-hidden />
        </Tool>
        {headings && (
          <>
            <Tool
              label={words('site.editor.format.heading')}
              on={on.h2}
              onClick={() => chain().toggleHeading({ level: 2 }).run()}
            >
              <Heading2 aria-hidden />
            </Tool>
            <Tool
              label={words('site.editor.format.subheading')}
              on={on.h3}
              onClick={() => chain().toggleHeading({ level: 3 }).run()}
            >
              <Heading3 aria-hidden />
            </Tool>
          </>
        )}
        <Tool
          label={words('site.editor.format.bullets')}
          on={on.bullets}
          onClick={() => chain().toggleBulletList().run()}
        >
          <List aria-hidden />
        </Tool>
        <Tool
          label={words('site.editor.format.numbers')}
          on={on.numbers}
          onClick={() => chain().toggleOrderedList().run()}
        >
          <ListOrdered aria-hidden />
        </Tool>
        <Tool
          label={words('site.editor.format.link')}
          on={on.link || link !== undefined}
          onClick={() => {
            setLink(link === undefined ? (on.href ?? '') : undefined);
          }}
        >
          <Link2 aria-hidden />
        </Tool>
      </div>
      {link !== undefined && (
        <div className="flex flex-wrap items-end gap-2 border-t p-2">
          <div className="grid grow gap-1">
            <label htmlFor={linkId} className="text-sm font-medium">
              {words('site.editor.format.linkTo')}
            </label>
            <Input
              id={linkId}
              value={link}
              spellCheck={false}
              autoComplete="off"
              aria-invalid={link.trim() !== '' && !isAllowedHref(link.trim())}
              onChange={(event) => {
                setLink(event.target.value);
              }}
            />
          </div>
          <Button
            type="button"
            size="sm"
            disabled={!isAllowedHref(link.trim())}
            onClick={() => {
              chain().extendMarkRange('link').setLink({ href: link.trim() }).run();
              setLink(undefined);
            }}
          >
            {words('site.editor.format.linkApply')}
          </Button>
          {on.link && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                chain().extendMarkRange('link').unsetLink().run();
                setLink(undefined);
              }}
            >
              {words('site.editor.format.linkRemove')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Formatted text: paragraphs and lists with bold, italic and links, and
 * headings where the block allows them. What the person types is stored as the
 * vocabulary's small tree, never as HTML.
 *
 * The field starts from the value it is given and from then on belongs to the
 * person typing: it is never fed back what it just reported, which is how an
 * editor comes to overwrite its own text.
 */
export function FormattedField({
  value,
  place,
  label,
  hint,
  headings,
}: {
  value: Json | undefined;
  place: Place;
  label: string;
  hint: string | undefined;
  headings: boolean;
}) {
  const error = useProblem(place);
  const set = useSetter(place);
  const labelId = `${place.id}-label`;
  const describedBy =
    [hint === undefined ? '' : `${place.id}-hint`, error === undefined ? '' : `${place.id}-error`]
      .filter((id) => id !== '')
      .join(' ') || undefined;

  // The editor below lives as long as the field does and keeps the functions it
  // was created with. A row can move in the meantime, and then this field writes
  // to another place: so the editor always asks here for the newest way to write.
  const write = useRef(set);
  useLayoutEffect(() => {
    write.current = set;
  });

  const editor = useEditor({
    extensions: extensions(headings),
    content: isRecord(value) ? value : '',
    // Drawn in the browser only: the server has no document to put a selection in.
    immediatelyRender: false,
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-labelledby': labelId,
        class: 'site-editor-text min-h-24 px-3 py-2 text-sm focus:outline-none',
      },
    },
    onUpdate({ editor: current }) {
      write.current(richTextFromEditor(current.getJSON()) as Json);
    },
  });

  // What the text box says about itself to a screen reader changes with the page: its id
  // follows its row, and a complaint appears and goes.
  useEffect(() => {
    editor?.setOptions({
      editorProps: {
        attributes: {
          id: place.id,
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-labelledby': labelId,
          'aria-invalid': error === undefined ? 'false' : 'true',
          ...(describedBy === undefined ? {} : { 'aria-describedby': describedBy }),
          class: 'site-editor-text min-h-24 px-3 py-2 text-sm focus:outline-none',
        },
      },
    });
  }, [editor, place.id, labelId, describedBy, error]);

  return (
    <div className="grid gap-1.5">
      <span id={labelId} className="text-sm font-medium">
        {label}
      </span>
      <div
        className="rounded-md border border-input bg-card focus-within:ring-2 focus-within:ring-ring data-[invalid=true]:border-destructive"
        data-invalid={error !== undefined}
      >
        {editor !== null && <Toolbar editor={editor} headings={headings} id={place.id} />}
        <EditorContent editor={editor} />
      </div>
      {hint !== undefined && (
        <p id={`${place.id}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      )}
      {error !== undefined && (
        <p id={`${place.id}-error`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
