/**
 * Checks on the repository as a whole. Each one stops a measured problem of the
 * old system from growing back (docs/brief.md §3, fragilities 10 and 14).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../', import.meta.url));
// Committed files, plus new ones that are not ignored: a local run before a commit
// must see exactly what CI will see after it. (It once did not, and CI caught it.)
const tracked = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
  cwd: root,
  encoding: 'utf8',
})
  .split('\n')
  .filter((path) => path !== '');

describe('repository hygiene', () => {
  it('the checks see the repository', () => {
    expect(tracked).toContain('package.json');
    expect(tracked.length).toBeGreaterThan(20);
  });

  it('has one way to deploy the managed platform, and one self-hosted stack (ADR 0003, 0065)', () => {
    const deployConfig =
      /(^|\/)(Dockerfile[^/]*|\.dockerignore|Procfile|netlify\.toml|render[^/]*\.ya?ml|app\.json|railway\.(json|toml)|nixpacks\.toml|fly\.toml|heroku\.yml|compose\.ya?ml|docker-compose[^/]*)$/i;
    // The self-hosted stack lives in one folder, and nowhere else.
    const selfHosted = /^deploy\/self-host\/(Dockerfile|Dockerfile\.dockerignore|compose\.yaml)$/;
    expect(tracked.filter((path) => deployConfig.test(path) && !selfHosted.test(path))).toEqual([]);

    // At most one vercel.json, and only inside an app.
    const vercel = tracked.filter((path) => basename(path) === 'vercel.json');
    expect(vercel.filter((path) => !/^apps\/[^/]+\/vercel\.json$/.test(path))).toEqual([]);
  });

  it('tracks no .env files and no recordings', () => {
    const forbidden = /(^|\/)\.env(\..*)?$|\.(mkv|mp4)$/i;
    expect(tracked.filter((path) => forbidden.test(path))).toEqual([]);
  });

  it('keeps the repository root free of loose scripts', () => {
    const allowedAtRoot = new Set([
      '.gitattributes',
      '.gitignore',
      '.node-version',
      '.prettierignore',
      '.prettierrc.json',
      'CLAUDE.md',
      // The public distribution's own front page and policies (ADR 0063).
      'CONTRIBUTING.md',
      'LICENSE',
      'README.md',
      'SECURITY.md',
      'eslint.config.mjs',
      'package.json',
      'pnpm-lock.yaml',
      'pnpm-workspace.yaml',
      'turbo.json',
    ]);
    const atRoot = tracked.filter((path) => !path.includes('/'));
    expect(atRoot.filter((path) => !allowedAtRoot.has(path))).toEqual([]);
  });

  it('keeps only workflows under .github', () => {
    const github = tracked.filter((path) => path.startsWith('.github/'));
    expect(github.filter((path) => !/^\.github\/workflows\/[^/]+\.yml$/.test(path))).toEqual([]);
  });

  it('carries no trace of the origin studio or the old product in code', () => {
    // Assembled from pieces so this file does not match itself.
    const markers = [
      ['new', 'age', 'fotografie'].join(''),
      ['new age', 'fotografie'].join(' '),
      ['tog', 'ninja'].join(''),
      ['easy', 'name'].join(''),
      ['axix', 'os'].join(''),
    ];
    const code = tracked.filter((path) => /^(apps|packages|tests)\//.test(path));
    const offenders = code.filter((path) => {
      const text = readFileSync(join(root, path), 'utf8').toLowerCase();
      return markers.some((marker) => text.includes(marker));
    });
    expect(offenders).toEqual([]);
    // It reads every file of the code: on a fresh checkout a virus scanner may read each one first.
  }, 180_000);
});

describe('components the jobs app runs', () => {
  // The jobs app runs through tsx, which compiles JSX the old way unless a file says
  // otherwise; the tests run through Vitest, which does not need to be told. A file that
  // forgets passes every test and fails in the jobs app ("React is not defined").
  it('each say how their JSX is compiled, on their first line', () => {
    const files = ['packages/email/src', 'packages/documents/src'].flatMap((folder) =>
      execFileSync('git', ['ls-files', '--', `${folder}/*.tsx`, `${folder}/**/*.tsx`], {
        cwd: root,
        encoding: 'utf8',
      })
        .split('\n')
        .filter((file) => file !== ''),
    );
    expect(files.length).toBeGreaterThan(5);
    const offenders = files.filter(
      (file) => !readFileSync(join(root, file), 'utf8').startsWith('/** @jsxRuntime automatic */'),
    );
    expect(offenders).toEqual([]);
  });
});
