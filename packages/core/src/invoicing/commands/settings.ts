/**
 * How a studio invoices (ADR 0050): the country it is taxed in, whether it is
 * a small business, whether its prices include VAT, how long a client has to
 * pay, and where. And payment reminders: switching them on is itself a
 * proposal a person approves, a standing approval every reminder names
 * (ADR 0020).
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { storedLegalProfile } from '../../site/commands/legal.ts';
import { bicIsValid, ibanIsValid, ibanKey } from '../domain/iban.ts';
import { TAX_WORDING } from '../domain/notes.ts';
import { standardRate, TAX_COUNTRIES, TAX_RATES, type TaxCountry } from '../domain/tax.ts';

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, 'too_long')
    .transform((value) => (value === '' ? null : value))
    .nullable();

export const settingsInput = z.strictObject({
  country: z.enum(TAX_COUNTRIES as [TaxCountry, ...TaxCountry[]]),
  taxMode: z.enum(['standard', 'small_business']),
  pricesIncludeTax: z.boolean(),
  paymentTermsDays: z.int().min(0, 'too_small').max(120, 'too_big'),
  accountHolder: optionalText(140),
  iban: optionalText(42),
  bic: optionalText(11),
});

export const settingsDto = z.strictObject({
  country: z.string(),
  taxMode: z.enum(['standard', 'small_business']),
  pricesIncludeTax: z.boolean(),
  paymentTermsDays: z.int(),
  accountHolder: z.string().nullable(),
  iban: z.string().nullable(),
  bic: z.string().nullable(),
  /** The rates a line may have, the standard one first. */
  rates: z.array(z.int()),
  remindersOn: z.boolean(),
});
export type InvoiceSettingsDto = z.infer<typeof settingsDto>;

/** A studio that has set nothing yet invoices as a standard Austrian business, prices with VAT. */
export const DEFAULT_SETTINGS = {
  country: 'AT',
  taxMode: 'standard',
  pricesIncludeTax: true,
  paymentTermsDays: 14,
  accountHolder: null,
  iban: null,
  bic: null,
} as const;

export function settingsOf(row: queries.invoicing.InvoiceSettings | undefined): InvoiceSettingsDto {
  const country = (row?.country ?? DEFAULT_SETTINGS.country) as TaxCountry;
  return {
    country,
    taxMode: row?.taxMode ?? DEFAULT_SETTINGS.taxMode,
    pricesIncludeTax: row?.pricesIncludeTax ?? DEFAULT_SETTINGS.pricesIncludeTax,
    paymentTermsDays: row?.paymentTermsDays ?? DEFAULT_SETTINGS.paymentTermsDays,
    accountHolder: row?.accountHolder ?? null,
    iban: row?.iban ?? null,
    bic: row?.bic ?? null,
    rates: [...TAX_RATES[country]],
    remindersOn: row?.remindersApprovalId != null,
  };
}

export const invoicingSettings = defineCommand({
  name: 'invoicing.settings',
  summary:
    'Read how the studio invoices: country, tax mode, prices with or without VAT, payment terms and account.',
  input: z.strictObject({}),
  output: z.strictObject({
    settings: settingsDto,
    standardRate: z.int(),
    /** The notes where no VAT is charged are a draft until the adviser has checked them. */
    wording: z.strictObject({ edition: z.int(), status: z.enum(['draft', 'reviewed']) }),
  }),
  permission: 'invoicing:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx) {
    const settings = settingsOf(await queries.invoicing.findInvoiceSettings(ctx.tx));
    return {
      settings,
      standardRate: standardRate(settings.country as TaxCountry),
      wording: { ...TAX_WORDING },
    };
  },
});

export const invoicingSetSettings = defineCommand({
  name: 'invoicing.set-settings',
  summary: 'Change how the studio invoices. Issued documents keep what they said.',
  input: settingsInput,
  output: z.strictObject({ settings: settingsDto }),
  permission: 'invoicing:settings',
  effect: 'write',
  category: 'business',
  async handler(ctx, input) {
    const problems: { path: string; code: string }[] = [];
    if (input.iban !== null && !ibanIsValid(input.iban)) {
      problems.push({ path: 'iban', code: 'iban_invalid' });
    }
    if (input.bic !== null && !bicIsValid(input.bic))
      problems.push({ path: 'bic', code: 'bic_invalid' });
    if ((input.iban === null) !== (input.accountHolder === null)) {
      problems.push({
        path: input.iban === null ? 'iban' : 'accountHolder',
        code: 'account_incomplete',
      });
    }
    // A studio registered for VAT charges it (Matt, 19 Nov 2026): the small-business mode is for a
    // studio without a VAT number.
    if (
      input.taxMode === 'small_business' &&
      storedLegalProfile(await queries.site.findSiteSettings(ctx.tx))?.vatId != null
    ) {
      problems.push({ path: 'taxMode', code: 'small_business_has_vat_id' });
    }
    if (problems.length > 0) throw new CommandError('invalid_input', 'invoice_settings', problems);
    const saved = await queries.invoicing.saveInvoiceSettings(
      ctx.tx,
      ctx.studioId,
      {
        ...input,
        iban: input.iban === null ? null : ibanKey(input.iban),
        bic: input.bic === null ? null : input.bic.replace(/\s+/g, '').toUpperCase(),
      },
      ctx.now,
    );
    ctx.entity('invoice-settings', saved.id);
    return { settings: settingsOf(saved) };
  },
});

export const invoicingEnableReminders = defineCommand({
  name: 'invoicing.enable-reminders',
  summary:
    'Switch payment reminders on: from then on the jobs app emails clients about unpaid invoices, three days before they are due, on the day, and a week and two after.',
  input: z.strictObject({}),
  output: z.strictObject({ remindersOn: z.literal(true) }),
  permission: 'invoicing:settings',
  // It lets a job write to clients without asking each time: a person approves it once.
  effect: 'send',
  preview() {
    return Promise.resolve({ facts: [{ key: 'stages', value: '-3, 0, 7, 14' }] });
  },
  async handler(ctx) {
    if (ctx.approvalId === null) throw new CommandError('forbidden', 'needs_approval');
    if (!(await queries.invoicing.setReminderApproval(ctx.tx, ctx.approvalId, ctx.now))) {
      // No settings row yet: write the defaults, then switch on.
      await queries.invoicing.saveInvoiceSettings(ctx.tx, ctx.studioId, DEFAULT_SETTINGS, ctx.now);
      await queries.invoicing.setReminderApproval(ctx.tx, ctx.approvalId, ctx.now);
    }
    return { remindersOn: true as const };
  },
});

export const invoicingDisableReminders = defineCommand({
  name: 'invoicing.disable-reminders',
  summary:
    'Switch payment reminders off. Nothing more is sent; switching them on again needs approval.',
  input: z.strictObject({}),
  output: z.strictObject({ remindersOn: z.literal(false) }),
  permission: 'invoicing:settings',
  effect: 'write',
  async handler(ctx) {
    await queries.invoicing.setReminderApproval(ctx.tx, null, ctx.now);
    return { remindersOn: false as const };
  },
});
