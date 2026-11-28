import { expect, test, type Page, type Route } from '@playwright/test';
import { openApp } from './helpers';

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: { 'access-control-allow-origin': '*' } });

async function addAccountForm(page: Page) {
  await page.getByRole('button', { name: 'Open from repository…' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Open from repository' });
  await dialog.getByRole('button', { name: 'Add account' }).click();
  return dialog;
}

test('GitHub: the page of a new token opens pre-filled, and the token is pasted (GIT-019)', async ({ page, context }) => {
  const errors = await openApp(page);
  const dialog = await addAccountForm(page);
  const link = dialog.getByRole('link', { name: 'Create the access on GitHub (pre-filled)' });
  const url = new URL((await link.getAttribute('href'))!);
  expect(url.origin + url.pathname).toBe('https://github.com/settings/personal-access-tokens/new');
  expect(Object.fromEntries(url.searchParams)).toMatchObject({ name: 'Progressive Web Office', expires_in: '90', contents: 'write', pull_requests: 'write' });
  await expect(link).toHaveAttribute('target', '_blank');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate(() => navigator.clipboard.writeText('github_pat_from_the_clipboard'));
  await dialog.getByRole('button', { name: 'Paste the token' }).click();
  await expect(dialog.getByLabel('Personal access token')).toHaveValue('github_pat_from_the_clipboard');
  expect(errors).toEqual([]);
});

test('GitLab: signing in in the window of gitlab.com, the code exchanged without a secret (GIT-020)', async ({ page, context }) => {
  const errors = await openApp(page);
  let tokenRequest: Record<string, string> = {};
  let projectsAuth: string | undefined;
  // The forge: its page of authorisation sends the user back to the application, with a code.
  await context.route('https://gitlab.com/oauth/authorize**', (route) => {
    const q = new URL(route.request().url()).searchParams;
    expect(q.get('code_challenge_method')).toBe('S256');
    return route.fulfill({ status: 302, headers: { location: `${q.get('redirect_uri')}?code=the-code&state=${q.get('state')}` } });
  });
  await context.route('https://gitlab.com/oauth/token', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST' } });
    tokenRequest = Object.fromEntries(new URLSearchParams(route.request().postData() ?? ''));
    return json(route, { access_token: 'gl-access', refresh_token: 'gl-refresh', expires_in: 7200, token_type: 'Bearer' });
  });
  await context.route('https://gitlab.com/api/v4/**', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type' } });
    projectsAuth = route.request().headers().authorization;
    return json(route, [{ id: 1, path_with_namespace: 'me/notes', default_branch: 'main', visibility: 'private' }]);
  });
  const dialog = await addAccountForm(page);
  await dialog.getByLabel('Provider').selectOption('gitlab');
  const popup = page.waitForEvent('popup');
  await dialog.getByRole('button', { name: 'Sign in with GitLab' }).click();
  const win = await popup;
  await win.waitForEvent('close', { timeout: 20_000 });
  await expect(dialog.getByLabel('Repository', { exact: true })).toContainText('me/notes', { timeout: 20_000 });
  expect(tokenRequest).toMatchObject({ client_id: 'd2202593d7a9286e7c7523a01babeac7fc55bbf790e932d2f3c47439378e90e1', grant_type: 'authorization_code', code: 'the-code', redirect_uri: 'http://localhost:4173/' });
  expect(tokenRequest.code_verifier).toMatch(/^[A-Za-z0-9_-]{64}$/);
  expect(tokenRequest.client_secret).toBeUndefined();
  expect(projectsAuth).toBe('Bearer gl-access');
  expect(errors).toEqual([]);
});

test('GitHub: signing in with a code typed on github.com, through the relay (GIT-022)', async ({ page }) => {
  const errors = await openApp(page);
  await page.evaluate(() => localStorage.setItem('pwo.git.githubApp', JSON.stringify({ relay: 'https://relay.example' })));
  let polls = 0;
  await page.route('https://relay.example/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/device/code') return json(route, { device_code: 'dc', user_code: 'WDJB-MJHT', verification_uri: 'https://github.com/login/device', interval: 1, expires_in: 900 });
    polls++;
    return json(route, polls < 2 ? { error: 'authorization_pending' } : { access_token: 'ghu_device', token_type: 'bearer' });
  });
  let auth: string | undefined;
  await page.route('https://api.github.com/**', (route) => {
    auth = route.request().headers().authorization;
    return json(route, []);
  });
  const dialog = await addAccountForm(page);
  await dialog.getByRole('button', { name: 'Sign in with GitHub' }).click();
  const device = page.getByRole('dialog', { name: 'Sign in with GitHub' });
  await expect(device.locator('.git-device-code')).toHaveText('WDJB-MJHT');
  await expect(device.getByRole('link', { name: 'Open github.com/login/device' })).toHaveAttribute('href', 'https://github.com/login/device');
  await expect(device).toBeHidden({ timeout: 30_000 });
  expect(auth).toBe('Bearer ghu_device');
  // The App sees no repository yet: the page where the user chooses them.
  await expect(dialog.getByRole('link', { name: 'Choose its repositories on GitHub' })).toHaveAttribute('href', 'https://github.com/apps/progressive-web-office/installations/new');
  expect(errors).toEqual([]);
});

test('Codeberg: signing in in its window, with a word that the whole account is given (GIT-021)', async ({ page, context }) => {
  const errors = await openApp(page);
  let tokenRequest: Record<string, string> = {};
  let auth: string | undefined;
  await context.route('https://codeberg.org/login/oauth/authorize**', (route) => {
    const q = new URL(route.request().url()).searchParams;
    return route.fulfill({ status: 303, headers: { location: `${q.get('redirect_uri')}?code=cb-code&state=${q.get('state')}` } });
  });
  await context.route('https://codeberg.org/login/oauth/access_token', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST' } });
    tokenRequest = Object.fromEntries(new URLSearchParams(route.request().postData() ?? ''));
    return json(route, { access_token: 'cb-access', refresh_token: 'cb-refresh', expires_in: 3600 });
  });
  await context.route('https://codeberg.org/api/v1/**', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, accept' } });
    auth = route.request().headers().authorization;
    return json(route, [{ full_name: 'me/notes', default_branch: 'main', private: true }]);
  });
  const dialog = await addAccountForm(page);
  await dialog.getByLabel('Provider').selectOption('gitea');
  await expect(dialog.getByText('Codeberg gives the application access to your whole account')).toBeVisible();
  const popup = page.waitForEvent('popup');
  await dialog.getByRole('button', { name: 'Sign in with Codeberg' }).click();
  await (await popup).waitForEvent('close', { timeout: 20_000 });
  await expect(dialog.getByLabel('Repository', { exact: true })).toContainText('me/notes', { timeout: 20_000 });
  expect(tokenRequest).toMatchObject({ client_id: '16438fad-0221-45cd-9649-b7ea993e1045', grant_type: 'authorization_code', code: 'cb-code' });
  expect(auth).toBe('Bearer cb-access');
  expect(errors).toEqual([]);
});
