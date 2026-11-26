'use client';

import type { ServiceDto } from '@studio/core';
import { formatMoney } from '@studio/core/money';
import { Button } from '@studio/ui/button';
import { Badge } from '@studio/ui/card';
import { toast } from '@studio/ui/toaster';
import { Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { errorText } from '@/features/shell/form-text.ts';
import { removeServiceAction, restoreServiceAction } from './actions.ts';
import { ServiceDialog } from './service-dialog.tsx';

interface Props {
  slug: string;
  services: readonly ServiceDto[];
  removed: readonly ServiceDto[];
  /** The studio's currency: what a new price is typed in. */
  currency: string;
  mayEdit: boolean;
}

const cell = 'px-4 py-3 text-left align-top';

/**
 * What the studio offers, and what each costs where a price is stated. A
 * service without a price says so in words; nothing here shows a number the
 * studio did not state. Removing takes a service off the list and offers Undo;
 * what was removed stays below and can be put back.
 */
export function ServiceList({ slug, services, removed, currency, mayEdit }: Props) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const [editing, setEditing] = useState<ServiceDto | 'new'>();
  const [pending, startTransition] = useTransition();

  const priceOf = (service: ServiceDto): string => {
    if (service.price === null) return t('offer.list.noPrice');
    const price = formatMoney(service.price.amountMinor, service.price.currency, locale);
    return service.price.kind === 'from' ? t('offer.list.from', { price }) : price;
  };

  const restore = (service: ServiceDto): void => {
    startTransition(async () => {
      const result = await restoreServiceAction(slug, service.id);
      if (result.status === 'error') {
        toast.failed(errorText(t, result.code));
        return;
      }
      toast.done(t('offer.list.restored', { service: service.name }));
      router.refresh();
    });
  };

  const remove = (service: ServiceDto): void => {
    startTransition(async () => {
      const result = await removeServiceAction(slug, service.id);
      if (result.status === 'error') {
        toast.failed(errorText(t, result.code));
        return;
      }
      toast.undoable(t('offer.list.removed', { service: service.name }), {
        label: t('shell.actions.undo'),
        run: () => {
          restore(service);
        },
      });
      router.refresh();
    });
  };

  return (
    <div className="grid gap-6">
      {mayEdit ? (
        <div>
          <Button
            onClick={() => {
              setEditing('new');
            }}
          >
            <Plus aria-hidden />
            {t('offer.add')}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t('offer.readOnly')}</p>
      )}

      {services.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('offer.list.none')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-muted-foreground">
              <tr>
                <th scope="col" className={cell}>
                  {t('offer.list.service')}
                </th>
                <th scope="col" className={cell}>
                  {t('offer.list.price')}
                </th>
                <th scope="col" className={cell} />
              </tr>
            </thead>
            <tbody>
              {services.map((service) => (
                <tr key={service.id} className="border-t">
                  <th scope="row" className={`${cell} font-normal`}>
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{service.name}</span>
                      {service.fromOldSite && <Badge>{t('offer.fromSite.badge')}</Badge>}
                    </span>
                    {service.description !== null && (
                      <span className="mt-1 block max-w-prose text-muted-foreground">
                        {service.description}
                      </span>
                    )}
                  </th>
                  <td className={`${cell} whitespace-nowrap`}>{priceOf(service)}</td>
                  <td className={`${cell} text-right whitespace-nowrap`}>
                    {mayEdit && (
                      <span className="flex justify-end gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={pending}
                          aria-label={t('offer.list.editLabel', { service: service.name })}
                          onClick={() => {
                            setEditing(service);
                          }}
                        >
                          {t('offer.list.edit')}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={pending}
                          aria-label={t('offer.list.removeLabel', { service: service.name })}
                          onClick={() => {
                            remove(service);
                          }}
                        >
                          {t('offer.list.remove')}
                        </Button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {removed.length > 0 && (
        <section aria-labelledby="removed-services-heading" className="grid gap-2">
          <h3 id="removed-services-heading" className="font-semibold">
            {t('offer.removed.heading')}
          </h3>
          <p className="text-sm text-muted-foreground">{t('offer.removed.intro')}</p>
          <ul className="grid gap-2 text-sm">
            {removed.map((service) => (
              <li
                key={service.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-4 py-2"
              >
                <span>
                  {service.name} <span className="text-muted-foreground">{priceOf(service)}</span>
                </span>
                {mayEdit && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    aria-label={t('offer.removed.restoreLabel', { service: service.name })}
                    onClick={() => {
                      restore(service);
                    }}
                  >
                    {t('offer.removed.restore')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {editing !== undefined && (
        <ServiceDialog
          // A new dialog for each service: its fields start from that service, not from the last one.
          key={editing === 'new' ? 'new' : editing.id}
          slug={slug}
          service={editing === 'new' ? null : editing}
          currency={currency}
          onClose={() => {
            setEditing(undefined);
          }}
        />
      )}
    </div>
  );
}
