/** Where the migration tools keep what they read and make. */

/** A blog post's address: `/blog/<slug>`. The blog's front page is not one. */
export const isPost = (path: string): boolean => /^\/blog\/[^/]+\/?$/.test(path);

/** The file a captured page is kept in: its address with `/` as `_`, `_` alone for the homepage. */
export const capturedFile = (path: string): string =>
  `${path.replace(/^\/|\/$/g, '').replaceAll('/', '_') || '_'}.html`;
