/**
 * Signing in to forges without typing an access token:
 * - GIT-019: GitHub's page of new fine-grained token, pre-filled;
 * - GIT-020, GIT-021: GitLab and Codeberg (Forgejo, Gitea) by the
 *   authorisation code flow with PKCE, in a window of its own: no secret,
 *   no server, the token renewed before it expires;
 * - GIT-022: GitHub by the device flow of its GitHub App, through a relay
 *   that only adds the CORS headers GitHub does not send.
 * The identifiers of the applications are public; none of these flows holds
 * a secret.
 */
import type { FetchFn, GitProvider } from './types';
import config from '../config/forge-apps.json';

/** An application registered on a forge for the authorisation code flow. */
export interface ForgeApp {
  provider: Exclude<GitProvider, 'github'>;
  host: string;
  clientId: string;
}

/** The applications of Progressive Web Office on the public forges (src/config/forge-apps.json: public identifiers). */
export const BUILT_IN_APPS: readonly ForgeApp[] = config.forges.filter((a): a is ForgeApp => (a.provider === 'gitlab' || a.provider === 'gitea') && !!a.host);

/** GIT-022: the GitHub App and its relay (public). */
export interface GithubApp {
  clientId: string;
  /** Address of the relay of the device flow (https://…workers.dev). */
  relay: string;
  /** Slug of the App, for the page where the user chooses its repositories. */
  slug: string;
}
export const BUILT_IN_GITHUB_APP: GithubApp = { clientId: config.github.clientId, relay: config.github.relay, slug: config.github.slug };

const APPS_KEY = 'pwo.git.oauthApps';
const GITHUB_APP_KEY = 'pwo.git.githubApp';

/** GIT-020, GIT-021: the application on a site: one the user gave (a forge of their own), else the built-in one. */
export function appFor(provider: GitProvider, host: string): ForgeApp | undefined {
  if (provider === 'github') return undefined;
  const own = ownApps().find((a) => a.provider === provider && a.host === host);
  const built = BUILT_IN_APPS.find((a) => a.provider === provider && a.host === host);
  const app = own ?? built;
  return app?.clientId ? app : undefined;
}

function ownApps(): ForgeApp[] {
  try {
    const v = JSON.parse(localStorage.getItem(APPS_KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((a): a is ForgeApp => !!a && typeof a.host === 'string' && typeof a.clientId === 'string' && (a.provider === 'gitlab' || a.provider === 'gitea')) : [];
  } catch {
    return [];
  }
}

/** GIT-020, GIT-021: the identifier of the application registered on a forge of one's own. */
export function rememberApp(app: ForgeApp): void {
  const others = ownApps().filter((a) => !(a.provider === app.provider && a.host === app.host));
  try {
    localStorage.setItem(APPS_KEY, JSON.stringify(app.clientId ? [...others, app] : others));
  } catch {
    /* kept for this session only */
  }
}

/** GIT-022: the GitHub App and its relay, the built-in ones or those of an organisation's own. */
export function githubApp(): GithubApp | undefined {
  let own: Partial<GithubApp> = {};
  try {
    own = JSON.parse(localStorage.getItem(GITHUB_APP_KEY) ?? '{}') as Partial<GithubApp>;
  } catch {
    /* the built-in one */
  }
  const app = { ...BUILT_IN_GITHUB_APP, ...Object.fromEntries(Object.entries(own).filter(([, v]) => typeof v === 'string' && v)) } as GithubApp;
  return app.clientId && /^https:\/\//.test(app.relay) ? app : undefined;
}

// --- GIT-019: the pre-filled page of a fine-grained token ---------------------------

/** GitHub's page of a new fine-grained token, filled in: name, description, owner, contents and pull requests, 90 days. */
export function tokenTemplateUrl(opts: { name: string; description: string; owner?: string }): string {
  const q = new URLSearchParams({ name: opts.name.slice(0, 40), description: opts.description.slice(0, 1024), expires_in: '90', contents: 'write', pull_requests: 'write' });
  if (opts.owner) q.set('target_name', opts.owner);
  return `https://github.com/settings/personal-access-tokens/new?${q}`;
}

// --- GIT-020, GIT-021: authorisation code with PKCE ---------------------------------

/** What a forge gives for a sign-in. */
export interface TokenSet {
  accessToken: string;
  refreshToken?: string;
  /** Milliseconds since the epoch. */
  expiresAt?: number;
}

const base64url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** A verifier of 64 characters from the unreserved set (RFC 7636). */
export function newVerifier(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(48)));
}

