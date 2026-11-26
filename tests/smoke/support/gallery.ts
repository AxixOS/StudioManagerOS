/**
 * Builds `<screens>/index.html`: every step screenshot, grouped by phase and
 * feature, newest first, each captioned with feature, step, commit and time.
 * A static page with relative image links, so it opens straight from disk.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { ShotRecord } from './screens.ts';

interface Shot extends ShotRecord {
  /** Image path relative to the gallery, with forward slashes. */
  src: string;
}

function collect(root: string): Shot[] {
  const shots: Shot[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith('.json')) {
        const record = JSON.parse(readFileSync(path, 'utf8')) as ShotRecord;
        const image = path.replace(/\.json$/, '.png');
        shots.push({ ...record, src: relative(root, image).split('\\').join('/') });
      }
    }
  };
  walk(root);
  return shots;
}

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);

const encodePath = (path: string): string => path.split('/').map(encodeURIComponent).join('/');

/** Groups items by a key, keeping the order in which keys first appear. */
function groupBy<T>(items: T[], key: (item: T) => string): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(key(item)) ?? [];
    group.push(item);
    groups.set(key(item), group);
  }
  return [...groups.entries()];
}

const STYLE = `
  :root { color-scheme: light dark; --ink:#1c1b1a; --muted:#6b665f; --paper:#faf8f5; --card:#fff; --line:#e4dfd7; }
  @media (prefers-color-scheme: dark) { :root { --ink:#f1eee9; --muted:#b3ada3; --paper:#171614; --card:#211f1c; --line:#37332e; } }
  body { margin:0; padding:2rem clamp(1rem,4vw,3rem); background:var(--paper); color:var(--ink); font:16px/1.5 system-ui,sans-serif; }
  h1 { margin:0 0 .25rem; } h2 { margin:3rem 0 0; padding-top:1.5rem; border-top:1px solid var(--line); } h3 { margin:1.5rem 0 .75rem; }
  .meta { color:var(--muted); margin:0; }
  .grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(280px,1fr)); gap:1.25rem; align-items:start; }
  figure { margin:0; border:1px solid var(--line); border-radius:.6rem; overflow:hidden; background:var(--card); }
  figure img { display:block; width:100%; max-height:420px; object-fit:contain; object-position:top; background:var(--paper); }
  figcaption { padding:.7rem .9rem; font-size:.875rem; border-top:1px solid var(--line); }
  figcaption strong { display:block; overflow-wrap:anywhere; }
  figcaption span { color:var(--muted); }
`;

function figure(shot: Shot): string {
  const time = new Date(shot.capturedAt).toLocaleString('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  return `<figure>
      <a href="${encodePath(shot.src)}"><img loading="lazy" src="${encodePath(shot.src)}" alt="${escapeHtml(`${shot.step}, ${shot.viewport}`)}"></a>
      <figcaption><strong>${escapeHtml(shot.step)}</strong>
        <span>${escapeHtml(shot.feature)} · ${escapeHtml(shot.viewport)} · commit ${escapeHtml(shot.commit)} · ${escapeHtml(time)}</span></figcaption>
    </figure>`;
}

/** Returns how many screenshots the gallery shows. */
export function buildGallery(root: string): number {
  const shots = collect(root).sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));

  const sections = groupBy(shots, (shot) => shot.phase)
    .map(([phase, inPhase]) => {
      const features = groupBy(inPhase, (shot) => shot.feature)
        .map(([feature, inFeature]) => {
          const ordered = [...inFeature].sort(
            (a, b) => a.step.localeCompare(b.step) || a.viewport.localeCompare(b.viewport),
          );
          return `<h3>${escapeHtml(feature)}</h3>\n<div class="grid">${ordered.map(figure).join('\n')}</div>`;
        })
        .join('\n');
      return `<section><h2>${escapeHtml(phase)}</h2>\n${features}</section>`;
    })
    .join('\n');

  const generated = new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Studio platform: screens</title>
<style>${STYLE}</style>
</head>
<body>
<h1>Studio platform: screens</h1>
<p class="meta">${shots.length} step screenshots from the smoke suite, newest phase first. Generated ${escapeHtml(generated)}.</p>
${sections}
</body>
</html>
`;
  writeFileSync(join(root, 'index.html'), html);
  return shots.length;
}
