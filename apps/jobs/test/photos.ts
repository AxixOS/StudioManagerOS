/**
 * Pictures for the tests, made here so no photograph of a real person or place
 * is ever in the repository. They carry what a camera writes into a file,
 * because the pipeline's promise is about exactly that.
 */
import sharp, { type Sharp } from 'sharp';

/** Two gradients and some grain: enough for an encoder to work on, and the same every time. */
function pixels(width: number, height: number, channels: 3 | 4): Buffer {
  const data = Buffer.alloc(width * height * channels);
  let noise = 7;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      noise = (noise * 1103515245 + 12345) & 0x7fffffff;
      const grain = (noise >> 16) & 0x0f;
      const index = (y * width + x) * channels;
      // Red grows to the right and green grows downwards, so a corner says which way is up.
      data[index] = Math.floor((x / width) * 230) + grain;
      data[index + 1] = Math.floor((y / height) * 230) + grain;
      data[index + 2] = 90 + grain;
      if (channels === 4) data[index + 3] = x < width / 2 ? 255 : 80;
    }
  }
  return data;
}

export const drawn = (width: number, height: number, channels: 3 | 4 = 3): Sharp =>
  sharp(pixels(width, height, channels), { raw: { width, height, channels } });

/** What a camera and its owner write into a photograph: who, with what, and where. */
export const WRITTEN_BY_THE_CAMERA = {
  maker: 'Testcam Optical',
  copyright: 'Sample Studio, all rights reserved',
  artist: 'Olive Owner',
};

const EXIF = {
  IFD0: {
    Make: WRITTEN_BY_THE_CAMERA.maker,
    Model: 'T-1',
    Copyright: WRITTEN_BY_THE_CAMERA.copyright,
    Artist: WRITTEN_BY_THE_CAMERA.artist,
  },
  // The GPS block: a place in the middle of nowhere in particular.
  IFD3: {
    GPSLatitudeRef: 'N',
    GPSLatitude: '48/1 12/1 30/1',
    GPSLongitudeRef: 'E',
    GPSLongitude: '16/1 22/1 15/1',
  },
};

/** A JPEG as it comes off a camera: with its maker, its owner and where it was taken. */
export const cameraJpeg = (width: number, height: number): Promise<Buffer> =>
  drawn(width, height).jpeg({ quality: 88 }).withExif(EXIF).toBuffer();

/**
 * A PNG saved without compression, of at least `bytes` bytes: what a large
 * export from an editing program looks like to an upload. Its size comes from
 * its pixels alone, so the picture itself can be an ordinary one.
 */
export function uncompressedPng(bytes: number): Promise<Buffer> {
  const width = 2500;
  const height = Math.ceil(bytes / (width * 3)) + 1;
  return drawn(width, height).png({ compressionLevel: 0 }).toBuffer();
}

/** The colour of a picture's top-left corner, after decoding it. */
export async function topLeft(picture: Buffer): Promise<{ red: number; green: number }> {
  const data = await sharp(picture).removeAlpha().raw().toBuffer();
  return { red: data[0] ?? 0, green: data[1] ?? 0 };
}
