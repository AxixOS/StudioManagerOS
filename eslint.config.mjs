// One lint config for the whole workspace. Several rules here encode the non-negotiables
// in CLAUDE.md, so breaking one fails CI instead of relying on review.
import js from '@eslint/js';
import nextVitals from 'eslint-config-next/core-web-vitals';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

/**
 * Libraries that only one part of the workspace may use. `name` matches the bare
 * import; `subpaths` matches everything under it. Each owner re-allows its own below.
 */
const owned = [
  { id: 'pg', name: 'pg', message: 'Only packages/db talks to Postgres (ADR 0004).' },
  {
    id: 'drizzle',
    name: 'drizzle-orm',
    subpaths: ['drizzle-orm/*'],
    message: 'Queries live in packages/db/src/queries: one query style (ADR 0004).',
  },
  {
    id: 'embedded-postgres',
    name: 'embedded-postgres',
    message: 'Only packages/db starts the local Postgres.',
  },
  {
    id: 'anthropic',
    name: '@anthropic-ai/sdk',
    subpaths: ['@anthropic-ai/*'],
    message: 'Only packages/ai talks to a model (ADR 0015). Call run() with a purpose and a payer.',
  },
  {
    id: 'resend',
    name: 'resend',
    message: 'Only packages/email talks to the email provider (ADR 0012).',
  },
  {
    id: 'react-email',
    name: 'react-email',
    subpaths: ['react-email/*'],
    message: 'Email templates live in packages/email (ADR 0012).',
  },
  {
    id: 'auth-server',
    name: 'better-auth',
    subpaths: ['better-auth/plugins/*', 'better-auth/api', 'better-auth/db', 'better-auth/db/*'],
    message: 'The auth server is configured once, in packages/auth (ADR 0006).',
  },
  {
    id: 'auth-passkey-server',
    name: '@better-auth/passkey',
    message: 'The auth server is configured once, in packages/auth (ADR 0006).',
  },
  {
    id: 'auth-adapter',
    name: 'better-auth/adapters',
    subpaths: ['better-auth/adapters/*'],
    message: "The auth library's storage adapter is built in packages/db.",
  },
  {
    id: 's3',
    name: '@aws-sdk/client-s3',
    subpaths: ['@aws-sdk/*', '@smithy/*'],
    message: 'Only packages/storage talks to the object store (ADR 0011).',
  },
  {
    id: 'sharp',
    name: 'sharp',
    message: 'Images are processed by the jobs app, never in a request (non-negotiable 4).',
  },
  {
    id: 'web-reader',
    name: 'undici',
    subpaths: ['undici/*'],
    message:
      'Outbound requests go through the one guarded fetcher in apps/jobs/src/outbound (ADR 0036).',
  },
];

/** Things the old system did that this one must not. */
const banned = [
  { name: 'node-cron', message: 'Schedules are Inngest cron functions (ADR 0007).' },
  { name: 'jspdf', message: 'Documents have one renderer: packages/documents (ADR 0010).' },
  { name: 'pdfkit', message: 'Documents have one renderer: packages/documents (ADR 0010).' },
  { name: '@react-pdf/renderer', message: 'Documents have one renderer (ADR 0010).' },
  {
    name: 'openai',
    message: 'Models are reached through packages/ai, with a purpose and a payer (ADR 0015).',
  },
  { name: 'puppeteer', message: 'The website reader does not run a browser (ADR 0036).' },
];

/**
 * Builds the import rule for one area of the workspace.
 * `allow` re-admits owned libraries by id; `patterns` adds that area's own limits.
 */
const restrictedImports = ({ allow = [], patterns = [] } = {}) => {
  const closed = owned.filter((entry) => !allow.includes(entry.id));
  return [
    'error',
    {
      paths: [...closed.map(({ name, message }) => ({ name, message })), ...banned],
      patterns: [
        ...closed
          .filter((entry) => entry.subpaths !== undefined)
          .map(({ subpaths, message }) => ({ group: subpaths, message })),
        ...patterns,
      ],
    },
  ];
};

