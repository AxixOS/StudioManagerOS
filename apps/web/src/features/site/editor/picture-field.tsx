'use client';

import type { AssetDto } from '@studio/core';
import { DEMO_MEDIA_PATH } from '@studio/core/site';
import { Button } from '@studio/ui/button';
import { Field, fieldDescription, Input } from '@studio/ui/form';
import { ArrowDown, ArrowUp, ImagePlus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Thumbnail } from '@/features/media/thumbnail.tsx';
import {
  below,
  isRecord,
  listOf,
  textOf,
  useProblem,
  useSetter,
  useSurroundings,
  useWords,
  type Json,
  type JsonRecord,
  type Place,
} from './context.tsx';
import { PicturePicker } from './picture-picker.tsx';

/** A picture as a block names it, from a photograph of the library. Its words start as the library's. */
const fromLibrary = (asset: AssetDto): JsonRecord => ({
  source: 'library',
  ref: asset.ref,
  alt: asset.alt ?? '',
});

/** The picture a block names, small. A photograph that left the library is said to be gone. */
function Shown({ image }: { image: JsonRecord }) {
  const words = useWords();
  const { pictures, mediaUrl } = useSurroundings();
  if (image.source === 'demo') {
    return (
      // One of the drawn sample pictures: a small file that is the same for every size.
      <picture>
        <img
          src={`${DEMO_MEDIA_PATH}/${textOf(image.name)}.svg`}
          alt=""
          loading="lazy"
          className="aspect-[4/3] w-full rounded-md bg-muted object-contain"
        />
      </picture>
    );
  }
  const asset = pictures.get(textOf(image.ref));
  if (asset === undefined) {
    return <p className="text-sm text-destructive">{words('site.editor.picture.gone')}</p>;
  }
  return <Thumbnail asset={asset} mediaUrl={mediaUrl} />;
}

/** What the picture shows, in words. Asked for every picture: a page has no picture without them. */
function Described({ image, place }: { image: JsonRecord; place: Place }) {
  const words = useWords();
  const altPlace = below(place, 'alt');
  const set = useSetter(altPlace);
  const error = useProblem(altPlace);
  const hint = words('site.editor.picture.altHint');
  return (
    <Field id={altPlace.id} label={words('site.editor.picture.alt')} hint={hint} error={error}>
      <Input
        id={altPlace.id}
        value={textOf(image.alt)}
        onChange={(event) => {
          set(event.target.value);
        }}
        aria-invalid={error !== undefined}
        aria-describedby={fieldDescription(altPlace.id, hint, error)}
      />
    </Field>
  );
}

export function PictureField({
  value,
  place,
  label,
  optional,
}: {
  value: Json | undefined;
  place: Place;
  label: string;
  optional: boolean;
}) {
  const words = useWords();
  const set = useSetter(place);
  const [choosing, setChoosing] = useState(false);
  const error = useProblem(place);
  const image = isRecord(value) ? value : undefined;

  return (
    <fieldset className="grid gap-3 rounded-md border p-3">
      <legend className="px-1 text-sm font-medium">{label}</legend>
      {error !== undefined && <p className="text-sm font-medium text-destructive">{error}</p>}
      {image === undefined ? (
        <p className="text-sm text-muted-foreground">{words('site.editor.picture.none')}</p>
      ) : (
        <div className="max-w-48">
          <Shown image={image} />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => {
            setChoosing(true);
          }}
        >
          <ImagePlus aria-hidden />
          {image === undefined
            ? words('site.editor.picture.choose')
            : words('site.editor.picture.change')}
        </Button>
        {image !== undefined && optional && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              set(undefined);
            }}
          >
            {words('site.editor.picture.remove')}
          </Button>
        )}
      </div>
      {image !== undefined && <Described image={image} place={place} />}
      <PicturePicker
        open={choosing}
        many={false}
        taken={[]}
        onClose={() => {
          setChoosing(false);
        }}
        onChosen={([asset]) => {
          if (asset !== undefined) set(fromLibrary(asset));
        }}
      />
    </fieldset>
  );
}

/** A gallery: photographs in an order, each with its words. */
export function PicturesField({
  value,
  place,
  label,
  max,
}: {
  value: Json | undefined;
  place: Place;
  label: string;
  max: number;
}) {
  const words = useWords();
  const { update } = useSurroundings();
  const [choosing, setChoosing] = useState(false);
  const error = useProblem(place);
  const images = listOf(value);
  const refs = images.flatMap((image) =>
    isRecord(image) && image.source === 'library' ? [textOf(image.ref)] : [],
  );

  const change = (next: (list: Json[]) => Json[]): void => {
    update(place.path, (current) => next(listOf(current)));
  };
  const move = (from: number, to: number): void => {
    change((list) => {
      const next = [...list];
      const [moved] = next.splice(from, 1);
      if (moved !== undefined) next.splice(to, 0, moved);
      return next;
    });
  };

  return (
    <fieldset className="grid gap-3">
      <legend className="text-sm font-medium">
        {words('site.editor.picture.count', { label, count: images.length })}
      </legend>
      {error !== undefined && <p className="text-sm font-medium text-destructive">{error}</p>}
      {images.length > 0 && (
        <ol className="grid gap-3">
          {images.map((entry, index) => {
            const image = isRecord(entry) ? entry : {};
            const name = textOf(image.alt).trim() || words('site.editor.picture.unnamed');
            // A picture is in a gallery once, so what a block calls it by tells the rows apart.
            const key = `${textOf(image.source)}-${textOf(image.ref)}${textOf(image.name)}`;
            return (
              <li
                key={key}
                className="grid grid-cols-[6rem_1fr] items-start gap-3 rounded-md border p-3"
              >
                <Shown image={image} />
                <div className="grid gap-2">
                  <Described image={image} place={below(place, index)} />
                  <div className="flex gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={index === 0}
                      aria-label={words('site.editor.rows.up', { name })}
                      onClick={() => {
                        move(index, index - 1);
                      }}
                    >
                      <ArrowUp aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={index === images.length - 1}
                      aria-label={words('site.editor.rows.down', { name })}
                      onClick={() => {
                        move(index, index + 1);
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
                        change((list) => list.filter((_, at) => at !== index));
                      }}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={images.length >= max}
          onClick={() => {
            setChoosing(true);
          }}
        >
          <ImagePlus aria-hidden />
          {words('site.editor.picture.add')}
        </Button>
      </div>
      <PicturePicker
        open={choosing}
        many
        taken={refs}
        room={max - images.length}
        onClose={() => {
          setChoosing(false);
        }}
        onChosen={(assets) => {
          change((list) => [...list, ...assets.map(fromLibrary)]);
        }}
      />
    </fieldset>
  );
}
