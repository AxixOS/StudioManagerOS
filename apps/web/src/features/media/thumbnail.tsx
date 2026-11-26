import type { AssetDto } from '@studio/core';
import { resolveImage } from '@studio/core/site';

/**
 * A photograph in the admin, drawn from the same sizes the public site uses:
 * the whole picture at its own shape, never cropped, on a neutral ground.
 */
export function Thumbnail({ asset, mediaUrl }: { asset: AssetDto; mediaUrl: string }) {
  if (asset.picture === null) return null;
  const resolved = resolveImage(
    { source: 'library', ref: asset.ref, alt: asset.alt ?? asset.fileName },
    { pictures: { [asset.ref]: asset.picture }, baseUrl: mediaUrl },
  );
  if (resolved === undefined) return null;

  return (
    <picture>
      {resolved.sources.map((source) => (
        <source
          key={source.type}
          type={source.type}
          srcSet={source.srcset}
          sizes="(min-width: 64rem) 20rem, 50vw"
        />
      ))}
      <img
        src={resolved.src}
        // The words are in the field right below; said twice they would only be noise.
        alt=""
        width={resolved.width}
        height={resolved.height}
        loading="lazy"
        decoding="async"
        className="aspect-[4/3] w-full rounded-md bg-muted object-contain"
      />
    </picture>
  );
}
