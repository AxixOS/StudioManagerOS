/**
 * Checks on the web app as a whole, which no single file can guarantee:
 *   - every server action resolves who is acting before it does anything (ADR 0006)
 *   - every message in the interface catalogues is used somewhere (ADR 0014)
 */
import { globSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const web = fileURLToPath(new URL('../../apps/web/src/', import.meta.url));
const read = (file: string): string => readFileSync(join(web, file), 'utf8');
const sources = globSync('**/*.{ts,tsx}', { cwd: web }).map((file) => file.replaceAll('\\', '/'));

describe('server actions', () => {
  const actionFiles = sources.filter((file) => /^\s*'use server';/.test(read(file)));

  interface Action {
    file: string;
    name: string;
    /** The comment above the function and the function itself. */
    text: string;
  }

  const actions: Action[] = actionFiles.flatMap((file) => {
    const source = read(file);
    const starts = [...source.matchAll(/^export async function (\w+)/gm)];
    return starts.map((match, index) => {
      const previousEnd = index === 0 ? 0 : (starts[index - 1]?.index ?? 0) + 1;
      const comment = source.slice(previousEnd, match.index).split(/\n}\n/).at(-1) ?? '';
      const end = starts[index + 1]?.index ?? source.length;
      return { file, name: match[1] ?? '', text: comment + source.slice(match.index, end) };
    });
  });

  it('exist, and are found by this check', () => {
    expect(actionFiles.length).toBeGreaterThan(2);
    expect(actions.map((action) => action.name)).toContain('approveProposalAction');
  });

  it.each(actions)('$name ($file) resolves who is acting, or says why it is public', (action) => {
    const guarded = /\brequire(Member|User)\(/.test(action.text);
    const declaredPublic = action.text.includes('public action:');
    expect(guarded || declaredPublic).toBe(true);
    // Never both: a public action that also demands a session is a confused one.
    expect(guarded && declaredPublic).toBe(false);
  });

  it('only the two actions that need no account are public', () => {
    const open = actions
      .filter((action) => action.text.includes('public action:'))
      .map((action) => action.name)
      .sort();
    expect(open).toEqual(['requestSignInLinkAction', 'setLocaleAction']);
  });

  it('every action inside a studio names the studio it acts in', () => {
    const inStudio = actions.filter((action) => /\brequireMember\(/.test(action.text));
    expect(inStudio.length).toBeGreaterThan(3);
    for (const action of inStudio) {
      expect(action.text, action.name).toMatch(/requireMember\(slug\)/);
    }
  });
});

describe('interface messages', () => {
  type Tree = { [key: string]: Tree | string };

  const flatten = (tree: Tree, prefix: string): string[] =>
    Object.entries(tree).flatMap(([key, value]) =>
      typeof value === 'string' ? [`${prefix}.${key}`] : flatten(value, `${prefix}.${key}`),
    );

  const code = sources
    .filter((file) => !file.endsWith('.json'))
    .map(read)
    .join('\n');
  const json = globSync('features/*/messages/en.json', { cwd: web }).map((file) =>
    file.replaceAll('\\', '/'),
  );

  it('are found by this check', () => {
    expect(json).toContain('features/shell/messages/en.json');
    expect(json.length).toBeGreaterThan(2);
  });

  it.each(json)('%s holds no message that nothing shows', (file) => {
    // The feature folder is the namespace: features/auth/messages → `auth.…`
    const namespace = basename(dirname(dirname(file)));
    const keys = flatten(JSON.parse(read(file)) as Tree, namespace);
    const unused = keys.filter((key) => {
      const literal = [`'${key}'`, `"${key}"`, `\`${key}\``].some((form) => code.includes(form));
      // `t(\`shell.roles.${role}\`)` uses every key under `shell.roles`.
      const parent = key.slice(0, key.lastIndexOf('.'));
      const dynamic = code.includes(`\`${parent}.\${`);
      return !literal && !dynamic;
    });
    expect(unused).toEqual([]);
  });
});
