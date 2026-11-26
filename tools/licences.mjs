// Writes the third-party licence notice of StudioManagerOS (Phase 21, ADR 0064).
//
//   node tools/licences.mjs <out.md>
//
// It asks pnpm for the licence of every package the workspace installs, says
// which are shipped and which only build or test the platform, and names the
// ones that are not plainly permissive, so a reader sees them first.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const out = process.argv[2];
if (out === undefined) {
  console.error('usage: node tools/licences.mjs <out.md>');
  process.exit(1);
}

const PERMISSIVE =
  /^\(?(MIT|Apache-2\.0|ISC|BSD-2-Clause|BSD-3-Clause|0BSD|CC0-1\.0|BlueOak-1\.0\.0|Unlicense|MIT-0|Python-2\.0|CC-BY-4\.0)( (AND|OR) (MIT|Apache-2\.0|ISC|BSD-2-Clause|BSD-3-Clause|CC0-1\.0))*\)?$/;

const list = (prod) =>
  JSON.parse(
    execFileSync('pnpm', ['-r', 'licenses', 'list', '--json', ...(prod ? ['--prod'] : [])], {
      encoding: 'utf8',
      maxBuffer: 1 << 28,
      shell: process.platform === 'win32',
    }),
  );

const all = list(false);
const shipped = list(true);
const shippedNames = new Set(
  Object.values(shipped)
    .flat()
    .map((pkg) => pkg.name),
);
const count = (byLicence) => Object.values(byLicence).reduce((n, pkgs) => n + pkgs.length, 0);

const lines = [
  '# Third-party licences',
  '',
  `StudioManagerOS installs ${String(count(all))} packages; ${String(count(shipped))} of them are shipped with the platform, the rest only build or test it. This list is made by \`node tools/licences.mjs\` from what pnpm installs.`,
  '',
  '| Licence | Packages | Shipped |',
  '|---|---|---|',
];
for (const [licence, pkgs] of Object.entries(all).sort((a, b) => b[1].length - a[1].length)) {
  const inShipped = pkgs.filter((pkg) => shippedNames.has(pkg.name)).length;
  lines.push(`| ${licence} | ${String(pkgs.length)} | ${String(inShipped)} |`);
}
lines.push('', '## Not plainly permissive', '');
for (const [licence, pkgs] of Object.entries(all)) {
  if (PERMISSIVE.test(licence)) continue;
  for (const pkg of pkgs) {
    lines.push(
      `- \`${pkg.name}\` ${pkg.versions?.join(', ') ?? ''}: ${licence}${shippedNames.has(pkg.name) ? ' (shipped)' : ' (build or test only)'}`,
    );
  }
}
lines.push(
  '',
  '## Services the self-hosted stack runs',
  '',
  '- PostgreSQL: the PostgreSQL License.',
  '- The Inngest server: Server Side Public License with delayed publication under Apache-2.0 after three years; the SDK the platform imports is Apache-2.0. Running it for your own studio is not offering it as a service.',
  '- Mailpit, for trying the stack without a mail provider: MIT.',
  "- Models: the platform calls Claude through Anthropic's API with the operator's own key and under the operator's own terms with Anthropic. No model is distributed.",
  '',
);
writeFileSync(out, lines.join('\n'));
console.log(`${String(count(all))} packages, ${String(count(shipped))} shipped`);
