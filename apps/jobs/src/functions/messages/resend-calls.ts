/**
 * Every call the platform makes to Resend about a studio's sending domain
 * (ADR 0059), in one file: adding a domain, asking for it to be verified, and
 * reading it. The address and key come from the environment, never from a
 * studio; on this machine they are the stand-in's.
 */
import { z } from 'zod';

export interface MailProvider {
  baseUrl: string;
  apiKey: string;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
}

const domainAnswer = z.object({
  id: z.string().min(1).max(200),
  status: z.string().max(40),
  records: z
    .array(
      z.object({
        type: z.string().max(20),
        name: z.string().max(300),
        value: z.string().max(2000),
        status: z.string().max(40),
      }),
    )
    .max(20)
    .default([]),
});
export type DomainAnswer = z.infer<typeof domainAnswer>;

export class MailProviderRefused extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`The email provider refused the request (status ${String(status)}).`);
    this.name = 'MailProviderRefused';
    this.status = status;
  }
}

async function call(
  provider: MailProvider,
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
): Promise<unknown> {
  const response = await provider.fetch(`${provider.baseUrl}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${provider.apiKey}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new MailProviderRefused(response.status);
  return response.json();
}

/** Adds a domain: Resend answers with its id and the DNS records to set. */
export async function addDomain(provider: MailProvider, name: string): Promise<DomainAnswer> {
  return domainAnswer.parse(await call(provider, 'POST', '/domains', { name }));
}

/** Asks Resend to check the domain's records, then reads where it stands. */
export async function checkDomain(provider: MailProvider, id: string): Promise<DomainAnswer> {
  await call(provider, 'POST', `/domains/${encodeURIComponent(id)}/verify`);
  return domainAnswer.parse(await call(provider, 'GET', `/domains/${encodeURIComponent(id)}`));
}

/** Resend's word for a domain's state, in the three the platform keeps. */
export const domainStatus = (status: string): 'pending' | 'verified' | 'failed' =>
  status === 'verified' ? 'verified' : status === 'failed' ? 'failed' : 'pending';
