/** The portal and gallery commands (ADRs 0053, 0054), grouped as the registry names them. */
import { portalHome } from '../../portal/commands/home.ts';
import { portalKeepLink, portalLinkMail } from '../../portal/commands/jobs.ts';
import {
  portalOpenLink,
  portalRequestLink,
  portalSession,
  portalSignIn,
  portalSignOut,
} from '../../portal/commands/sign-in.ts';
import { galleryCreate, galleryList, galleryRemove, galleryUpdate, galleryView } from './admin.ts';
import { galleryDownload, galleryRequestZip, galleryZipState } from './downloads.ts';
import {
  galleryDue,
  galleryRemind,
  gallerySelectionNotice,
  galleryZipDone,
  galleryZipErased,
  galleryZipJob,
} from './jobs.ts';
import {
  galleryInviteGuest,
  galleryPick,
  galleryPortalView,
  gallerySubmitSelection,
} from './portal.ts';
import {
  galleryAddGuest,
  galleryBeginUpload,
  galleryRemoveViewer,
  galleryReopenSelection,
  gallerySend,
} from './send.ts';

export const GALLERY_COMMANDS = {
  portal: {
    requestLink: portalRequestLink,
    openLink: portalOpenLink,
    signIn: portalSignIn,
    session: portalSession,
    signOut: portalSignOut,
    home: portalHome,
    linkMail: portalLinkMail,
    keepLink: portalKeepLink,
  },
  gallery: {
    list: galleryList,
    create: galleryCreate,
    view: galleryView,
    update: galleryUpdate,
    remove: galleryRemove,
    beginUpload: galleryBeginUpload,
    addGuest: galleryAddGuest,
    removeViewer: galleryRemoveViewer,
    reopenSelection: galleryReopenSelection,
    send: gallerySend,
    portalView: galleryPortalView,
    pick: galleryPick,
    submitSelection: gallerySubmitSelection,
    inviteGuest: galleryInviteGuest,
    download: galleryDownload,
    zipState: galleryZipState,
    requestZip: galleryRequestZip,
    zipJob: galleryZipJob,
    zipDone: galleryZipDone,
    selectionNotice: gallerySelectionNotice,
    due: galleryDue,
    remind: galleryRemind,
    zipErased: galleryZipErased,
  },
} as const;
