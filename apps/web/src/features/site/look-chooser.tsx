'use client';

import {
  LAYOUTS,
  PALETTE_NAMES,
  PALETTES,
  type Layout,
  type Look,
  type PaletteName,
} from '@studio/core/site';
import { Button } from '@studio/ui/button';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { useProposal } from '@/features/shell/proposal.ts';
import { proposeLookAction } from './actions.ts';

const isLayout = (value: string | undefined): value is Layout =>
  (LAYOUTS as readonly string[]).includes(value ?? '');
const isPalette = (value: string | undefined): value is PaletteName =>
  (PALETTE_NAMES as readonly string[]).includes(value ?? '');

const CARD =
  'block h-full cursor-pointer rounded-lg border bg-card p-3 peer-checked:border-primary peer-checked:ring-2 peer-checked:ring-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring';

/** A palette in miniature, painted with its real colours: ground, band, a heading, text and a button. */
function Swatch({ palette }: { palette: PaletteName }) {
  const { tokens, radiusRem } = PALETTES[palette];
  return (
    <span
      aria-hidden="true"
      className="block overflow-hidden rounded-md border"
      style={{ background: tokens.ground, borderColor: tokens.line }}
    >
      <span className="block px-3 pt-3 pb-2">
        <span className="block h-2.5 w-2/3 rounded-sm" style={{ background: tokens.heading }} />
        <span
          className="mt-1.5 block h-1.5 w-full rounded-sm"
          style={{ background: tokens.muted }}
        />
        <span
          className="mt-2 block h-4 w-12"
          style={{ background: tokens.brand, borderRadius: `${radiusRem / 2}rem` }}
        />
      </span>
      <span className="flex items-center gap-1 px-3 py-2" style={{ background: tokens.band }}>
        <span className="block size-2 rounded-full" style={{ background: tokens.accent }} />
        <span className="block h-1.5 w-1/2 rounded-sm" style={{ background: tokens.ink }} />
      </span>
    </span>
  );
}

/** A layout as a sketch: tidy rows with a framed picture, or a picture from edge to edge. */
function Sketch({ layout }: { layout: Layout }) {
  const bar = 'block rounded-sm bg-foreground/70';
  const picture = 'block bg-foreground/25';
  return (
    <span aria-hidden="true" className="block rounded-md border bg-background">
      {layout === 'classic' ? (
        <span className="flex items-center gap-2 p-3">
          <span className="grid flex-1 gap-1.5">
            <span className={`${bar} h-2.5 w-3/4`} />
            <span className={`${bar} h-1.5 w-full opacity-60`} />
          </span>
          <span className={`${picture} h-12 flex-1 rounded-md`} />
        </span>
      ) : (
        <span className="block">
          <span className={`${picture} h-9 w-full rounded-t-md`} />
          <span className="grid gap-1.5 p-3">
            <span className={`${bar} h-3 w-2/3`} />
            <span className={`${bar} h-1.5 w-1/2 opacity-60`} />
          </span>
        </span>
      )}
    </span>
  );
}

interface Props {
  slug: string;
  current: Look;
  /** Changing the look of a live site is a publication, which the owner approves. */
  mayPublish: boolean;
}

/**
 * Choosing the look of the site: a layout and a palette, picked separately.
 * "Apply" only asks. The confirmation says what the site looks like now and
 * what it will look like, and the site changes when a person approves.
 */
export function LookChooser({ slug, current, mayPublish }: Props) {
  const t = useTranslations();
  const flow = useProposal(slug);
  const [chosen, setChosen] = useState<Look>(current);

  const changed = chosen.layout !== current.layout || chosen.palette !== current.palette;
  const facts = flow.proposal?.facts ?? {};
  const named = (layout: string | undefined, palette: string | undefined): string =>
    isLayout(layout) && isPalette(palette)
      ? `${t(`site.look.layoutNames.${layout}`)} · ${t(`site.look.paletteNames.${palette}`)}`
      : '';

  return (
    <form
      className="grid gap-6"
      action={() => {
        flow.propose(() => proposeLookAction(slug, chosen.layout, chosen.palette));
      }}
    >
      <fieldset className="grid gap-3" disabled={!mayPublish}>
        <legend className="mb-3 text-sm font-medium">{t('site.look.layout')}</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {LAYOUTS.map((layout) => (
            <label key={layout} className="relative block">
              <input
                type="radio"
                name="layout"
                value={layout}
                checked={chosen.layout === layout}
                onChange={() => {
                  setChosen({ ...chosen, layout });
                }}
                className="peer sr-only"
              />
              <span className={CARD}>
                <Sketch layout={layout} />
                <span className="mt-3 block font-medium">
                  {t(`site.look.layoutNames.${layout}`)}
                </span>
                <span className="block text-sm text-muted-foreground">
                  {t(`site.look.layoutNotes.${layout}`)}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="grid gap-3" disabled={!mayPublish}>
        <legend className="mb-3 text-sm font-medium">{t('site.look.palette')}</legend>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {PALETTE_NAMES.map((palette) => (
            <label key={palette} className="relative block">
              <input
                type="radio"
                name="palette"
                value={palette}
                checked={chosen.palette === palette}
                onChange={() => {
                  setChosen({ ...chosen, palette });
                }}
                className="peer sr-only"
              />
              <span className={CARD}>
                <Swatch palette={palette} />
                <span className="mt-3 block font-medium">
                  {t(`site.look.paletteNames.${palette}`)}
                </span>
                <span className="block text-sm text-muted-foreground">
                  {t(`site.look.paletteNotes.${palette}`)}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {mayPublish ? (
        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit" disabled={!changed || flow.pending} aria-busy={flow.pending}>
            {t('site.look.apply')}
          </Button>
          {flow.proposal === undefined && flow.errorCode !== undefined && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {errorText(t, flow.errorCode)}
            </p>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t('site.look.ownerOnly')}</p>
      )}

      <ConfirmDialog
        open={flow.proposal !== undefined}
        title={t('site.look.confirm.title')}
        description={t('site.look.confirm.description')}
        facts={[
          { label: t('site.look.confirm.site'), value: facts.site ?? '' },
          {
            label: t('site.look.confirm.now'),
            value: named(facts.currentLayout, facts.currentPalette),
          },
          { label: t('site.look.confirm.next'), value: named(facts.layout, facts.palette) },
        ]}
        confirmLabel={t('site.look.confirm.approve')}
        cancelLabel={t('shell.actions.cancel')}
        pending={flow.pending}
        error={flow.errorCode === undefined ? undefined : errorText(t, flow.errorCode)}
        onConfirm={() => {
          flow.approve(() => {
            toast.done(t('site.look.applied'));
          });
        }}
        onCancel={() => {
          flow.dismiss(() => {
            toast.done(t('site.unchanged'));
          });
        }}
      />
    </form>
  );
}
