'use client';

import type { RedirectDto } from '@studio/core';
import { Button } from '@studio/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@studio/ui/card';
import { ConfirmDialog } from '@studio/ui/confirm-dialog';
import { Field, fieldDescription, Input, Textarea } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { useProposal, type ProposalState } from '@/features/shell/proposal.ts';
import {
  proposeImportAction,
  proposeRedirectAction,
  proposeRemoveRedirectAction,
  type ImportState,
} from './redirect-actions.ts';

const cell = 'px-4 py-3 text-left align-middle';

type Asked = 'add' | 'remove' | 'import';

/**
 * The addresses of the site that lead somewhere else: pages that moved, and
 * the addresses of the website the studio had before. Adding one, taking one
 * away and bringing over a list each ask first and show exactly what would
 * change; nothing leads anywhere new until a person approves it.
 */
export function Redirects({
  slug,
  redirects,
  pages,
  mayPublish,
}: {
  slug: string;
  redirects: RedirectDto[];
  /** The pages that are public: where an address can lead. */
  pages: { path: string; title: string }[];
  mayPublish: boolean;
}) {
  const t = useTranslations();
  const flow = useProposal(slug);
  const [asked, setAsked] = useState<Asked>('add');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [pasted, setPasted] = useState('');
  // What the last request answered with besides a proposal: which field or which lines are wrong.
  const [answer, setAnswer] = useState<ProposalState & ImportState>({ status: 'idle' });
  const facts = flow.proposal?.facts ?? {};

  const ask = (what: Asked, run: () => Promise<ProposalState & ImportState>): void => {
    setAsked(what);
    flow.propose(async () => {
      const next = await run();
      setAnswer(next);
      return next;
    });
  };
  const failed = (what: Asked): boolean =>
    asked === what && flow.proposal === undefined && answer.status === 'error';
  const fieldError = (what: Asked, name: string): string | undefined =>
    failed(what) ? fieldText(t, answer.fields?.[name]) : undefined;
  const formError = (what: Asked): string | undefined =>
    failed(what) && Object.keys(answer.fields ?? {}).length === 0 && answer.lines === undefined
      ? errorText(t, answer.code)
      : undefined;

  const fromError = fieldError('add', 'from');
  const toError = fieldError('add', 'to');
  const fromHint = t('site.redirects.add.fromHint');
  const toHint = t('site.redirects.add.toHint');
  const listHint = t('site.redirects.import.hint');

  const confirm = {
    add: {
      title: t('site.redirects.confirm.addTitle'),
      description: t('site.redirects.confirm.addDescription'),
      approve: t('site.redirects.confirm.addApprove'),
      done: t('site.redirects.added'),
      facts: [
        { label: t('site.redirects.from'), value: facts.from ?? '' },
        { label: t('site.redirects.to'), value: facts.to ?? '' },
        ...((facts.replaces ?? '') === ''
          ? []
          : [{ label: t('site.redirects.confirm.replaces'), value: facts.replaces ?? '' }]),
      ],
    },
    remove: {
      title: t('site.redirects.confirm.removeTitle'),
      description: t('site.redirects.confirm.removeDescription'),
      approve: t('site.redirects.confirm.removeApprove'),
      done: t('site.redirects.removed'),
      facts: [
        { label: t('site.redirects.from'), value: facts.from ?? '' },
        { label: t('site.redirects.to'), value: facts.to ?? '' },
      ],
    },
    import: {
      title: t('site.redirects.confirm.importTitle'),
      description: t('site.redirects.confirm.importDescription'),
      approve: t('site.redirects.confirm.importApprove'),
      done: t('site.redirects.imported', { count: Number(facts.written ?? 0) }),
      facts: [
        { label: t('site.redirects.confirm.site'), value: facts.host ?? '' },
        { label: t('site.redirects.confirm.written'), value: facts.written ?? '' },
        { label: t('site.redirects.confirm.changed'), value: facts.changed ?? '' },
        { label: t('site.redirects.confirm.served'), value: facts.served ?? '' },
        { label: t('site.redirects.confirm.unchanged'), value: facts.unchanged ?? '' },
        { label: t('site.redirects.confirm.first'), value: facts.first ?? '' },
      ],
    },
  }[asked];

  return (
    <div className="grid gap-6">
      <Card aria-labelledby="redirects-heading">
        <CardHeader>
          <CardTitle id="redirects-heading">{t('site.redirects.heading')}</CardTitle>
          <CardDescription>{t('site.redirects.intro')}</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto px-2">
          {redirects.length === 0 ? (
            <p className="px-4 text-sm text-muted-foreground">{t('site.redirects.none')}</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-muted-foreground">
                <tr>
                  <th scope="col" className={cell}>
                    {t('site.redirects.from')}
                  </th>
                  <th scope="col" className={cell}>
                    {t('site.redirects.to')}
                  </th>
                  <th scope="col" className={cell}>
                    {t('site.redirects.why')}
                  </th>
                  <th scope="col" className={cell} />
                </tr>
              </thead>
              <tbody>
                {redirects.map((redirect) => (
                  <tr key={redirect.id} className="border-t">
                    <th scope="row" className={`${cell} font-medium break-all`}>
                      {redirect.from}
                    </th>
                    <td className={`${cell} break-all`}>
                      <span className="flex flex-wrap items-center gap-2">
                        {redirect.to}
                        {!redirect.leadsToPage && <Badge>{t('site.redirects.leadsNowhere')}</Badge>}
                      </span>
                    </td>
                    <td className={cell}>{t(`site.redirects.reasons.${redirect.reason}`)}</td>
                    <td className={`${cell} text-right`}>
                      {mayPublish && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={flow.pending}
                          aria-label={t('site.redirects.removeLabel', { from: redirect.from })}
                          onClick={() => {
                            ask('remove', () => proposeRemoveRedirectAction(slug, redirect.id));
                          }}
                        >
                          {t('site.redirects.remove')}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {formError('remove') !== undefined && (
            <p role="alert" className="px-4 pt-3 text-sm font-medium text-destructive">
              {formError('remove')}
            </p>
          )}
        </CardContent>
      </Card>

      {mayPublish ? (
        <>
          <Card aria-labelledby="redirect-add-heading">
            <CardHeader>
              <CardTitle id="redirect-add-heading">{t('site.redirects.add.heading')}</CardTitle>
              <CardDescription>{t('site.redirects.add.intro')}</CardDescription>
            </CardHeader>
            <CardContent>
              <form
                className="grid items-start gap-4 sm:grid-cols-2"
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  ask('add', () => proposeRedirectAction(slug, { from, to }));
                }}
              >
                <Field
                  id="redirect-from"
                  label={t('site.redirects.add.from')}
                  hint={fromHint}
                  error={fromError}
                >
                  <Input
                    id="redirect-from"
                    value={from}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(event) => {
                      setFrom(event.target.value);
                    }}
                    aria-invalid={fromError !== undefined}
                    aria-describedby={fieldDescription('redirect-from', fromHint, fromError)}
                  />
                </Field>
                <Field
                  id="redirect-to"
                  label={t('site.redirects.add.to')}
                  hint={toHint}
                  error={toError}
                >
                  <Input
                    id="redirect-to"
                    value={to}
                    list="redirect-pages"
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(event) => {
                      setTo(event.target.value);
                    }}
                    aria-invalid={toError !== undefined}
                    aria-describedby={fieldDescription('redirect-to', toHint, toError)}
                  />
                  <datalist id="redirect-pages">
                    {pages.map((page) => (
                      <option key={page.path} value={page.path} label={page.title} />
                    ))}
                  </datalist>
                </Field>
                {formError('add') !== undefined && (
                  <p role="alert" className="text-sm font-medium text-destructive sm:col-span-2">
                    {formError('add')}
                  </p>
                )}
                <div className="sm:col-span-2">
                  <Button type="submit" disabled={flow.pending}>
                    {t('site.redirects.add.submit')}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card aria-labelledby="redirect-import-heading">
            <CardHeader>
              <CardTitle id="redirect-import-heading">
                {t('site.redirects.import.heading')}
              </CardTitle>
              <CardDescription>{t('site.redirects.import.intro')}</CardDescription>
            </CardHeader>
            <CardContent>
              <form
                className="grid gap-4"
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  ask('import', () => proposeImportAction(slug, pasted));
                }}
              >
                <Field id="redirect-list" label={t('site.redirects.import.list')} hint={listHint}>
                  <Textarea
                    id="redirect-list"
                    rows={8}
                    value={pasted}
                    spellCheck={false}
                    className="font-mono"
                    onChange={(event) => {
                      setPasted(event.target.value);
                    }}
                    aria-describedby={fieldDescription('redirect-list', listHint, undefined)}
                  />
                </Field>
                {failed('import') && answer.lines !== undefined && (
                  <div role="alert" className="grid gap-1 text-sm">
                    <p className="font-medium text-destructive">
                      {t('site.redirects.import.refused', { count: answer.lines.length })}
                    </p>
                    <ul className="grid gap-0.5">
                      {answer.lines.map((line) => (
                        <li key={line.line}>
                          {t('site.redirects.import.line', { line: line.line })}{' '}
                          {t.has(`site.redirects.lineProblems.${line.code}` as never)
                            ? t(`site.redirects.lineProblems.${line.code}` as never)
                            : errorText(t, line.code)}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {formError('import') !== undefined && (
                  <p role="alert" className="text-sm font-medium text-destructive">
                    {formError('import')}
                  </p>
                )}
                <div>
                  <Button type="submit" disabled={flow.pending}>
                    {t('site.redirects.import.submit')}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">{t('site.redirects.ownerOnly')}</p>
      )}

      <ConfirmDialog
        open={flow.proposal !== undefined}
        title={confirm.title}
        description={confirm.description}
        facts={confirm.facts}
        confirmLabel={confirm.approve}
        cancelLabel={t('shell.actions.cancel')}
        pending={flow.pending}
        error={flow.errorCode === undefined ? undefined : errorText(t, flow.errorCode)}
        onConfirm={() => {
          flow.approve(() => {
            toast.done(confirm.done);
            if (asked === 'add') {
              setFrom('');
              setTo('');
            }
            if (asked === 'import') setPasted('');
          });
        }}
        onCancel={() => {
          flow.dismiss(() => {
            toast.done(t('site.unchanged'));
          });
        }}
      />
    </div>
  );
}
