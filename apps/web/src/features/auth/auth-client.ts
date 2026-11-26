'use client';

import { passkeyClient } from '@better-auth/passkey/client';
import { createAuthClient } from 'better-auth/react';

/**
 * The browser's side of the auth library. It is used for passkeys only, because
 * a passkey ceremony has to run in the browser. Everything else goes through
 * server actions.
 */
export const authClient = createAuthClient({ plugins: [passkeyClient()] });
