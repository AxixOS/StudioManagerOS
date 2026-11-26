/** The print shop's commands (ADR 0055), grouped as the registry names them. */
import {
  printConnect,
  printOrders,
  printProductAdd,
  printProductUpdate,
  printRetryPlacing,
  printSettingsSave,
  printShopAdmin,
} from './admin.ts';
import {
  printAccountJob,
  printClaim,
  printOpen,
  printPriceJob,
  printProcessEvent,
  printRecordAccount,
  printRecordBuild,
  printRecordEvent,
  printRecordLabPrice,
  printRecordPlacing,
  printRecordStatus,
  printEventSecret,
} from './jobs.ts';
import { printOrder, printOrderView, printShop } from './portal.ts';

export const PRINT_COMMANDS = {
  print: {
    shopAdmin: printShopAdmin,
    connect: printConnect,
    productAdd: printProductAdd,
    productUpdate: printProductUpdate,
    settingsSave: printSettingsSave,
    orders: printOrders,
    retryPlacing: printRetryPlacing,
    accountJob: printAccountJob,
    recordAccount: printRecordAccount,
    priceJob: printPriceJob,
    recordLabPrice: printRecordLabPrice,
    claim: printClaim,
    recordBuild: printRecordBuild,
    recordPlacing: printRecordPlacing,
    eventSecret: printEventSecret,
    recordEvent: printRecordEvent,
    processEvent: printProcessEvent,
    open: printOpen,
    recordStatus: printRecordStatus,
    shop: printShop,
    order: printOrder,
    orderView: printOrderView,
  },
} as const;
