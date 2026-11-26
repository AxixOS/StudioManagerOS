/**
 * A gallery in the portal (ADR 0054): the photographs, one photograph, the
 * ZIP, and the presses on them. The commands decide everything; this signs the
 * addresses of the pictures for the hour, and sends a download to an address
 * signed for five minutes. It never reads a file.
 */
import { commands } from '@studio/core';
import { gallerySizeKey, gallerySizesFor, type GallerySize } from '@studio/core/galleries';
import { isCommandError, type PortalActor } from '@studio/core/kernel';
import { galleryPath, photoPath } from '@studio/core/portal';
import {
  PortalClosed,
  PortalGallery,
  PortalNotFound,
  PortalPhoto,
  PortalZip,
  siteTranslator,
  type ShownPicture,
} from '@studio/site-blocks';
import { getKernel } from '@/server/kernel.ts';
import { getStorage } from '@/server/storage.ts';
import { back, field, page, type PortalAnswer, type PortalContext } from './portal-answer.tsx';
import { orderPrint, printFormPage } from './site-portal-prints.tsx';

const GALLERY = /^\/_portal\/g\/([a-f0-9]{32})(\/.*)?$/;
const PHOTO = /^\/p\/([a-f0-9]{32})(\/download|\/print)?$/;
/** Long enough to start a download, short enough that a copied address soon reads nothing. */
const DOWNLOAD_SECONDS = 300;

type View = Awaited<ReturnType<typeof viewOf>>;
type Photo = View['photos'][number];

async function viewOf(ref: string, actor: PortalActor) {
  const result = await getKernel().run(commands.gallery.portalView, { ref }, actor);
  if (result.status !== 'done') throw new Error('Reading a gallery must not need approval.');
  return result.output;
}

/** The signed addresses of a photograph: proofs for a watermarked gallery, clean sizes otherwise. */
async function pictureOf(photo: Photo, watermark: boolean, large: boolean): Promise<ShownPicture> {
  const kind = watermark ? 'proof' : 'show';
  const sizes = gallerySizesFor(photo.width).filter(
    (size): size is Extract<GallerySize, { kind: 'show' | 'proof' }> => size.kind === kind,
  );
  const chosen = large ? sizes : sizes.filter((size) => size.width <= 1600);
  const now = new Date();
  const signed = await Promise.all(
    chosen.map(async (size) => ({
      width: size.width,
      url: await getStorage().presignShow({
        bucket: 'originals',
        key: gallerySizeKey(photo.photo, photo.pipelineVersion, size),
        now,
      }),
    })),
  );
  const first = signed[0];
  return {
    src: large
      ? ((signed.find((each) => each.width >= 1600) ?? first)?.url ?? '')
      : (first?.url ?? ''),
    srcSet: signed.map((each) => `${each.url} ${String(each.width)}w`).join(', '),
    width: photo.width,
    height: photo.height,
    blur: photo.blur,
  };
}

const dayOf = (iso: string, locale: string): string =>
  new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(`${iso.slice(0, 10)}T00:00:00Z`),
  );

async function read(ref: string, actor: PortalActor): Promise<View | undefined> {
  try {
    return await viewOf(ref, actor);
  } catch (error) {
    if (isCommandError(error) && error.code === 'not_found') return undefined;
    throw error;
  }
}

/** Where a download lies, signed for five minutes, under the name it is saved as. */
async function signedDownload(key: string, name: string): Promise<string> {
  return getStorage().presignGet({
    bucket: 'originals',
    key,
    expiresInSeconds: DOWNLOAD_SECONDS,
    downloadAs: name,
  });
}

