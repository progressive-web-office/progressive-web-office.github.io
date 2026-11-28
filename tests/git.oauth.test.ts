import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appFor, authorizeUrl, challengeOf, exchangeCode, githubApp, githubDeviceSignIn, handleOAuthReturn, newVerifier, rememberApp, renewToken, tokenTemplateUrl, type ForgeApp } from '../src/git/oauth';
import { addAccount, clientFor, loadAccounts } from '../src/git/accounts';

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const GITLAB: ForgeApp = { provider: 'gitlab', host: 'gitlab.com', clientId: 'gl-app' };
const CODEBERG: ForgeApp = { provider: 'gitea', host: 'codeberg.org', clientId: 'cb-app' };

beforeEach(() => localStorage.clear());

describe('GIT-019 the page of a new GitHub token, pre-filled', () => {
  it('fills the name, the description, the owner, the rights and 90 days', () => {
    const url = new URL(tokenTemplateUrl({ name: 'Progressive Web Office', description: 'Open and save documents', owner: 'my-org' }));
    expect(url.origin + url.pathname).toBe('https://github.com/settings/personal-access-tokens/new');
    expect(Object.fromEntries(url.searchParams)).toEqual({ name: 'Progressive Web Office', description: 'Open and save documents', expires_in: '90', contents: 'write', pull_requests: 'write', target_name: 'my-org' });
    expect(new URL(tokenTemplateUrl({ name: 'x'.repeat(60), description: 'd' })).searchParams.get('name')).toHaveLength(40);
    expect(new URL(tokenTemplateUrl({ name: 'n', description: 'd' })).searchParams.has('target_name')).toBe(false);
  });
});

describe('GIT-020, GIT-021 the authorisation code with PKCE', () => {
  it('makes verifiers and S256 challenges (RFC 7636)', async () => {
    expect(await challengeOf('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
    const v = newVerifier();
    expect(v).toMatch(/^[A-Za-z0-9_-]{64}$/);
    expect(newVerifier()).not.toBe(v);
  });

  it('sends the user to the forge, with the challenge, no secret', () => {
    const gl = new URL(authorizeUrl(GITLAB, 'st', 'ch', 'https://pwo.example/'));
    expect(gl.origin + gl.pathname).toBe('https://gitlab.com/oauth/authorize');
    expect(Object.fromEntries(gl.searchParams)).toEqual({ client_id: 'gl-app', redirect_uri: 'https://pwo.example/', response_type: 'code', state: 'st', code_challenge: 'ch', code_challenge_method: 'S256', scope: 'api' });
    const cb = new URL(authorizeUrl(CODEBERG, 'st', 'ch', 'https://pwo.example/'));
    expect(cb.origin + cb.pathname).toBe('https://codeberg.org/login/oauth/authorize');
    expect(cb.searchParams.has('scope')).toBe(false);
  });

  it('exchanges the code with the verifier, and renews with the refresh token', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => json({ access_token: 'at', refresh_token: 'rt', expires_in: 7200 }));
    const tokens = await exchangeCode(GITLAB, 'the-code', 'the-verifier', fetchFn, 'https://pwo.example/');
    expect(tokens.accessToken).toBe('at');
    expect(tokens.refreshToken).toBe('rt');
    expect(tokens.expiresAt! - Date.now()).toBeGreaterThan(7100_000);
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe('https://gitlab.com/oauth/token');
    expect(Object.fromEntries(new URLSearchParams(String(init!.body)))).toEqual({ client_id: 'gl-app', grant_type: 'authorization_code', code: 'the-code', redirect_uri: 'https://pwo.example/', code_verifier: 'the-verifier' });
    await renewToken(CODEBERG, 'rt', fetchFn, 'https://pwo.example/');
    const [url2, init2] = fetchFn.mock.calls[1]!;
    expect(url2).toBe('https://codeberg.org/login/oauth/access_token');
    expect(Object.fromEntries(new URLSearchParams(String(init2!.body)))).toMatchObject({ client_id: 'cb-app', grant_type: 'refresh_token', refresh_token: 'rt' });
    await expect(exchangeCode(GITLAB, 'c', 'v', async () => json({ error: 'invalid_grant', error_description: 'The code is invalid' }, 400))).rejects.toThrow('The code is invalid');
  });

  it('knows the application of a forge of one’s own, given by the user', () => {
    expect(appFor('gitlab', 'git.school.example')).toBeUndefined();
    rememberApp({ provider: 'gitlab', host: 'git.school.example', clientId: 'own-id' });
    expect(appFor('gitlab', 'git.school.example')).toEqual({ provider: 'gitlab', host: 'git.school.example', clientId: 'own-id' });
    expect(appFor('gitea', 'git.school.example')).toBeUndefined();
    rememberApp({ provider: 'gitlab', host: 'git.school.example', clientId: '' });
    expect(appFor('gitlab', 'git.school.example')).toBeUndefined();
  });

  it('hands the code of the window the forge sent back to the application, and closes it', () => {
    const got: unknown[] = [];
    const channel = new BroadcastChannel('pwo-oauth');
    channel.onmessage = (e) => got.push(e.data);
    const opener = { postMessage: vi.fn() };
    const win = { location: { search: '?code=abc&state=xyz', origin: 'https://pwo.example', pathname: '/' }, opener, history: { replaceState: vi.fn() }, close: vi.fn() } as unknown as Window;
    expect(handleOAuthReturn(win)).toBe(true);
    expect(opener.postMessage).toHaveBeenCalledWith({ type: 'pwo-oauth', state: 'xyz', code: 'abc' }, 'https://pwo.example');
    expect(win.close).toHaveBeenCalled();
    expect(win.history.replaceState).toHaveBeenCalledWith(null, '', '/');
    expect(handleOAuthReturn({ ...win, location: { search: '?q=1', origin: '', pathname: '/' } } as unknown as Window)).toBe(false);
    return new Promise<void>((resolve) =>
      setTimeout(() => {
        channel.close();
        expect(got).toEqual([{ type: 'pwo-oauth', state: 'xyz', code: 'abc' }]);
        resolve();
      }, 20),
    );
  });

  it('renews the token of a signed-in account before it expires, and keeps the new one', async () => {
    const created = addAccount({ provider: 'gitlab', apiUrl: 'https://gitlab.com/api/v4', token: 'old', label: 'gitlab.com', oauth: { clientId: 'gl-app', refreshToken: 'rt1', expiresAt: Date.now() - 1000 } });
    const calls: { url: string; auth: string | null }[] = [];
    const fetchFn = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      calls.push({ url, auth: new Headers(init?.headers).get('authorization') });
      if (url.endsWith('/oauth/token')) return json({ access_token: 'new', refresh_token: 'rt2', expires_in: 7200 });
      return json([]);
    });
    await clientFor(loadAccounts().find((a) => a.id === created.id)!, fetchFn).listRepos();
    expect(calls.map((c) => c.url)).toEqual(['https://gitlab.com/oauth/token', 'https://gitlab.com/api/v4/projects?membership=true&simple=true&per_page=100&order_by=last_activity_at']);
    expect(calls[1]!.auth).toBe('Bearer new');
    const kept = loadAccounts().find((a) => a.id === created.id)!;
    expect(kept.token).toBe('new');
    expect(kept.oauth).toMatchObject({ clientId: 'gl-app', refreshToken: 'rt2' });
  });
});

