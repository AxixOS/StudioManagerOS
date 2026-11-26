/**
 * A stand-in for Resend's domain API on `resend.localhost:<port>` (ADR 0059):
 * adding a domain answers with the DNS records to set, asking for it to be
 * verified is remembered, and the next read of the domain says it is verified.
 * Only the local key is accepted. No test and no run on this machine ever
 * reaches Resend.
 */
import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

interface Domain {
  id: string;
  name: string;
  verifyAsked: boolean;
}

const json = (response: ServerResponse, status: number, body: unknown): void => {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
};

const recordsOf = (domain: Domain, status: string) => [
  {
    record: 'SPF',
    type: 'MX',
    name: `send.${domain.name}`,
    value: 'feedback-smtp.example.amazonses.com',
    status,
  },
  {
    record: 'SPF',
    type: 'TXT',
    name: `send.${domain.name}`,
    value: 'v=spf1 include:amazonses.com ~all',
    status,
  },
  {
    record: 'DKIM',
    type: 'TXT',
    name: `resend._domainkey.${domain.name}`,
    value: 'p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQ',
    status,
  },
];

const answerOf = (domain: Domain) => {
  const status = domain.verifyAsked ? 'verified' : 'not_started';
  return { id: domain.id, name: domain.name, status, records: recordsOf(domain, status) };
};

export function createResendStandIn(): {
  answer(request: IncomingMessage, response: ServerResponse): void;
} {
  const domains = new Map<string, Domain>();
  return {
    answer(request, response) {
      if (request.headers.authorization === undefined) {
        json(response, 401, { name: 'missing_api_key' });
        return;
      }
      const path = new URL(request.url ?? '/', 'http://resend.localhost').pathname;
      let body = '';
      request.on('data', (chunk: Buffer) => {
        body += chunk.toString('utf8');
      });
      request.on('end', () => {
        if (request.method === 'POST' && path === '/domains') {
          const { name } = JSON.parse(body === '' ? '{}' : body) as { name?: string };
          if (typeof name !== 'string' || name === '') {
            json(response, 422, { name: 'validation_error' });
            return;
          }
          const existing = [...domains.values()].find((domain) => domain.name === name);
          if (existing !== undefined) {
            json(response, 409, { name: 'domain_exists' });
            return;
          }
          const domain = { id: `dom_${randomBytes(8).toString('hex')}`, name, verifyAsked: false };
          domains.set(domain.id, domain);
          json(response, 201, answerOf(domain));
          return;
        }
        const verify = /^\/domains\/(dom_[a-f0-9]{16})\/verify$/.exec(path)?.[1];
        if (request.method === 'POST' && verify !== undefined) {
          const domain = domains.get(verify);
          if (domain === undefined) {
            json(response, 404, { name: 'not_found' });
            return;
          }
          domain.verifyAsked = true;
          json(response, 200, { object: 'domain', id: domain.id });
          return;
        }
        const read = /^\/domains\/(dom_[a-f0-9]{16})$/.exec(path)?.[1];
        if (request.method === 'GET' && read !== undefined) {
          const domain = domains.get(read);
          if (domain === undefined) json(response, 404, { name: 'not_found' });
          else json(response, 200, answerOf(domain));
          return;
        }
        json(response, 404, { name: 'not_found' });
      });
    },
  };
}
