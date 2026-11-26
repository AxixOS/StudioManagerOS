import type { CSSProperties, ReactNode } from 'react';
import type { SiteTranslate } from '../translator.ts';
import { PortalPage, portalButton, portalInput, portalQuiet, portalStatus } from './portal.tsx';

/**
 * A gallery in the client portal (ADR 0054): the photographs with their
 * favourites, one photograph with its stars, and the ZIP of them all. Every
 * press is a form that posts to the page and comes back to the same place;
 * the picture addresses are signed already. A closed gallery shows nothing.
 */

export interface ShownPicture {
  src: string;
  srcSet: string;
  width: number;
  height: number;
  blur: string;
}

const standIn = (picture: ShownPicture): CSSProperties => ({
  backgroundImage: `url("${picture.blur}")`,
  backgroundSize: 'cover',
});

function Heart({
  action,
  photo,
  favourite,
  back,
  locked,
  t,
}: {
  action: string;
  photo: string;
  favourite: boolean;
  back: 'grid' | 'photo';
  locked: boolean;
  t: SiteTranslate;
}): ReactNode {
  if (locked) {
    return favourite ? (
      <p className="text-base font-medium text-ink">{t('portal.gallery.isFavourite')}</p>
    ) : null;
  }
  return (
    <form method="post" action={action}>
      <input type="hidden" name="do" value="favourite" />
      <input type="hidden" name="photo" value={photo} />
      <input type="hidden" name="favourite" value={favourite ? '0' : '1'} />
      <input type="hidden" name="back" value={back} />
      <button
        type="submit"
        aria-pressed={favourite}
        className={favourite ? portalButton : portalQuiet}
      >
        {favourite ? `♥ ${t('portal.gallery.favourite')}` : `♡ ${t('portal.gallery.favourite')}`}
      </button>
    </form>
  );
}

export interface PortalGalleryView {
  title: string;
  /** The last open day, written out; `null` when it has none. */
  lastDay: string | null;
  favourites: number;
  max: number | null;
  selecting: boolean;
  submitted: { count: number; day: string } | null;
  problem: 'none_picked' | 'too_many' | null;
  downloads: boolean;
  isClient: boolean;
  guests: string[];
  guestProblem: 'invalid' | 'too_many' | null;
  only: boolean;
  photos: { photo: string; href: string; picture: ShownPicture; favourite: boolean }[];
}

