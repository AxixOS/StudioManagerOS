/**
 * An MCP client as Claude or ChatGPT would be one (ADR 0057), for the smoke
 * suite: the SDK's own client, signing a person in with OAuth through the
 * browser. It registers itself, sends the person to the app's sign-in and
 * consent, and catches the answer at a loopback address the browser is never
 * really sent to: Playwright answers it and hands the code back.
 */
import {
  Client,
  StreamableHTTPClientTransport,
  UnauthorizedError,
  type OAuthClientMetadata,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
  type StoredOAuthClientInformation,
  type StoredOAuthTokens,
} from '@modelcontextprotocol/client';
import { expect, type Page } from '@playwright/test';

/** Where the client says the answer goes. Nothing listens there: the page's route catches it. */
const CALLBACK = 'http://127.0.0.1:47123/callback';

/** Everything an OAuth client keeps, in memory, for one test. */
class RememberingClient implements OAuthClientProvider {
  authorizationUrl: URL | undefined;
  private information: StoredOAuthClientInformation | undefined;
  private saved: StoredOAuthTokens | undefined;
  private verifier = '';
  private discovered: OAuthDiscoveryState | undefined;

  get redirectUrl(): string {
    return CALLBACK;
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: 'Smoke MCP client',
      redirect_uris: [CALLBACK],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    };
  }

  clientInformation() {
    return this.information;
  }

  saveClientInformation(information: StoredOAuthClientInformation): void {
    this.information = information;
  }

  tokens() {
    return this.saved;
  }

  saveTokens(tokens: StoredOAuthTokens): void {
    this.saved = tokens;
  }

  redirectToAuthorization(url: URL): void {
    this.authorizationUrl = url;
  }

  saveCodeVerifier(verifier: string): void {
    this.verifier = verifier;
  }

  codeVerifier(): string {
    return this.verifier;
  }

  /** Kept with the verifier, so the answer is checked against the server the sign-in began with. */
  saveDiscoveryState(state: OAuthDiscoveryState): void {
    this.discovered = state;
  }

  discoveryState(): OAuthDiscoveryState | undefined {
    return this.discovered;
  }
}

const newClient = () => new Client({ name: 'smoke', version: '1.0.0' });

/**
 * Connects to the studio MCP server as the person signed in on `page`: the
 * first attempt is refused for want of a token, the person allows the client
 * in the browser, and the second attempt carries the token.
 */
export async function connectStudioClient(
  page: Page,
  serverUrl: string,
  shoot: (step: 'consent') => Promise<void>,
): Promise<Client> {
  const provider = new RememberingClient();
  const first = new StreamableHTTPClientTransport(new URL(serverUrl), { authProvider: provider });
  await expect(newClient().connect(first)).rejects.toBeInstanceOf(UnauthorizedError);
  const authorizationUrl = provider.authorizationUrl;
  if (authorizationUrl === undefined) throw new Error('The client was not sent to sign in.');

  let answered: URL | undefined;
  await page.route(`${CALLBACK}**`, async (route) => {
    answered = new URL(route.request().url());
    await route.fulfill({ status: 200, contentType: 'text/plain', body: 'Connected.' });
  });
  await page.goto(authorizationUrl.toString());
  await expect(page.getByRole('heading', { name: 'Connect an app' })).toBeVisible();
  await shoot('consent');
  await page.getByRole('button', { name: 'Allow', exact: true }).click();
  await expect.poll(() => answered?.searchParams.has('code') ?? false).toBe(true);
  if (answered === undefined) throw new Error('No answer reached the client.');
  await first.finishAuth(answered.searchParams);

  const client = newClient();
  await client.connect(
    new StreamableHTTPClientTransport(new URL(serverUrl), { authProvider: provider }),
  );
  return client;
}

/** A public server needs no sign-in: a customer's assistant just connects. */
export async function connectPublicClient(serverUrl: string): Promise<Client> {
  const client = newClient();
  await client.connect(new StreamableHTTPClientTransport(new URL(serverUrl)));
  return client;
}

/** What a tool answered, out of its `<command_result>` envelope. */
export async function callFor(
  client: Client,
  name: string,
  args: Record<string, unknown> = {},
): Promise<{ status: string; body: unknown; text: string }> {
  const result = await client.callTool({ name, arguments: args });
  const content = result.content as { type: string; text?: string }[];
  const text = content.map((part) => part.text ?? '').join('\n');
  const match =
    /<command_result command="[^"]*" status="([^"]*)">([\s\S]*?)<\/command_result>/.exec(text);
  if (match === null) return { status: 'none', body: undefined, text };
  return { status: match[1] ?? '', body: JSON.parse(match[2] ?? 'null') as unknown, text };
}
