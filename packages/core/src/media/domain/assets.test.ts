import { describe, expect, it } from 'vitest';
import {
  MAX_UPLOAD_BYTES,
  MULTIPART_FROM_BYTES,
  originalKey,
  PART_BYTES,
  partCountFor,
  partsAreComplete,
  partSizeFor,
  pictureOf,
  uploadSchema,
  variantPath,
  widthsFor,
} from './assets.ts';

const MIB = 1024 * 1024;
const codesOf = (input: unknown): string[] => {
  const parsed = uploadSchema.safeParse(input);
  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.message);
};
const upload = { fileName: 'window.jpg', contentType: 'image/jpeg', byteSize: 2 * MIB };

describe('what may be uploaded', () => {
  it('accepts a photograph in a format every browser can read', () => {
    for (const contentType of ['image/jpeg', 'image/png', 'image/webp']) {
      expect(codesOf({ ...upload, contentType })).toEqual([]);
    }
  });

  it('refuses anything else by its announced type', () => {
    for (const contentType of ['image/svg+xml', 'text/html', 'application/pdf', 'image/gif', '']) {
      expect(codesOf({ ...upload, contentType })).toEqual(['type_not_supported']);
    }
  });

  it('refuses an empty file and one that is too large', () => {
    expect(codesOf({ ...upload, byteSize: 0 })).toEqual(['file_empty']);
    expect(codesOf({ ...upload, byteSize: MAX_UPLOAD_BYTES })).toEqual([]);
    expect(codesOf({ ...upload, byteSize: MAX_UPLOAD_BYTES + 1 })).toEqual(['file_too_large']);
    expect(codesOf({ ...upload, byteSize: 1.5 })).not.toEqual([]);
  });

  it('keeps a file name for showing, and refuses one with control characters', () => {
    expect(
      uploadSchema.parse({ ...upload, fileName: '  Mara & Lukas (final).JPG ' }).fileName,
    ).toBe('Mara & Lukas (final).JPG');
    expect(codesOf({ ...upload, fileName: 'a\u0000b.jpg' })).toEqual(['file_name_invalid']);
    expect(codesOf({ ...upload, fileName: '   ' })).toEqual(['file_name_missing']);
    expect(codesOf({ ...upload, fileName: 'x'.repeat(256) })).toEqual(['file_name_too_long']);
  });

  it('refuses a field nobody asked for', () => {
    expect(codesOf({ ...upload, key: 'studios/other/assets/x/original' })).not.toEqual([]);
  });
});

describe('how a file is sent', () => {
  it('sends a usual photograph in one piece', () => {
    expect(partSizeFor(5 * MIB)).toBeNull();
    expect(partSizeFor(MULTIPART_FROM_BYTES - 1)).toBeNull();
    expect(partCountFor(5 * MIB)).toBe(1);
  });

  it('cuts a large one into parts no smaller than the store allows', () => {
    expect(partSizeFor(MULTIPART_FROM_BYTES)).toBe(PART_BYTES);
    expect(PART_BYTES).toBeGreaterThanOrEqual(5 * MIB);
    expect(partCountFor(MULTIPART_FROM_BYTES)).toBe(2);
    expect(partCountFor(MULTIPART_FROM_BYTES + 1)).toBe(3);
    expect(partCountFor(MAX_UPLOAD_BYTES)).toBe(13);
  });

  it('knows a complete list of parts from one with a gap, a repeat or an extra', () => {
    const size = 20 * MIB;
    const part = (number: number) => ({ number, etag: `"${number}"` });
    expect(partsAreComplete(size, [part(1), part(2), part(3)])).toBe(true);
    expect(partsAreComplete(size, [part(1), part(3)])).toBe(false);
    expect(partsAreComplete(size, [part(1), part(1), part(3)])).toBe(false);
    expect(partsAreComplete(size, [part(2), part(1), part(3)])).toBe(false);
    expect(partsAreComplete(size, [part(1), part(2), part(3), part(4)])).toBe(false);
  });
});

describe('where a file lies', () => {
  it('names the original by ids, never by the file’s name', () => {
    expect(originalKey('studio-id', 'asset-id')).toBe('studios/studio-id/assets/asset-id/original');
  });

  it('names each size under the public name and the edition of the pipeline', () => {
    expect(variantPath('a'.repeat(32), 1, 960, 'avif')).toBe(`${'a'.repeat(32)}/1/960.avif`);
  });
});

describe('which sizes are made of a picture', () => {
  it('makes every standard width of a large picture', () => {
    expect(widthsFor(6000)).toEqual([480, 960, 1600, 2400]);
    expect(widthsFor(2400)).toEqual([480, 960, 1600, 2400]);
  });

  it('never makes a picture larger than it is, and keeps its own width as the largest', () => {
    expect(widthsFor(2000)).toEqual([480, 960, 1600, 2000]);
    expect(widthsFor(960)).toEqual([480, 960]);
    expect(widthsFor(700)).toEqual([480, 700]);
    expect(widthsFor(300)).toEqual([300]);
  });
});

describe('what a page is told about a picture', () => {
  const ready = {
    publicId: 'b'.repeat(32),
    width: 2400,
    height: 1600,
    blur: 'data:image/webp;base64,AAAA',
    pipelineVersion: 1,
    variants: [
      { format: 'avif', width: 960, height: 640, byteSize: 30_000 },
      { format: 'webp', width: 960, height: 640, byteSize: 45_000 },
    ],
  };

  it('gets its shape, its stand-in and where each size is, and nothing else', () => {
    expect(pictureOf(ready)).toEqual({
      width: 2400,
      height: 1600,
      blur: 'data:image/webp;base64,AAAA',
      variants: [
        { format: 'avif', width: 960, path: `${'b'.repeat(32)}/1/960.avif` },
        { format: 'webp', width: 960, path: `${'b'.repeat(32)}/1/960.webp` },
      ],
    });
  });

  it('gets nothing for a file the pipeline has not finished', () => {
    expect(pictureOf({ ...ready, width: null })).toBeUndefined();
    expect(pictureOf({ ...ready, blur: null })).toBeUndefined();
    expect(pictureOf({ ...ready, variants: [] })).toBeUndefined();
    expect(pictureOf({ ...ready, variants: [{ format: 'gif' }] })).toBeUndefined();
  });
});