export function PortalGallery({
  studioName,
  view,
  action,
  t,
}: {
  studioName: string;
  view: PortalGalleryView;
  /** The gallery's own address: every form posts to it. */
  action: string;
  t: SiteTranslate;
}): ReactNode {
  const locked = view.submitted !== null;
  const total = view.photos.length;
  const shown = view.only ? view.photos.filter((photo) => photo.favourite) : view.photos;
  return (
    <PortalPage heading={view.title}>
      {view.lastDay === null ? null : (
        <p className="text-base text-ink">{t('portal.gallery.until', { day: view.lastDay })}</p>
      )}
      <div className="flex flex-wrap items-center gap-4">
        <p role="status" className="text-lg font-medium text-ink">
          {view.max === null
            ? t('portal.gallery.favourites', { count: view.favourites })
            : t('portal.gallery.favouritesOf', { count: view.favourites, max: view.max })}
        </p>
        <a href={view.only ? action : `${action}?only=favourites`} className="text-base underline">
          {view.only ? t('portal.gallery.all') : t('portal.gallery.onlyFavourites')}
        </a>
        {view.downloads ? (
          <form method="post" action={action}>
            <input type="hidden" name="do" value="zip" />
            <button type="submit" className={portalQuiet}>
              {t('portal.gallery.downloadAll')}
            </button>
          </form>
        ) : null}
      </div>

      {view.selecting ? (
        view.submitted === null ? (
          <form method="post" action={action} className="grid gap-3">
            <input type="hidden" name="do" value="submit" />
            {view.problem === null ? null : (
              <p role="alert" className={portalStatus}>
                {view.problem === 'none_picked'
                  ? t('portal.gallery.problems.nonePicked')
                  : t('portal.gallery.problems.tooMany', { max: view.max ?? 0 })}
              </p>
            )}
            <div>
              <button type="submit" className={portalButton}>
                {t('portal.gallery.submit', { studio: studioName })}
              </button>
            </div>
          </form>
        ) : (
          <p role="status" className={portalStatus}>
            {t('portal.gallery.submitted', {
              count: view.submitted.count,
              day: view.submitted.day,
            })}
          </p>
        )
      ) : null}

      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {shown.map((photo) => {
          const n = view.photos.indexOf(photo) + 1;
          return (
            <li key={photo.photo} id={`p-${photo.photo}`} className="grid content-start gap-2">
              <a href={photo.href}>
                <img
                  src={photo.picture.src}
                  srcSet={photo.picture.srcSet}
                  sizes="(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw"
                  width={photo.picture.width}
                  height={photo.picture.height}
                  alt={t('portal.gallery.photo', { n, total })}
                  loading={n <= 8 ? 'eager' : 'lazy'}
                  decoding="async"
                  className="block h-auto w-full rounded-site editorial:rounded-none"
                  style={standIn(photo.picture)}
                />
              </a>
              <Heart
                action={action}
                photo={photo.photo}
                favourite={photo.favourite}
                back="grid"
                locked={locked}
                t={t}
              />
            </li>
          );
        })}
      </ul>

      {view.isClient ? (
        <section aria-labelledby="portal-guests" className="grid gap-3">
          <h2 id="portal-guests" className="text-2xl font-semibold">
            {t('portal.gallery.guests')}
          </h2>
          <p className="max-w-2xl text-base text-ink">{t('portal.gallery.guestsIntro')}</p>
          {view.guests.length === 0 ? null : (
            <ul className="grid gap-1">
              {view.guests.map((guest) => (
                <li key={guest} className="text-base text-ink">
                  {guest}
                </li>
              ))}
            </ul>
          )}
          <form method="post" action={action} className="grid max-w-xl gap-3" noValidate>
            <input type="hidden" name="do" value="invite" />
            <label className="block text-base font-medium text-heading">
              {t('portal.gallery.guestEmail')}
              <input type="email" name="email" required className={portalInput} />
            </label>
            {view.guestProblem === null ? null : (
              <p role="alert" className="text-base font-medium text-ink">
                {view.guestProblem === 'invalid'
                  ? t('portal.signIn.invalid')
                  : t('portal.gallery.tooManyGuests')}
              </p>
            )}
            <div>
              <button type="submit" className={portalQuiet}>
                {t('portal.gallery.addGuest')}
              </button>
            </div>
          </form>
        </section>
      ) : null}
    </PortalPage>
  );
}

export interface PortalPhotoView {
  title: string;
  n: number;
  total: number;
  photo: string;
  picture: ShownPicture;
  favourite: boolean;
  stars: number | null;
  locked: boolean;
  previous: string | null;
  next: string | null;
  back: string;
  download: string | null;
  /** Where a print of it is ordered; `null` where the studio sells none. */
  print: string | null;
}

