/**
 * The ways to sign in to a forge, above the access token typed by hand:
 * GIT-019 (GitHub's token page pre-filled, then the token pasted), GIT-020
 * and GIT-021 (GitLab, Codeberg and forges of one's own, in a window of the
 * forge), GIT-022 (GitHub, with a code typed on github.com).
 */
import { button, h } from '../app/dom';
import { t } from '../i18n';
import type { GitAccount } from './accounts';
import type { GitProvider } from './types';
import { appFor, githubApp, githubDeviceSignIn, installUrl, rememberApp, signInWithPopup, tokenTemplateUrl, type DeviceCode, type ForgeApp, type GithubApp } from './oauth';
import { hostOfApi, providerName } from './url';

export interface SignedIn {
  token: string;
  oauth?: GitAccount['oauth'];
}

export interface SignInOptions {
  provider: GitProvider;
  apiUrl: string;
  /** The owner of the repository the token is for (GIT-019). */
  owner?: string;
  /** Where windows open. */
  host: HTMLElement;
  /** The token field, filled from the clipboard (GIT-019). */
  setToken(token: string): void;
  signedIn(value: SignedIn): void;
  status(text: string, error?: boolean): void;
}

const siteOf = (apiUrl: string): string | undefined => {
  try {
    return hostOfApi(apiUrl.trim());
  } catch {
    return undefined;
  }
};

/** What a failed sign-in says. */
function failure(err: unknown): string {
  const m = (err as Error).message;
  if (m === 'popup-blocked') return t('git.popupBlocked');
  if (m === 'closed') return t('git.signInCancelled');
  if (m === 'access_denied') return t('git.signInDenied');
  if (m === 'expired_token') return t('git.codeExpired');
  return t('git.signInFailed', { message: m });
}

/** The sign-in buttons for a provider and a site, or nothing to offer there. */
export function signInSection(o: SignInOptions): HTMLElement {
  const box = h('div', { class: 'git-sign-in' });
  const site = siteOf(o.apiUrl);
  if (!site) return box;
  if (o.provider === 'github') {
    const app = site === 'github.com' ? githubApp() : undefined;
    if (app) box.append(button(t('git.signInWith', { name: 'GitHub' }), () => void deviceSignIn(o, app), { className: 'primary git-sign-in-button' }));
    // GIT-019: the token page, filled in; the user generates and pastes.
    if (site === 'github.com') {
      const url = tokenTemplateUrl({ name: 'Progressive Web Office', description: t('git.templateDescription'), ...(o.owner ? { owner: o.owner } : {}) });
      box.append(
        h('div', { class: 'git-one-click' },
          h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', class: 'button' }, t('git.oneClick')),
          button(t('git.pasteToken'), async () => {
            try {
              const text = (await navigator.clipboard.readText()).trim();
              if (text) o.setToken(text);
              else o.status(t('git.clipboardEmpty'), true);
            } catch {
              o.status(t('git.clipboardRefused'), true);
            }
          }),
        ),
        h('p', { class: 'hint' }, t('git.oneClickHint')),
      );
    }
    return box;
  }
  const app = appFor(o.provider, site);
  const name = site === 'gitlab.com' ? 'GitLab' : site === 'codeberg.org' ? 'Codeberg' : site;
  const start = (a: ForgeApp): void => {
    o.status(t('git.signingIn', { name }));
    void signInWithPopup(a)
      .then((tokens) => o.signedIn({ token: tokens.accessToken, oauth: { clientId: a.clientId, ...(tokens.refreshToken ? { refreshToken: tokens.refreshToken } : {}), ...(tokens.expiresAt ? { expiresAt: tokens.expiresAt } : {}) } }))
      .catch((err: unknown) => o.status(failure(err), true));
  };
  if (app) {
    box.append(button(t('git.signInWith', { name }), () => start(app), { className: 'primary git-sign-in-button' }));
    // GIT-021: Forgejo and Gitea give the application the whole account.
    if (o.provider === 'gitea') box.append(h('p', { class: 'hint' }, t('git.wholeAccount', { name })));
    return box;
  }
  // GIT-020, GIT-021: a forge of one's own, its administrator having registered the application.
  const id = h('input', { type: 'text', spellcheck: 'false', 'aria-label': t('git.ownAppId'), size: '34' });
  box.append(
    h('details', { class: 'git-own-app' },
      h('summary', {}, t('git.ownApp', { name: providerName(o.provider) })),
      h('p', { class: 'hint' }, t('git.ownAppHint', { redirect: new URL('./', document.baseURI).href })),
      h('label', {}, `${t('git.ownAppId')} `, id),
      button(t('git.signInWith', { name }), () => {
        const clientId = id.value.trim();
        if (!clientId) return void id.focus();
        const own: ForgeApp = { provider: o.provider as ForgeApp['provider'], host: site, clientId };
        rememberApp(own);
        start(own);
      }),
    ),
  );
  return box;
}

/** GIT-022: the code shown, typed on github.com; the token once the user approved. */
async function deviceSignIn(o: SignInOptions, app: GithubApp): Promise<void> {
  const controller = new AbortController();
  const dialog = h('dialog', { class: 'dialog git-device-dialog', 'aria-labelledby': 'git-device-title' });
  const code = h('p', { class: 'git-device-code', 'aria-live': 'polite' }, '…');
  const status = h('p', { class: 'hint', role: 'status', 'aria-live': 'polite' }, t('git.deviceAsking'));
  const link = h('a', { target: '_blank', rel: 'noopener noreferrer', class: 'button primary', hidden: true }, t('git.deviceOpen'));
  const copy = button(t('git.deviceCopy'), () => void navigator.clipboard?.writeText(code.textContent ?? ''));
  copy.hidden = true;
  const close = (): void => {
    controller.abort();
    dialog.close();
    dialog.remove();
  };
  dialog.append(
    h('h2', { id: 'git-device-title' }, t('git.signInWith', { name: 'GitHub' })),
    h('p', {}, t('git.deviceStep')),
    code,
    h('div', { class: 'dialog-actions start' }, copy, link),
    status,
    h('p', { class: 'hint' }, t('git.deviceRepos')),
    h('div', { class: 'dialog-actions' }, button(t('common.cancel'), close)),
  );
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });
  o.host.append(dialog);
  dialog.showModal();
  try {
    const token = await githubDeviceSignIn(
      app,
      (c: DeviceCode) => {
        code.textContent = c.userCode;
        link.href = c.verificationUri;
        link.hidden = false;
        copy.hidden = false;
        status.textContent = t('git.deviceWaiting');
      },
      { signal: controller.signal },
    );
    close();
    o.signedIn({ token, oauth: { clientId: app.clientId } });
  } catch (err) {
    if (controller.signal.aborted) return;
    status.textContent = failure(err);
    status.classList.add('error');
  }
}

/** GIT-022: when the App sees no repository yet, the page where the user chooses them. */
export function chooseRepositories(): HTMLElement | null {
  const app = githubApp();
  return app ? h('p', { class: 'hint' }, t('git.noRepoYet'), ' ', h('a', { href: installUrl(app), target: '_blank', rel: 'noopener noreferrer' }, t('git.chooseRepos'))) : null;
}
