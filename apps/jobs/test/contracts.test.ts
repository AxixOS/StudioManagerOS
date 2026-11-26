/**
 * An executed contract in the jobs app (ADR 0058): printed once, kept with its
 * SHA-256, and the very file that is kept is what the client is sent. A retry
 * after the PDF was kept prints nothing and sends the kept file; a kept file
 * that is not the one recorded is sent to nobody.
 */
import { createHash } from 'node:crypto';
import { commands } from '@studio/core';
import type { Kernel } from '@studio/core/kernel';
import type { EmailMessage, EmailTransport } from '@studio/email';
import type { Storage } from '@studio/storage';
import { describe, expect, it } from 'vitest';
import { contractHtml, executeContract } from '../src/functions/contracts/contract-jobs.ts';

const STUDIO = '01890000-0000-7000-8000-00000000000a';
const CONTRACT = '01890000-0000-7000-8000-00000000000d';
const APPROVAL = '01890000-0000-7000-8000-00000000000e';
const HASH = 'a'.repeat(64);
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

const letter = (file: { sha256: string; sizeBytes: number } | null) => ({
  title: 'Photography contract',
  locale: 'en',
  timeZone: 'Europe/London',
  studioName: 'Harbour Light Studio (demo)',
  client: { name: 'Eva Huber', email: 'eva@example.org' },
  blocks: [{ kind: 'paragraph', text: 'Eva Huber pays <b>€480.00</b>.' }],
  contentHash: HASH,
  sentAt: '2026-11-24T10:00:00.000Z',
  executedAt: '2026-11-25T09:30:00.000Z',
  signatures: [
    {
      party: 'client',
      signerName: 'Eva Huber',
      method: 'typed',
      mark: 'Eva Huber',
      consent: 'I have read this contract and sign it electronically.',
      contentHash: HASH,
      signedAt: '2026-11-24T18:00:00.000Z',
      ipAddress: '192.0.2.10',
      userAgent: 'Test browser',
    },
  ],
  storageKey: `contracts/${STUDIO}/${CONTRACT}.pdf`,
  sendApprovalId: APPROVAL,
  file,
});

function harness(file: { sha256: string; sizeBytes: number } | null, stored?: Buffer) {
  const recorded: unknown[] = [];
  const kernel = {
    run(command: unknown, input: unknown) {
      if (command === commands.contract.letter) {
        return Promise.resolve({ status: 'done', output: letter(file) });
      }
      if (command === commands.contract.recordFile) {
        recorded.push(input);
        return Promise.resolve({ status: 'done', output: { kept: true } });
      }
      throw new Error('A command this job does not call.');
    },
  } as unknown as Kernel;
  const objects = new Map<string, Buffer>(
    stored === undefined ? [] : [[letter(file).storageKey, stored]],
  );
  const storage = {
    put({ key, body }: { key: string; body: Buffer }) {
      objects.set(key, body);
      return Promise.resolve();
    },
    get(_bucket: string, key: string) {
      return Promise.resolve(objects.get(key));
    },
  } as unknown as Storage;
  let printed = 0;
  const printPdf = (html: string) => {
    printed += 1;
    return Promise.resolve(Buffer.from(`%PDF ${html.length}`));
  };
  const sent: EmailMessage[] = [];
  const transport = {
    kind: 'mailpit',
    send(message: EmailMessage) {
      sent.push(message);
      return Promise.resolve({ id: 'm' });
    },
  } as unknown as EmailTransport;
  const sender = { name: 'StudioManagerOS', address: 'no-reply@example.org' };
  return {
    deps: { kernel, storage, printPdf, transport, sender },
    recorded,
    objects,
    sent,
    printed: () => printed,
  };
}

describe('an executed contract', () => {
  it('is printed, kept with its hash, and that same file is sent to the client once', async () => {
    const run = harness(null);
    const done = await executeContract(run.deps, STUDIO, CONTRACT);
    const kept = run.objects.get(`contracts/${STUDIO}/${CONTRACT}.pdf`);
    expect(kept).toBeDefined();
    expect(run.printed()).toBe(1);
    expect(done).toEqual({ outcome: 'sent', sha256: sha256(kept ?? Buffer.alloc(0)) });
    expect(run.recorded).toEqual([
      { contractId: CONTRACT, sha256: done.sha256, sizeBytes: kept?.byteLength },
    ]);
    const [mail] = run.sent;
    expect(mail?.to).toBe('eva@example.org');
    expect(mail?.idempotencyKey).toBe(`contract:${CONTRACT}:executed:${APPROVAL}`);
    expect(mail?.text).toContain(HASH);
    expect(sha256(mail?.attachments?.[0]?.content as Buffer)).toBe(done.sha256);
  });

  it('once kept, is not printed again, and the kept file is what goes out', async () => {
    const kept = Buffer.from('%PDF kept');
    const run = harness({ sha256: sha256(kept), sizeBytes: kept.byteLength }, kept);
    await executeContract(run.deps, STUDIO, CONTRACT);
    expect(run.printed()).toBe(0);
    expect(run.recorded).toEqual([]);
    expect(run.sent[0]?.attachments?.[0]?.content).toEqual(kept);
  });

  it('whose kept file is not the one recorded is sent to nobody', async () => {
    const run = harness({ sha256: 'b'.repeat(64), sizeBytes: 9 }, Buffer.from('%PDF other'));
    await expect(executeContract(run.deps, STUDIO, CONTRACT)).rejects.toThrow(
      /not the one recorded/,
    );
    expect(run.sent).toEqual([]);
  });

  it('prints what it says as words, never as markup', () => {
    const facts = letter(null);
    const html = contractHtml({
      ...facts,
      locale: 'en',
      blocks: [{ kind: 'paragraph', text: facts.blocks[0]?.text ?? '' }],
      signatures: facts.signatures.map((signature) => ({
        ...signature,
        party: 'client' as const,
        method: 'typed' as const,
      })),
    });
    expect(html).toContain('&lt;b&gt;€480.00&lt;/b&gt;');
    expect(html).toContain('Audit trail');
    expect(html).toContain('192.0.2.10');
  });
});