export async function challengeOf(verifier: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}

const endpoints = (app: ForgeApp): { authorize: string; token: string; scope?: string } =>
  app.provider === 'gitlab'
    ? { authorize: `https://${app.host}/oauth/authorize`, token: `https://${app.host}/oauth/token`, scope: 'api' }
    : { authorize: `https://${app.host}/login/oauth/authorize`, token: `https://${app.host}/login/oauth/access_token` };

/** The address the forge sends the user back to: the root of the application. */
export const redirectUri = (): string => new URL('./', document.baseURI).href;

export function authorizeUrl(app: ForgeApp, state: string, challenge: string, redirect = redirectUri()): string {
  const e = endpoints(app);
  const q = new URLSearchParams({ client_id: app.clientId, redirect_uri: redirect, response_type: 'code', state, code_challenge: challenge, code_challenge_method: 'S256' });
  if (e.scope) q.set('scope', e.scope);
  return `${e.authorize}?${q}`;
}

async function tokenRequest(app: ForgeApp, fields: Record<string, string>, fetchFn: FetchFn): Promise<TokenSet> {
  const res = await fetchFn(endpoints(app).token, { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: app.clientId, ...fields }).toString() });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!res.ok || !body.access_token) throw new Error(body.error_description || body.error || `${res.status} ${res.statusText}`);
  return { accessToken: body.access_token, ...(body.refresh_token ? { refreshToken: body.refresh_token } : {}), ...(body.expires_in ? { expiresAt: Date.now() + body.expires_in * 1000 } : {}) };
}

/** The code the forge sent back, exchanged for a token (with the verifier, no secret). */
export function exchangeCode(app: ForgeApp, code: string, verifier: string, fetchFn: FetchFn = fetch, redirect = redirectUri()): Promise<TokenSet> {
  return tokenRequest(app, { grant_type: 'authorization_code', code, redirect_uri: redirect, code_verifier: verifier }, fetchFn);
}

/** A token renewed with its refresh token. */
export function renewToken(app: ForgeApp, refreshToken: string, fetchFn: FetchFn = fetch, redirect = redirectUri()): Promise<TokenSet> {
  return tokenRequest(app, { grant_type: 'refresh_token', refresh_token: refreshToken, redirect_uri: redirect }, fetchFn);
}

/** GIT-020: the token of a sign-in revoked on the forge (GitLab; the others revoke it on their pages of applications). */
export async function revokeToken(app: ForgeApp, token: string, fetchFn: FetchFn = fetch): Promise<boolean> {
  if (app.provider !== 'gitlab') return false;
  const res = await fetchFn(`https://${app.host}/oauth/revoke`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: app.clientId, token }).toString() }).catch(() => undefined);
  return !!res?.ok;
}

const CHANNEL = 'pwo-oauth';

interface OAuthReturn {
  type: typeof CHANNEL;
  state: string;
  code?: string;
  error?: string;
}

/**
 * The window of the forge: the user signs in there and allows the
 * application; the forge sends them back to the application, whose page
 * hands the code to this one (`handleOAuthReturn`), by a channel of the
 * application's origin — the forge may have cut the link between the two
 * windows (Cross-Origin-Opener-Policy).
 */
