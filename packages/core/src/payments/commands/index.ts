/** The payment commands (ADR 0051), grouped as the registry names them. */
import {
  paymentsAccount,
  paymentsCheck,
  paymentsConnect,
  paymentsRecordAccount,
  paymentsRecordFailure,
  paymentsStatus,
  paymentsTakeLink,
} from './account.ts';
import {
  checkoutLoad,
  checkoutRecordFailure,
  checkoutRecordSession,
  checkoutsToReconcile,
} from './checkout.ts';
import { stripeProcessEvent, stripeRecordEvent } from './events.ts';
import {
  documentMarkShared,
  documentSend,
  documentShareLink,
  documentShareMail,
  paymentMarkReceipted,
  paymentReceipt,
  paymentsDisableReceipts,
  paymentsEnableReceipts,
} from './mail.ts';
import { invoiceCheckout, invoiceShared } from './public.ts';
import { paymentRefund, refundLoad, refundRecordFailure } from './refunds.ts';

export const PAYMENT_COMMANDS = {
  payments: {
    status: paymentsStatus,
    connect: paymentsConnect,
    takeLink: paymentsTakeLink,
    check: paymentsCheck,
    account: paymentsAccount,
    recordAccount: paymentsRecordAccount,
    recordFailure: paymentsRecordFailure,
    enableReceipts: paymentsEnableReceipts,
    disableReceipts: paymentsDisableReceipts,
  },
  checkout: {
    load: checkoutLoad,
    recordSession: checkoutRecordSession,
    recordFailure: checkoutRecordFailure,
    toReconcile: checkoutsToReconcile,
  },
  stripe: { recordEvent: stripeRecordEvent, processEvent: stripeProcessEvent },
  invoice: { shared: invoiceShared, checkout: invoiceCheckout },
  refund: { load: refundLoad, recordFailure: refundRecordFailure },
  /** Joined to `payment`: a refund and a receipt are about a payment. */
  payment: { refund: paymentRefund, receipt: paymentReceipt, markReceipted: paymentMarkReceipted },
  /** Joined to `document`: sending an invoice to its client. */
  document: {
    send: documentSend,
    shareMail: documentShareMail,
    shareLink: documentShareLink,
    markShared: documentMarkShared,
  },
} as const;
