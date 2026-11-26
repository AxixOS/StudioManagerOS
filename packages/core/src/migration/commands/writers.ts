/**
 * Writes one mapped row of the old system (ADR 0062): the batch command maps
 * a row with `MAPPERS[kind]` and hands the answer here, inside its own
 * transaction. Earlier kinds' new ids are found by their old ones, so kinds go
 * in `KINDS` order. A writer records nothing of the migration itself.
 */
import type { Kind } from '../domain/map.ts';
import type {
  AppointmentNeeds,
  AppointmentValue,
  ClientNeeds,
  ClientValue,
  CouponNeeds,
  CouponValue,
  GalleryImageNeeds,
  GalleryImageValue,
  GalleryNeeds,
  GalleryValue,
  InvoiceNeeds,
  InvoiceValue,
  LeadNeeds,
  LeadValue,
  VoucherOrderValue,
  VoucherProductValue,
  VoucherSaleNeeds,
} from '../domain/map.ts';
import {
  writeGallery,
  writeGalleryImage,
  writePost,
  type PostWithOutline,
} from './writers-content.ts';
import { writeInvoice } from './writers-invoices.ts';
import { writeAppointment, writeClient, writeLead } from './writers-people.ts';
import type { WriteContext, Written } from './writers-shared.ts';
import { writeCoupon, writeVoucherProduct, writeVoucherSale } from './writers-vouchers.ts';

export type { PostWithOutline } from './writers-content.ts';
export type { WriteContext, Written } from './writers-shared.ts';

/**
 * Writes `value` and `needs`, exactly as `MAPPERS[kind]` answered them (a
 * post with the `outline` the jobs app added), and says which row it became.
 * `sourceId` is the old row's id, for a writer that reads the old row again later.
 */
export async function writeMapped(
  w: WriteContext,
  kind: Kind,
  value: unknown,
  needs: unknown,
  // Part of the batch command's call; no writer keeps it yet (the copy job reads the old row by it).
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  sourceId: string,
): Promise<Written> {
  // The batch command passes what this kind's mapper returned: the pairs below are its types.
  switch (kind) {
    case 'clients':
      return writeClient(w, value as ClientValue, needs as ClientNeeds);
    case 'leads':
      return writeLead(w, value as LeadValue, needs as LeadNeeds);
    case 'voucher-products':
      return writeVoucherProduct(w, value as VoucherProductValue);
    case 'coupons':
      return writeCoupon(w, value as CouponValue, needs as CouponNeeds);
    case 'voucher-sales':
      return writeVoucherSale(w, value as VoucherOrderValue, needs as VoucherSaleNeeds);
    case 'invoices':
      return writeInvoice(w, value as InvoiceValue, needs as InvoiceNeeds);
    case 'appointments':
      return writeAppointment(w, value as AppointmentValue, needs as AppointmentNeeds);
    case 'posts':
      return writePost(w, value as PostWithOutline);
    case 'galleries':
      return writeGallery(w, value as GalleryValue, needs as GalleryNeeds);
    case 'gallery-images':
      // The copy job finds the file again by the old row's id (`sourceId`): nothing to keep here.
      return writeGalleryImage(w, value as GalleryImageValue, needs as GalleryImageNeeds);
  }
}
