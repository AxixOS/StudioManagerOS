'use client';

import {
  BLOCK_FIELDS,
  BLOCK_TYPES,
  freshRecord,
  MAX_BLOCKS,
  nextBlockId,
  type BlockType,
  type DraftDocument,
} from '@studio/core/site';
import { Button } from '@studio/ui/button';
import { Label, Select } from '@studio/ui/form';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  isRecord,
  listOf,
  textOf,
  useProblem,
  useSurroundings,
  useWords,
  type Json,
  type JsonRecord,
} from './context.tsx';
import { Fields } from './fields.tsx';

type Blocks = DraftDocument['blocks'];

const isBlockType = (type: string): type is BlockType =>
  (BLOCK_TYPES as readonly string[]).includes(type);

/** What a section is called in the editor: its kind, and its heading once it has one. */
export function blockName(words: ReturnType<typeof useWords>, block: JsonRecord): string {
  const type = textOf(block.type);
  const kind = isBlockType(type)
    ? words(`site.editor.blocks.${type}`)
    : words('site.editor.unknownBlock');
  const heading = textOf(block.heading).trim();
  return heading === '' ? kind : `${kind}: ${heading}`;
}

function BlockCard({
  block,
  index,
  count,
  pinned,
  open,
  onToggle,
  onMove,
  onRemove,
}: {
  block: JsonRecord;
  index: number;
  count: number;
  /** An opening stays first, and nothing moves above it. */
  pinned: { self: boolean; above: boolean };
  /** Whether the person unfolded this section. */
  open: boolean;
  onToggle: () => void;
  onMove: (to: number) => void;
  onRemove: (name: string) => void;
}) {
  const words = useWords();
  const { problems } = useSurroundings();
  const type = textOf(block.type);
  const name = blockName(words, block);
  const place = { path: ['blocks', index], id: `b-${textOf(block.id)}` };
  const typeProblem = useProblem({ path: [...place.path, 'type'], id: place.id });
  // A section with something missing in it is never folded away: the person has to see what.
  const troubled = [...problems.keys()].some((key) => key.startsWith(`blocks.${index}.`));
  const shown = open || troubled;

  return (
    <section aria-labelledby={`${place.id}-name`} className="rounded-lg border bg-card">
      <header
        className="flex items-center justify-between gap-2 px-2 py-2 data-[shown=true]:border-b"
        data-shown={shown}
      >
        <h2 id={`${place.id}-name`} className="min-w-0 grow text-sm font-semibold">
          <button
            type="button"
            aria-expanded={shown}
            aria-controls={`${place.id}-fields`}
            onClick={onToggle}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-accent"
          >
            {shown ? (
              <ChevronDown aria-hidden className="size-4 shrink-0" />
            ) : (
              <ChevronRight aria-hidden className="size-4 shrink-0" />
            )}
            <span className="truncate">{name}</span>
          </button>
        </h2>
        <div className="flex shrink-0 gap-1">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={index === 0 || pinned.self || pinned.above}
            aria-label={words('site.editor.rows.up', { name })}
            onClick={() => {
              onMove(index - 1);
            }}
          >
            <ArrowUp aria-hidden />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={index === count - 1 || pinned.self}
            aria-label={words('site.editor.rows.down', { name })}
            onClick={() => {
              onMove(index + 1);
            }}
          >
            <ArrowDown aria-hidden />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-label={words('site.editor.rows.remove', { name })}
            onClick={() => {
              onRemove(name);
            }}
          >
            <Trash2 aria-hidden />
          </Button>
        </div>
      </header>
      {shown && (
        <div id={`${place.id}-fields`} className="grid gap-4 p-4">
          {typeProblem !== undefined && (
            <p className="text-sm font-medium text-destructive">{typeProblem}</p>
          )}
          {isBlockType(type) ? (
            <Fields fields={BLOCK_FIELDS[type]} value={block} place={place} />
          ) : (
            <p className="text-sm text-muted-foreground">{words('site.editor.unknownBlockHint')}</p>
          )}
        </div>
      )}
    </section>
  );
}

/** The sections of the page, in their order, and the way to add one. */
export function BlockList({
  blocks,
  onRemoving,
}: {
  blocks: Blocks;
  /** A section is about to be removed. The editor notes the page as it is, to offer it back. */
  onRemoving: (name: string) => void;
}) {
  const words = useWords();
  const { update } = useSurroundings();
  const hasHero = blocks.some((block) => block.type === 'hero');
  const [adding, setAdding] = useState<BlockType>(hasHero ? 'rich-text' : 'hero');
  // A long page would be a very long form. Its sections start folded, as a list of what the
  // page holds, and the person unfolds the one they came for. A short page starts open.
  const [open, setOpen] = useState<ReadonlySet<string>>(
    () => new Set(blocks.length <= 2 ? blocks.map((block) => textOf(block.id)) : []),
  );
  const toggle = (id: string): void => {
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };

  const change = (next: (list: Json[]) => Json[]): void => {
    update(['blocks'], (current) => next(listOf(current)));
  };

  const add = (): void => {
    let added: string | undefined;
    change((list) => {
      const taken = list.flatMap((block) => (isRecord(block) ? [textOf(block.id)] : []));
      const block: JsonRecord = {
        type: adding,
        id: nextBlockId(taken, adding),
        ...freshRecord(BLOCK_FIELDS[adding]),
      };
      added = textOf(block.id);
      // An opening carries the page's top heading, so it goes first. Everything else goes last.
      return adding === 'hero' ? [block, ...list] : [...list, block];
    });
    // A section that was just added is there to be filled in.
    if (added !== undefined) toggle(added);
    if (adding === 'hero') setAdding('rich-text');
  };

  return (
    <div className="grid gap-4">
      {blocks.length === 0 && (
        <p className="text-sm text-muted-foreground">{words('site.editor.noBlocks')}</p>
      )}
      {blocks.map((block, index) => (
        <BlockCard
          key={textOf(block.id)}
          block={block}
          index={index}
          count={blocks.length}
          pinned={{ self: block.type === 'hero', above: blocks[index - 1]?.type === 'hero' }}
          open={open.has(textOf(block.id))}
          onToggle={() => {
            toggle(textOf(block.id));
          }}
          onMove={(to) => {
            change((list) => {
              const next = [...list];
              const [moved] = next.splice(index, 1);
              if (moved !== undefined) next.splice(to, 0, moved);
              return next;
            });
          }}
          onRemove={(name) => {
            onRemoving(name);
            change((list) => list.filter((_, at) => at !== index));
          }}
        />
      ))}
      <div className="flex flex-wrap items-end gap-2 rounded-lg border border-dashed p-4">
        <div className="grid grow gap-1.5">
          <Label htmlFor="add-block">{words('site.editor.add.label')}</Label>
          <Select
            id="add-block"
            value={adding}
            onChange={(event) => {
              if (isBlockType(event.target.value)) setAdding(event.target.value);
            }}
          >
            {BLOCK_TYPES.map((type) => (
              <option key={type} value={type} disabled={type === 'hero' && hasHero}>
                {words(`site.editor.blocks.${type}`)}
              </option>
            ))}
          </Select>
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={blocks.length >= MAX_BLOCKS}
          onClick={add}
        >
          <Plus aria-hidden />
          {words('site.editor.add.button')}
        </Button>
      </div>
    </div>
  );
}
