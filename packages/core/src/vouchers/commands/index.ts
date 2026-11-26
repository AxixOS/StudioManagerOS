/** The voucher and coupon commands (ADR 0052), grouped as the registry names them. */
import { couponAdd, couponList, couponUpdate } from './coupons.ts';
import { voucherIssue, voucherLetter, voucherMarkSent } from './jobs.ts';
import {
  voucherProductAdd,
  voucherProductList,
  voucherProductRemove,
  voucherProductUpdate,
} from './products.ts';
import { voucherOrder, voucherOrderState, voucherShop } from './public.ts';
import { voucherFind, voucherList, voucherRedeem, voucherRefund } from './redeem.ts';

export const VOUCHER_COMMANDS = {
  voucherProduct: {
    list: voucherProductList,
    add: voucherProductAdd,
    update: voucherProductUpdate,
    remove: voucherProductRemove,
  },
  coupon: { list: couponList, add: couponAdd, update: couponUpdate },
  voucher: {
    shop: voucherShop,
    order: voucherOrder,
    orderState: voucherOrderState,
    issue: voucherIssue,
    letter: voucherLetter,
    markSent: voucherMarkSent,
    find: voucherFind,
    redeem: voucherRedeem,
    list: voucherList,
    refund: voucherRefund,
  },
} as const;