/** Dependency direction (ADR 0001, ADR 0020): apps use packages, never the reverse. */
const noApps = {
  group: ['@studio/web', '@studio/web/*', '@studio/jobs', '@studio/jobs/*', '@studio/smoke'],
  message: 'Packages never import apps or the test suite.',
};
/** Job and HTTP frameworks belong to the apps. A package stays usable from both. */
const noAppFrameworks = {
  group: ['inngest', 'inngest/*', 'hono', 'hono/*', '@hono/*', 'next', 'next/*'],
  message: 'Packages do not depend on an app framework. Take what you need as an argument.',
};
const noLocalStack = {
  group: ['@studio/db/local', '@studio/jobs/local', '@studio/storage/local'],
  message: 'The local stack helpers are for tests and development, never for application code.',
};
/** Limits a package to the listed workspace packages. */
const onlyInternal = (...allowed) => ({
  group: ['@studio/*', ...allowed.map((name) => `!@studio/${name}`)],
  message:
    allowed.length === 0
      ? 'This package sits at the bottom of the workspace and imports no other workspace package.'
      : `This package may import only: ${allowed.map((name) => `@studio/${name}`).join(', ')}.`,
});
/** `<feature>/domain` is pure logic: no database, no network, no files (ADR 0020). */
const pureDomain = {
  group: [
    '@studio/db',
    '@studio/db/*',
    '@studio/config/env',
    'node:fs',
    'node:fs/*',
    'node:net',
    'node:http',
    'node:https',
    'node:child_process',
  ],
  message: 'Domain logic is pure. Do the I/O in a command and pass the result in.',
};

const envProperty = {
  object: 'process',
  property: 'env',
  message: 'Only packages/config/src/env.ts reads process.env. Call getEnv().',
};
const platformScope = {
  property: 'withPlatform',
  message:
    'A feature reaches data through withStudio(). The platform scope is for the auth, email and kernel code only.',
};
const restrictedProperties = ({ env = true, platform = true } = {}) => {
  const closed = [...(env ? [envProperty] : []), ...(platform ? [platformScope] : [])];
  return closed.length === 0 ? 'off' : ['error', ...closed];
};