describe('GIT-022 GitHub by a code typed on github.com, through the relay', () => {
  it('offers it once the relay is known', () => {
    expect(githubApp()).toBeUndefined();
    localStorage.setItem('pwo.git.githubApp', JSON.stringify({ relay: 'https://relay.example' }));
    expect(githubApp()).toMatchObject({ clientId: 'Iv23li1wSwIgpY3rrPRE', relay: 'https://relay.example', slug: 'progressive-web-office' });
  });

  it('shows the code, then polls until the user approved, slowing down when asked', async () => {
    const answers = [json({ device_code: 'dc', user_code: 'WDJB-MJHT', verification_uri: 'https://github.com/login/device', interval: 5, expires_in: 900 }), json({ error: 'authorization_pending' }), json({ error: 'slow_down', interval: 10 }), json({ access_token: 'ghu_token' })];
    const fetchFn = vi.fn<typeof fetch>(async () => answers.shift()!);
    const waits: number[] = [];
    const shown: string[] = [];
    const token = await githubDeviceSignIn({ clientId: 'Iv23li1wSwIgpY3rrPRE', relay: 'https://relay.example/', slug: 'pwo' }, (c) => shown.push(c.userCode), { fetchFn, sleep: async (ms) => void waits.push(ms) });
    expect(token).toBe('ghu_token');
    expect(shown).toEqual(['WDJB-MJHT']);
    expect(waits).toEqual([5000, 5000, 10000]);
    expect(fetchFn.mock.calls.map(([u]) => String(u))).toEqual(['https://relay.example/device/code', 'https://relay.example/device/token', 'https://relay.example/device/token', 'https://relay.example/device/token']);
    expect(Object.fromEntries(new URLSearchParams(String(fetchFn.mock.calls[1]![1]!.body)))).toEqual({ client_id: 'Iv23li1wSwIgpY3rrPRE', device_code: 'dc', grant_type: 'urn:ietf:params:oauth:grant-type:device_code' });
  });

  it('says when the user refused', async () => {
    const answers = [json({ device_code: 'dc', user_code: 'C', interval: 5 }), json({ error: 'access_denied' })];
    await expect(githubDeviceSignIn({ clientId: 'c', relay: 'https://r.example', slug: 's' }, () => undefined, { fetchFn: async () => answers.shift()!, sleep: async () => undefined })).rejects.toThrow('access_denied');
  });
});

describe('GIT-020 signing out', () => {
  it('revokes the token of a GitLab sign-in when the account is forgotten', async () => {
    const { forgetAccount } = await import('../src/git/accounts');
    const calls: { url: string; body: string }[] = [];
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (input, init) => (calls.push({ url: String(input), body: String(init?.body) }), new Response('{}', { status: 200 }))));
    const a = addAccount({ provider: 'gitlab', apiUrl: 'https://gitlab.com/api/v4', token: 'tok', label: 'gitlab.com', oauth: { clientId: 'gl-app', refreshToken: 'r' } });
    forgetAccount(a.id);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]!.url).toBe('https://gitlab.com/oauth/revoke');
    expect(Object.fromEntries(new URLSearchParams(calls[0]!.body))).toEqual({ client_id: 'gl-app', token: 'tok' });
    expect(loadAccounts().some((x) => x.id === a.id)).toBe(false);
    vi.unstubAllGlobals();
  });
});
