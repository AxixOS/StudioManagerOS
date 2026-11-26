import { describe, expect, it } from 'vitest';
import { authorizeAgain, mcpResource } from './mcp.ts';

describe('the studio MCP server’s sign-in (ADR 0057)', () => {
  it('carries an authorization on after the emailed link, with exactly the parameters it signed', () => {
    const again = authorizeAgain({
      client_id: 'client-1',
      redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
      scope: 'openid offline_access',
      ba_param: ['client_id', 'redirect_uri', 'scope'],
      sig: 'signature',
      exp: '123',
      other: 'not signed',
    });
    expect(again?.startsWith('/api/auth/oauth2/authorize?')).toBe(true);
    const params = new URLSearchParams(again?.split('?')[1]);
    expect([...params.keys()]).toEqual(['client_id', 'redirect_uri', 'scope']);
    expect(params.get('redirect_uri')).toBe('https://claude.ai/api/mcp/auth_callback');
  });

  it('is nothing for a sign-in that is not an authorization’s', () => {
    expect(authorizeAgain({ redirectTo: '/start' })).toBeUndefined();
  });

  it('names the server by its address, without a slash at the end', () => {
    expect(mcpResource('http://localhost:3000/')).toBe('http://localhost:3000/mcp');
  });
});