export async function galleryGet(
  url: URL,
  address: string,
  ctx: PortalContext,
  actor: PortalActor,
): Promise<PortalAnswer> {
  const t = siteTranslator(ctx.locale);
  const match = GALLERY.exec(address);
  const ref = match?.[1];
  const view = ref === undefined ? undefined : await read(ref, actor);
  if (ref === undefined || view === undefined) {
    return page(t('portal.gallery.notFound'), <PortalNotFound t={t} />, 404);
  }
  const lastDay = view.lastDay === null ? null : dayOf(view.lastDay, ctx.locale);
  if (!view.open) {
    return page(
      view.title,
      <PortalClosed title={view.title} day={lastDay} studioName={ctx.studioName} t={t} />,
    );
  }
  const rest = match?.[2] ?? '';
  const home = galleryPath(ref);

  if (rest === '/zip' || rest === '/zip/file') {
    const state = await getKernel().run(commands.gallery.zipState, { ref }, actor);
    if (state.status !== 'done') throw new Error('Reading a ZIP must not need approval.');
    const zip = state.output;
    if (rest === '/zip/file') {
      if (zip.key === null) return back(`${home}/zip`);
      return back(await signedDownload(zip.key, zip.name));
    }
    const size =
      zip.byteSize === null
        ? null
        : new Intl.NumberFormat(ctx.locale, {
            style: 'unit',
            unit: 'megabyte',
            maximumFractionDigits: 1,
          }).format(zip.byteSize / 1_000_000);
    return {
      ...page(
        view.title,
        <PortalZip
          title={view.title}
          state={zip.state}
          count={zip.photoCount}
          size={size}
          file={zip.state === 'ready' ? `${home}/zip/file` : null}
          action={home}
          back={home}
          t={t}
        />,
      ),
      ...(zip.state === 'building' ? { refresh: { seconds: 3, to: `${home}/zip` } } : {}),
    };
  }

  const photoMatch = PHOTO.exec(rest);
  if (photoMatch !== null) {
    const index = view.photos.findIndex((photo) => photo.photo === photoMatch[1]);
    const photo = view.photos[index];
    if (photo === undefined) return back(home);
    if (photoMatch[2] === '/print') return printFormPage(ref, photo.photo, ctx, actor);
    if (photoMatch[2] !== undefined) {
      const download = await getKernel().run(
        commands.gallery.download,
        { ref, photo: photo.photo },
        actor,
      );
      if (download.status !== 'done') throw new Error('A download must not need approval.');
      return back(await signedDownload(download.output.key, download.output.name));
    }
    const at = (n: number) => view.photos[n];
    const shop = await getKernel().run(commands.print.shop, { ref }, actor);
    const prints = shop.status === 'done' && shop.output.open;
    return page(
      view.title,
      <PortalPhoto
        action={home}
        t={t}
        view={{
          title: view.title,
          n: index + 1,
          total: view.photos.length,
          photo: photo.photo,
          picture: await pictureOf(photo, view.watermark, true),
          favourite: photo.favourite,
          stars: photo.stars,
          locked: view.submitted !== null,
          previous: at(index - 1) === undefined ? null : photoPath(ref, at(index - 1)?.photo ?? ''),
          next: at(index + 1) === undefined ? null : photoPath(ref, at(index + 1)?.photo ?? ''),
          back: `${home}#p-${photo.photo}`,
          download: view.downloads === 'none' ? null : `${photoPath(ref, photo.photo)}/download`,
          print: prints ? `${photoPath(ref, photo.photo)}/print` : null,
        }}
      />,
    );
  }
  if (rest !== '') return back(home);

  const problem = url.searchParams.get('problem');
  const guest = url.searchParams.get('guest');
  return page(
    view.title,
    <PortalGallery
      studioName={ctx.studioName}
      action={home}
      t={t}
      view={{
        title: view.title,
        lastDay,
        favourites: view.favourites,
        max: view.selectionMax,
        selecting: view.selecting,
        submitted:
          view.submitted === null
            ? null
            : { count: view.submitted.count, day: dayOf(view.submitted.at, ctx.locale) },
        problem: problem === 'none_picked' || problem === 'too_many' ? problem : null,
        downloads: view.downloads !== 'none',
        isClient: view.isClient,
        guests: view.guests,
        guestProblem: guest === 'invalid' || guest === 'too_many' ? guest : null,
        only: url.searchParams.get('only') === 'favourites',
        photos: await Promise.all(
          view.photos.map(async (photo) => ({
            photo: photo.photo,
            href: photoPath(ref, photo.photo),
            picture: await pictureOf(photo, view.watermark, false),
            favourite: photo.favourite,
          })),
        ),
      }}
    />,
  );
}

/** A press on a gallery. Each comes back to where it was made; a refusal says why in the address. */
export async function galleryPost(
  address: string,
  what: string,
  data: FormData,
  ctx: PortalContext,
  actor: PortalActor,
): Promise<PortalAnswer> {
  const match = GALLERY.exec(address);
  const ref = match?.[1];
  if (ref === undefined) return back(address);
  // Ordering a print posts to the print page of its photograph (ADR 0055).
  const printing = /^\/p\/([a-f0-9]{32})\/print$/.exec(match?.[2] ?? '')?.[1];
  if (what === 'print' && printing !== undefined)
    return orderPrint(ref, printing, data, ctx, actor);
  const home = galleryPath(ref);
  const kernel = getKernel();
  const photo = field(data, 'photo');
  try {
    switch (what) {
      case 'favourite': {
        await kernel.run(
          commands.gallery.pick,
          { ref, photo, favourite: data.get('favourite') === '1' },
          actor,
        );
        return back(data.get('back') === 'photo' ? photoPath(ref, photo) : `${home}#p-${photo}`);
      }
      case 'stars': {
        const stars = Number(data.get('stars'));
        await kernel.run(
          commands.gallery.pick,
          { ref, photo, stars: stars >= 1 && stars <= 5 ? stars : null },
          actor,
        );
        return back(photoPath(ref, photo));
      }
      case 'submit': {
        await kernel.run(commands.gallery.submitSelection, { ref }, actor);
        return back(home);
      }
      case 'zip': {
        await kernel.run(commands.gallery.requestZip, { ref }, actor);
        return back(`${home}/zip`);
      }
      case 'invite': {
        await kernel.run(commands.gallery.inviteGuest, { ref, email: field(data, 'email') }, actor);
        return back(`${home}#portal-guests`);
      }
      default:
        return back(home);
    }
  } catch (error) {
    if (!isCommandError(error)) throw error;
    if (what === 'submit' && (error.reason === 'none_picked' || error.reason === 'too_many')) {
      return back(`${home}?problem=${error.reason}`);
    }
    if (what === 'invite') {
      return back(
        `${home}?guest=${error.reason === 'too_many_guests' ? 'too_many' : 'invalid'}#portal-guests`,
      );
    }
    // Closed meanwhile, sent already, or not there: the page says what is true now.
    return back(home);
  }
}
