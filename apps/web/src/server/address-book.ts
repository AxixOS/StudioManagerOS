/**
 * The one question the proxy may ask the database (ADR 0038, which narrows
 * ADR 0029): where does this address on this host lead now?
 *
 * A moved or old address has to be answered with a 301 before any page is
 * drawn, and in this framework only the proxy can do that. So the proxy gets
 * exactly this, and nothing else of the database or the command layer:
 *
 *   - its own two connections, shared with nothing that draws pages
 *   - one narrow function (`site_redirect_for`) that takes one exact host and
 *     one exact address and cannot list anything
 *   - if the question cannot be asked, the request goes on to the page, which
 *     reports what is wrong in the usual way
 */
import { getEnv } from '@studio/config/env';
import { connectDatabase, type Database } from '@studio/db';

// Kept on globalThis under a name of its own, so a reload in development reuses it.
const holder = globalThis as typeof globalThis & { studioAddressBook?: Database };

export async function whereItLeads(host: string, key: string): Promise<string | undefined> {
  try {
    if (holder.studioAddressBook === undefined) {
      const env = getEnv();
      holder.studioAddressBook = connectDatabase({
        url: env.DATABASE_URL,
        environment: env.APP_ENV,
        maxConnections: 2,
      });
    }
    return await holder.studioAddressBook.redirectFor(host, key);
  } catch {
    return undefined;
  }
}
