/**
 * A studio's export in the jobs app (ADR 0060): the rows the command loaded
 * are written as one JSON file under the key the command named, its size is
 * recorded, and a try after it was written writes nothing again.
 */
import { commands } from '@studio/core';
import type { Kernel } from '@studio/core/kernel';
import type { Storage } from '@studio/storage';
import { describe, expect, it } from 'vitest';
import { buildExport, EXPORT_FORMAT, giveUpExport } from '../src/functions/reports/export-build.ts';

const STUDIO = '01890000-0000-7000-8000-00000000000a';
const EXPORT = '01890000-0000-7000-8000-00000000000b';
const KEY = `exports/${STUDIO}/${EXPORT}.json`;

function harness(building: boolean) {
  const recorded: unknown[] = [];
  const stored: { key: string; body: Buffer; contentType: string; bucket: string }[] = [];
  const kernel = {
    run(command: unknown, input: unknown) {
      if (command === commands.studio.exportData) {
        return Promise.resolve({
          status: 'done',
          output: {
            key: KEY,
            building,
            data: building
              ? {
                  clients: [
                    { id: 'c1', last_name: 'Huber', created_at: new Date('2026-11-24T10:00:00Z') },
                  ],
                  documents: [{ id: 'd1', gross_minor: 18_000, big: 12n }],
                }
              : {},
          },
        });
      }
      if (command === commands.studio.exportReady) {
        recorded.push(input);
        return Promise.resolve({ status: 'done', output: { status: 'ready' } });
      }
      throw new Error('A command this job does not call.');
    },
  } as unknown as Kernel;
  const storage = {
    put(input: { key: string; body: Buffer; contentType: string; bucket: string }) {
      stored.push(input);
      return Promise.resolve();
    },
  } as unknown as Storage;
  return { c: { kernel, storage }, recorded, stored };
}

describe('writing out a studio', () => {
  it('writes every table as JSON under the key from ids, and records its size', async () => {
    const { c, recorded, stored } = harness(true);
    const now = new Date('2026-11-24T11:00:00Z');
    const result = await buildExport(c, STUDIO, EXPORT, now);
    expect(stored).toHaveLength(1);
    const [file] = stored;
    expect(file?.bucket).toBe('originals');
    expect(file?.key).toBe(KEY);
    expect(file?.contentType).toBe('application/json');
    const parsed = JSON.parse(file?.body.toString('utf8') ?? '') as Record<string, unknown>;
    expect(parsed).toEqual({
      format: EXPORT_FORMAT,
      studioId: STUDIO,
      writtenAt: '2026-11-24T11:00:00.000Z',
      tables: {
        clients: [{ id: 'c1', last_name: 'Huber', created_at: '2026-11-24T10:00:00.000Z' }],
        documents: [{ id: 'd1', gross_minor: 18_000, big: '12' }],
      },
    });
    expect(recorded).toEqual([
      { exportId: EXPORT, outcome: 'ready', byteSize: file?.body.byteLength },
    ]);
    expect(result).toEqual({ outcome: 'ready', byteSize: file?.body.byteLength });
  });

  it('writes nothing again once it was written', async () => {
    const { c, recorded, stored } = harness(false);
    expect(await buildExport(c, STUDIO, EXPORT)).toEqual({
      outcome: 'done-before',
      byteSize: 0,
    });
    expect(stored).toEqual([]);
    expect(recorded).toEqual([]);
  });

  it('says so when every try failed', async () => {
    const { c, recorded } = harness(true);
    await giveUpExport(c, STUDIO, EXPORT);
    expect(recorded).toEqual([{ exportId: EXPORT, outcome: 'failed', byteSize: null }]);
  });
});