export async function signInWithPopup(app: ForgeApp, fetchFn: FetchFn = fetch, signal?: AbortSignal): Promise<TokenSet> {
  const state = newVerifier();
  const verifier = newVerifier();
  const url = authorizeUrl(app, state, await challengeOf(verifier));
  const channel = new BroadcastChannel(CHANNEL);
  const popup = window.open(url, CHANNEL, 'popup,width=640,height=760');
  if (!popup) {
    channel.close();
    throw new Error('popup-blocked');
  }
  const code = await new Promise<string>((resolve, reject) => {
    const done = (): void => {
      channel.close();
      window.removeEventListener('message', onWindow);
    };
    const take = (d: Partial<OAuthReturn> | null): void => {
      if (d?.type !== CHANNEL || d.state !== state) return;
      done();
      if (d.code) resolve(d.code);
      else reject(new Error(d.error || 'access_denied'));
    };
    const onWindow = (e: MessageEvent): void => {
      if (e.origin === location.origin) take(e.data as Partial<OAuthReturn>);
    };
    channel.onmessage = (e) => take(e.data as Partial<OAuthReturn>);
    window.addEventListener('message', onWindow);
    signal?.addEventListener('abort', () => {
      done();
      try {
        popup.close();
      } catch {
        /* already cut from this window */
      }
      reject(new Error('closed'));
    });
  });
  return exchangeCode(app, code, verifier, fetchFn);
}

/**
 * Called first when the application loads: in the window a forge sent back
 * (`?code=…&state=…`), the code goes to the window that opened it, and this
 * one closes (or says it can be closed). True when the page was such a return.
 */
export function handleOAuthReturn(win: Window = window): boolean {
  const q = new URLSearchParams(win.location.search);
  const state = q.get('state');
  if (!state || !(q.has('code') || q.has('error'))) return false;
  const message: OAuthReturn = { type: CHANNEL, state, ...(q.get('code') ? { code: q.get('code')! } : {}), ...(q.get('error') ? { error: q.get('error')! } : {}) };
  try {
    const channel = new BroadcastChannel(CHANNEL);
    channel.postMessage(message);
    channel.close();
  } catch {
    /* no channel: the opener below */
  }
  try {
    (win.opener as Window | null)?.postMessage(message, win.location.origin);
  } catch {
    /* cut from the opener */
  }
  // The code is not left in the address.
  win.history.replaceState(null, '', win.location.pathname);
  win.close();
  return true;
}

// --- GIT-022: GitHub's device flow, through the relay -------------------------------

export interface DeviceCode {
  userCode: string;
  verificationUri: string;
}

/** Sign in to GitHub with a code typed on github.com; resolves to the token. */
export async function githubDeviceSignIn(app: GithubApp, onCode: (code: DeviceCode) => void, opts: { fetchFn?: FetchFn; signal?: AbortSignal; sleep?: (ms: number) => Promise<void> } = {}): Promise<string> {
  const fetchFn = opts.fetchFn ?? fetch;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const relay = app.relay.replace(/\/+$/, '');
  const post = async (path: string, fields: Record<string, string>): Promise<Record<string, unknown>> => {
    const res = await fetchFn(`${relay}${path}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString(), ...(opts.signal ? { signal: opts.signal } : {}) });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) throw new Error(String(body.error ?? res.status));
    return body;
  };
  const start = await post('/device/code', { client_id: app.clientId });
  const deviceCode = String(start.device_code ?? '');
  if (!deviceCode) throw new Error(String(start.error ?? 'no_device_code'));
  onCode({ userCode: String(start.user_code), verificationUri: String(start.verification_uri ?? 'https://github.com/login/device') });
  let interval = Math.max(5, Number(start.interval) || 5) * 1000;
  const until = Date.now() + (Number(start.expires_in) || 900) * 1000;
  while (Date.now() < until) {
    await sleep(interval);
    if (opts.signal?.aborted) throw new Error('closed');
    const r = await post('/device/token', { client_id: app.clientId, device_code: deviceCode, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' });
    if (typeof r.access_token === 'string') return r.access_token;
    if (r.error === 'authorization_pending') continue;
    if (r.error === 'slow_down') {
      interval = (Number(r.interval) || interval / 1000 + 5) * 1000;
      continue;
    }
    throw new Error(String(r.error ?? 'device_flow_failed'));
  }
  throw new Error('expired_token');
}

/** GIT-022: where the user chooses the repositories the GitHub App may use. */
export const installUrl = (app: GithubApp): string => `https://github.com/apps/${encodeURIComponent(app.slug)}/installations/new`;