export default defineConfig([
  globalIgnores([
    '**/node_modules/**',
    '**/.next/**',
    '**/.turbo/**',
    '**/test-results/**',
    '**/playwright-report/**',
    '**/next-env.d.ts',
    'packages/db/migrations/**',
  ]),

  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },

  {
    name: 'studio/non-negotiables',
    rules: {
      // 12: destructive actions use the in-app dialog, never window.confirm / alert / prompt.
      'no-alert': 'error',
      // 11: small files.
      'max-lines': ['error', { max: 400, skipBlankLines: true, skipComments: true }],
      // 4: no timers standing in for jobs.
      'no-restricted-globals': [
        'error',
        { name: 'setInterval', message: 'Schedules are Inngest cron functions (ADR 0007).' },
      ],
      // 3: one place reads the environment, and it validates.
      // 1: tenant data is reached through withStudio() and nothing else.
      'no-restricted-properties': restrictedProperties(),
      'no-restricted-imports': restrictedImports(),
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },

  // The web app also gets Next.js's rules (React, hooks, accessibility, Core Web Vitals).
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    extends: [nextVitals],
    // A Pages Router rule; this app has no pages directory.
    rules: { '@next/next/no-html-link-for-pages': 'off' },
  },

  // Which way dependencies may point, package by package (architecture §3).
  {
    files: ['packages/config/**'],
    rules: {
      'no-restricted-imports': restrictedImports({
        patterns: [noApps, noAppFrameworks, onlyInternal()],
      }),
    },
  },
  {
    files: ['packages/config/src/env.ts'],
    rules: { 'no-restricted-properties': restrictedProperties({ env: false }) },
  },
  {
    files: ['packages/db/**'],
    rules: {
      'no-restricted-imports': restrictedImports({
        allow: ['pg', 'drizzle', 'embedded-postgres', 'auth-adapter'],
        patterns: [noApps, noAppFrameworks, onlyInternal('config')],
      }),
      'no-restricted-properties': restrictedProperties({ platform: false }),
    },
  },
  {
    files: ['packages/core/**'],
    rules: {
      'no-restricted-imports': restrictedImports({
        patterns: [noApps, noAppFrameworks, onlyInternal('config', 'db')],
      }),
    },
  },
  {
    files: ['packages/core/src/*/domain/**'],
    rules: {
      'no-restricted-imports': restrictedImports({
        patterns: [noApps, noAppFrameworks, onlyInternal('config', 'db'), pureDomain],
      }),
    },
  },
  {
    // The kernel relays platform events (sign-in requests) as well as studio events.
    files: ['packages/core/src/kernel/**'],
    rules: { 'no-restricted-properties': restrictedProperties({ platform: false }) },
  },
  {
    files: ['packages/auth/**'],
    rules: {
      'no-restricted-imports': restrictedImports({
        allow: ['auth-server', 'auth-passkey-server'],
        patterns: [noApps, noAppFrameworks, onlyInternal('config', 'db', 'core')],
      }),
      'no-restricted-properties': restrictedProperties({ platform: false }),
    },
  },
  {
    files: ['packages/email/**'],
    rules: {
      'no-restricted-imports': restrictedImports({
        allow: ['resend', 'react-email'],
        patterns: [noApps, noAppFrameworks, onlyInternal('config', 'db', 'core')],
      }),
      'no-restricted-properties': restrictedProperties({ platform: false }),
    },
  },
  {
    files: ['packages/ui/**'],
    rules: {
      'no-restricted-imports': restrictedImports({
        patterns: [noApps, noAppFrameworks, onlyInternal()],
      }),
    },
  },
  {
    // The one place that speaks the S3 API, and the local store that answers it on this machine.
    files: ['packages/storage/**'],
    rules: {
      'no-restricted-imports': restrictedImports({
        allow: ['s3'],
        patterns: [noApps, noAppFrameworks, onlyInternal('config')],
      }),
    },
  },
  {
    // The one door to a model. It builds on the command layer's rules and writes nothing itself.
    files: ['packages/ai/**'],
    rules: {
      'no-restricted-imports': restrictedImports({
        allow: ['anthropic'],
        patterns: [noApps, noAppFrameworks, onlyInternal('config', 'core')],
      }),
    },
  },
  {
    // The public site's renderer: React and the block vocabulary, and no web framework.
    // Its links are plain links, so the same components can draw a preview anywhere.
    files: ['packages/site-blocks/**'],
    rules: {
      'no-restricted-imports': restrictedImports({
        patterns: [noApps, noAppFrameworks, onlyInternal('core')],
      }),
    },
  },
  {
    files: ['apps/**'],
    rules: {
      'no-restricted-imports': restrictedImports({
        patterns: [
          noLocalStack,
          { group: ['@studio/smoke'], message: 'Application code never imports the test suite.' },
        ],
      }),
    },
  },
  {
    // Non-negotiable 4: the web process never sends email, so it cannot even import the sender.
    files: ['apps/web/**'],
    rules: {
      'no-restricted-imports': restrictedImports({
        patterns: [
          noLocalStack,
          { group: ['@studio/smoke'], message: 'Application code never imports the test suite.' },
          {
            group: ['@studio/email', '@studio/email/*'],
            message: 'Email is sent by the jobs app from an outbox event (ADR 0007).',
          },
        ],
      }),
    },
  },
  {
    // The one process that may process an image.
    files: ['apps/jobs/**'],
    rules: {
      'no-restricted-imports': restrictedImports({
        allow: ['sharp'],
        patterns: [
          noLocalStack,
          { group: ['@studio/smoke'], message: 'Application code never imports the test suite.' },
        ],
      }),
    },
  },
  {
    // The one place an address somebody typed is fetched. Everything else in the jobs app asks it.
    files: ['apps/jobs/src/outbound/**'],
    rules: {
      'no-restricted-imports': restrictedImports({
        allow: ['web-reader'],
        patterns: [
          noLocalStack,
          { group: ['@studio/smoke'], message: 'Application code never imports the test suite.' },
        ],
      }),
    },
  },
  {
    // Its tests run against a real Postgres and a local object store, and make their own pictures.
    files: ['apps/jobs/test/**', 'apps/jobs/vitest.config.ts'],
    rules: { 'no-restricted-imports': restrictedImports({ allow: ['sharp'] }) },
  },
  {
    // The smoke suite makes the photographs it uploads, so none is ever in the repository.
    files: ['tests/smoke/**'],
    rules: { 'no-restricted-imports': restrictedImports({ allow: ['sharp'] }) },
  },
  {
    // How to run the jobs app and its helpers on this machine. Not application code.
    files: ['apps/jobs/local/**'],
    rules: {
      // The fixture sites draw their pictures here, as the tests do: no photograph is in the repository.
      'no-restricted-imports': restrictedImports({ allow: ['sharp'] }),
      'no-restricted-properties': restrictedProperties({ env: false }),
    },
  },

  // Tests reach into every scope to prove what each one can and cannot see.
  {
    files: ['**/test/**', '**/*.test.ts', '**/*.test.tsx', 'tests/**'],
    rules: { 'no-restricted-properties': restrictedProperties({ platform: false }) },
  },
  // Tool configuration files read CI flags directly.
  {
    files: ['**/*.config.ts', '**/*.config.mjs', 'tests/smoke/support/**'],
    rules: { 'no-restricted-properties': restrictedProperties({ env: false, platform: false }) },
  },

  // Plain JavaScript files are not part of a TypeScript project.
  {
    files: ['**/*.js', '**/*.mjs', '**/*.cjs'],
    extends: [tseslint.configs.disableTypeChecked],
  },
]);
