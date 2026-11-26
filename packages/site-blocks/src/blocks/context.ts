import type { MediaContext, PostLine } from '@studio/core/site';
import type { SiteLocale, SiteTranslate } from '../translator.ts';

/** The fields of a form, by the names the site's route reads them under. */
export interface FormFields {
  name: string;
  email: string;
  phone: string;
  company: string;
  preferredDate: string;
  message: string;
}

/**
 * What the forms on a page need to be sent (ADR 0045). Absent where nothing may
 * be sent, as in the editor's preview: a form is then drawn and sends nothing.
 */
export interface FormContext {
  /** The page's own address: a form posts back to it. */
  action: string;
  /** The moment the page was drawn, signed by the server. */
  stamp: string;
  /** The campaign tags of the page's address, sent along with the form. */
  campaign: Readonly<Record<string, string>>;
  /** The block whose form was just sent: it shows its thank-you instead. */
  sent?: string;
  /** A form handed back: its block, what was typed, and a code for each field that is wrong. */
  returned?: {
    block: string;
    values: Partial<Record<keyof FormFields, string>>;
    problems: Partial<Record<keyof FormFields, string>>;
  };
}

/** What a visitor typed into a booking, by the names the route reads them under. */
export type BookingValues = Partial<
  Record<'start' | 'name' | 'email' | 'phone' | 'message', string>
>;

/**
 * What a booking block needs (ADR 0047): the types and free times as they are
 * now, and what to post with a booking. Absent where nothing may be booked, as
 * in the editor's preview.
 */
export interface BookingContext {
  availability: {
    timeZone: string;
    types: readonly {
      key: string;
      name: string;
      description: string | null;
      durationMinutes: number;
      location: string | null;
      price: { amountMinor: number; currency: string } | null;
    }[];
    chosen: string | null;
    days: readonly { day: string; free: number }[];
    times: readonly { start: string; local: string }[];
  };
  /** The day chosen, on the studio's clock. */
  day?: string;
  action: string;
  stamp: string;
  campaign: Readonly<Record<string, string>>;
  /** The studio's terms, linked from the form when it has them. */
  termsPath?: string;
  /** The block whose booking was just made: it shows its thank-you. */
  booked?: { block: string };
  /** A booking handed back: taken by somebody else meanwhile, or with a field that is wrong. */
  refused?: {
    block: string;
    taken: boolean;
    values: BookingValues;
    problems: Partial<Record<'name' | 'email' | 'phone' | 'message', string>>;
  };
}

/** What a voucher order's fields hold, by the names the route reads them under. */
export type VoucherValues = Partial<
  Record<
    | 'amount'
    | 'buyerName'
    | 'buyerEmail'
    | 'recipientName'
    | 'recipientEmail'
    | 'message'
    | 'sendOn'
    | 'coupon',
    string
  >
>;

/**
 * What a voucher-shop block needs (ADR 0052): the products on sale as they are
 * now, the one chosen, and what to post with an order. Absent where nothing may
 * be bought, as in the editor's preview.
 */
export interface VoucherShopContext {
  products: readonly {
    key: string;
    kind: 'session' | 'value';
    name: string;
    description: string | null;
    currency: string;
    priceMinor: number | null;
    amounts: readonly number[] | null;
    validityMonths: number | null;
  }[];
  /** Whether the studio takes cards now: without it nothing is offered for sale. */
  payable: boolean;
  /** The product chosen, by its key. */
  chosen?: string;
  action: string;
  stamp: string;
  /** An order handed back: what was typed, and a code for each field that is wrong. */
  returned?: {
    block: string;
    values: VoucherValues;
    problems: Partial<Record<keyof VoucherValues, string>>;
  };
}

/** What every block is told about the page it is on. */
export interface BlockContext {
  /** The language of the page: for the site's own words and for writing prices. */
  locale: SiteLocale;
  t: SiteTranslate;
  /** The photographs the studio uploaded that this page shows, and where they are read from. */
  media: MediaContext;
  /** The blog posts a list of posts on this page shows, newest first. */
  posts: readonly PostLine[];
  forms?: FormContext;
  booking?: BookingContext;
  vouchers?: VoucherShopContext;
  /** Whether this block opens the page. Its pictures are then on screen at once and load first. */
  opensPage: boolean;
}