export function PortalPhoto({
  view,
  action,
  t,
}: {
  view: PortalPhotoView;
  action: string;
  t: SiteTranslate;
}): ReactNode {
  return (
    <PortalPage heading={view.title}>
      <p className="text-base text-ink">
        <a href={view.back} className="underline">
          {t('portal.gallery.back')}
        </a>
      </p>
      <img
        src={view.picture.src}
        srcSet={view.picture.srcSet}
        sizes="(min-width: 1024px) 64rem, 100vw"
        width={view.picture.width}
        height={view.picture.height}
        alt={t('portal.gallery.photo', { n: view.n, total: view.total })}
        className="block h-auto w-full rounded-site editorial:rounded-none"
        style={standIn(view.picture)}
      />
      <div className="flex flex-wrap items-center gap-4">
        <Heart
          action={action}
          photo={view.photo}
          favourite={view.favourite}
          back="photo"
          locked={view.locked}
          t={t}
        />
        {view.locked ? null : (
          <form method="post" action={action} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="do" value="stars" />
            <input type="hidden" name="photo" value={view.photo} />
            <span className="text-base font-medium text-heading">{t('portal.gallery.rating')}</span>
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="submit"
                name="stars"
                value={view.stars === n ? '0' : String(n)}
                aria-pressed={view.stars !== null && view.stars >= n}
                aria-label={t('portal.gallery.stars', { n })}
                className={view.stars !== null && view.stars >= n ? portalButton : portalQuiet}
              >
                {view.stars !== null && view.stars >= n ? '★' : '☆'}
              </button>
            ))}
          </form>
        )}
        {view.download === null ? null : (
          <a href={view.download} className={portalQuiet}>
            {t('portal.gallery.download')}
          </a>
        )}
        {view.print === null ? null : (
          <a href={view.print} className={portalQuiet}>
            {t('portal.print.order')}
          </a>
        )}
      </div>
      <nav aria-label={t('portal.gallery.photos')} className="flex flex-wrap gap-4">
        {view.previous === null ? null : (
          <a href={view.previous} className="text-base underline">
            {t('portal.gallery.previous')}
          </a>
        )}
        {view.next === null ? null : (
          <a href={view.next} className="text-base underline">
            {t('portal.gallery.next')}
          </a>
        )}
      </nav>
    </PortalPage>
  );
}

export function PortalZip({
  title,
  state,
  count,
  size,
  file,
  action,
  back,
  t,
}: {
  title: string;
  state: 'building' | 'ready' | 'failed' | 'none';
  count: number;
  size: string | null;
  file: string | null;
  action: string;
  back: string;
  t: SiteTranslate;
}): ReactNode {
  return (
    <PortalPage heading={title}>
      <p role="status" className={portalStatus}>
        {state === 'ready'
          ? t('portal.zip.ready', { count, size: size ?? '' })
          : state === 'failed'
            ? t('portal.zip.failed')
            : state === 'none'
              ? t('portal.zip.none')
              : t('portal.zip.building', { count })}
      </p>
      {state === 'ready' && file !== null ? (
        <p>
          <a href={file} className={portalButton}>
            {t('portal.zip.get')}
          </a>
        </p>
      ) : null}
      {state === 'failed' || state === 'none' ? (
        <form method="post" action={action}>
          <input type="hidden" name="do" value="zip" />
          <button type="submit" className={portalQuiet}>
            {t('portal.zip.again')}
          </button>
        </form>
      ) : null}
      <p className="text-base text-ink">
        <a href={back} className="underline">
          {t('portal.gallery.back')}
        </a>
      </p>
    </PortalPage>
  );
}

export function PortalClosed({
  title,
  day,
  studioName,
  t,
}: {
  title: string;
  day: string | null;
  studioName: string;
  t: SiteTranslate;
}): ReactNode {
  return (
    <PortalPage heading={title}>
      <p role="status" className={portalStatus}>
        {day === null
          ? t('portal.gallery.closedNow', { studio: studioName })
          : t('portal.gallery.closed', { day, studio: studioName })}
      </p>
    </PortalPage>
  );
}

/** An address of a gallery this viewer may not see, or that is not there: the same words for both. */
export function PortalNotFound({ t }: { t: SiteTranslate }): ReactNode {
  return (
    <PortalPage heading={t('portal.gallery.notFound')}>
      <p className="text-base text-ink">
        <a href="/_portal" className="underline">
          {t('portal.link.ask')}
        </a>
      </p>
    </PortalPage>
  );
}
