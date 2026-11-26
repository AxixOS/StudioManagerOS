'use client';

import { formatMoney } from '@studio/core/money';
import { Button } from '@studio/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader } from '@studio/ui/dialog';
import { Field, fieldDescription, Input } from '@studio/ui/form';
import { toast } from '@studio/ui/toaster';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText, fieldText } from '@/features/shell/form-text.ts';
import { findVoucherAction, redeemVoucherAction } from './actions.ts';

type Found = Extract<
  Awaited<ReturnType<typeof findVoucherAction>>,
  { voucher: unknown }
>['voucher'];

/**
 * Spends a voucher a client brings against this invoice (ADR 0052). The code
 * is looked up first, so the person sees what it is and what is left before
 * anything is spent; spending it records a payment of the invoice.
 */
export function RedeemVoucher({ slug, documentId }: { slug: string; documentId: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [found, setFound] = useState<Found>();
  const [problem, setProblem] = useState<string>();
  const [pending, startTransition] = useTransition();
  const money = (minor: number, currency: string) =>
    formatMoney(minor, currency, locale, { cents: 'always' });
  const close = () => {
    setOpen(false);
    setFound(undefined);
    setProblem(undefined);
    setCode('');
  };
  const say = (result: { code?: string; fields?: Record<string, string> }) => {
    const field = result.fields?.code;
    setProblem(field === undefined ? errorText(t, result.code) : fieldText(t, field));
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        onClick={() => {
          setOpen(true);
        }}
      >
        {t('vouchers.redeem.open')}
      </Button>
      {open && (
        <Dialog
          open
          onOpenChange={(next) => {
            if (!next && !pending) close();
          }}
        >
          <DialogContent>
            <DialogHeader title={t('vouchers.redeem.title')} />
            <form
              className="grid gap-4"
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                startTransition(async () => {
                  if (found === undefined) {
                    const result = await findVoucherAction(slug, code);
                    if ('voucher' in result) {
                      setFound(result.voucher);
                      setProblem(undefined);
                    } else say(result);
                    return;
                  }
                  const result = await redeemVoucherAction(slug, documentId, code);
                  if (result.status !== 'done') {
                    say(result);
                    return;
                  }
                  toast.done(
                    t('vouchers.redeem.done', {
                      amount: money(result.amountMinor ?? 0, found.currency),
                    }),
                  );
                  close();
                  router.refresh();
                });
              }}
            >
              <Field id="redeem-code" label={t('vouchers.redeem.code')} error={problem}>
                <Input
                  id="redeem-code"
                  value={code}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => {
                    setCode(event.target.value);
                    setFound(undefined);
                  }}
                  aria-invalid={problem !== undefined}
                  aria-describedby={fieldDescription('redeem-code', undefined, problem)}
                />
              </Field>
              {found !== undefined && (
                <p role="status" className="rounded-md border p-3 text-sm">
                  {found.productName} ·{' '}
                  {t('vouchers.redeem.left', { left: money(found.leftMinor, found.currency) })}
                  {found.state !== 'usable' && ` · ${t('vouchers.redeem.notUsable')}`}
                </p>
              )}
              <DialogFooter>
                <Button type="button" variant="outline" disabled={pending} onClick={close}>
                  {t('shell.actions.cancel')}
                </Button>
                <Button
                  type="submit"
                  disabled={pending || (found !== undefined && found.state !== 'usable')}
                  aria-busy={pending}
                >
                  {found === undefined ? t('vouchers.redeem.check') : t('vouchers.redeem.spend')}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
