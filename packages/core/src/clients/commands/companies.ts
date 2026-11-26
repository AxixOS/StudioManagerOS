/**
 * The firms a studio works for (ADR 0046). A company has several clients;
 * removing it is marked and can be undone, and its people stay clients.
 */
import { queries } from '@studio/db';
import { z } from 'zod';
import { CommandError, defineCommand } from '../../kernel/index.ts';
import { clientDto, companyDto, companyInput, toClientDtos, toCompanyDto } from './dto.ts';

const companyLine = companyDto.extend({ people: z.int() });

function found(company: queries.clients.Company | undefined): queries.clients.Company {
  if (company === undefined) throw new CommandError('not_found', 'company');
  return company;
}

export const companyList = defineCommand({
  name: 'company.list',
  summary:
    'List the companies the studio works for, each with how many of its clients belong to it.',
  input: z.strictObject({}),
  output: z.strictObject({ companies: z.array(companyLine) }),
  permission: 'clients:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx) {
    const companies = await queries.clients.listCompanies(ctx.tx);
    return {
      companies: companies.map((company) => ({ ...toCompanyDto(company), people: company.people })),
    };
  },
});

export const companyGet = defineCommand({
  name: 'company.get',
  summary: 'Show one company and the clients who belong to it.',
  input: z.strictObject({ companyId: z.uuid() }),
  output: z.strictObject({ company: companyDto, people: z.array(clientDto) }),
  permission: 'clients:read',
  effect: 'read',
  exposure: { assistant: 'read', mcpStudio: 'read' },
  async handler(ctx, { companyId }) {
    const company = found(await queries.clients.findCompany(ctx.tx, companyId));
    const people = await queries.clients.listClients(ctx.tx, { companyId, limit: 500 });
    return { company: toCompanyDto(company), people: await toClientDtos(ctx.tx, people) };
  },
});

export const companyAdd = defineCommand({
  name: 'company.add',
  summary: 'Add a company the studio works for.',
  input: companyInput,
  output: companyDto,
  permission: 'clients:edit',
  effect: 'write',
  async handler(ctx, input) {
    const company = await queries.clients.insertCompany(ctx.tx, {
      studioId: ctx.studioId,
      ...input,
      now: ctx.now,
    });
    ctx.entity('company', company.id);
    return toCompanyDto(company);
  },
});

export const companyUpdate = defineCommand({
  name: 'company.update',
  summary:
    'Change what the studio knows about a company: its name, VAT id, contact details or address.',
  input: companyInput.extend({ companyId: z.uuid() }),
  output: companyDto,
  permission: 'clients:edit',
  effect: 'write',
  async handler(ctx, { companyId, ...change }) {
    const company = found(await queries.clients.updateCompany(ctx.tx, companyId, change, ctx.now));
    ctx.entity('company', company.id);
    return toCompanyDto(company);
  },
});

export const companyRemove = defineCommand({
  name: 'company.remove',
  summary: 'Take a company out of the list. Its people stay clients, and it can be put back.',
  input: z.strictObject({ companyId: z.uuid() }),
  output: companyDto,
  permission: 'clients:edit',
  effect: 'write',
  async handler(ctx, { companyId }) {
    const company = found(
      await queries.clients.setCompanyRemoved(ctx.tx, companyId, true, ctx.now),
    );
    ctx.entity('company', company.id);
    return toCompanyDto(company);
  },
});

export const companyRestore = defineCommand({
  name: 'company.restore',
  summary: 'Put a removed company back in the list.',
  input: z.strictObject({ companyId: z.uuid() }),
  output: companyDto,
  permission: 'clients:edit',
  effect: 'write',
  async handler(ctx, { companyId }) {
    const company = found(
      await queries.clients.setCompanyRemoved(ctx.tx, companyId, false, ctx.now),
    );
    ctx.entity('company', company.id);
    return toCompanyDto(company);
  },
});
