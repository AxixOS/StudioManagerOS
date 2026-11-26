import { toNextJsHandler } from 'better-auth/next-js';
import { getAuth } from '@/server/auth.ts';

// The auth library's own endpoints: following a sign-in link, the passkey
// ceremonies, reading the session. Asking for a sign-in link is NOT one of
// them: that endpoint is disabled, and the request goes through our own
// action instead (packages/auth/src/sign-in.ts).
const handler = (request: Request): Promise<Response> => getAuth().handler(request);

export const { GET, POST } = toNextJsHandler(handler);
