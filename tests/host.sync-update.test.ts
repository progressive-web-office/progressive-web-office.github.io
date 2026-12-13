/**
 * EMBED-027: the WebDAV sync settings view of a host's vault, and its
 * palette command; EMBED-028: the app update trigger of a host.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '../src/i18n';
import { syncConflictLines, syncErrorMessage, syncLabel, syncStatusMessage, syncSummaryMessage, validateWebdavUrl, type SyncHost } from '../src/host/sync-model';
import { SyncSettingsView, syncNow } from '../src/host/sync-view';
import { shortCommit, updateErrorMessage, updateReportMessage, type UpdateHost } from '../src/host/update-model';
import { AppUpdateView, updateApp } from '../src/host/update-view';

afterEach(() => setLocale('en'));

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('EMBED-027 the address of the collection', () => {
  it('accepts an absolute HTTPS address and ends it with a slash', () => {
    expect(validateWebdavUrl(' https://dav.example.org/vault ')).toEqual({ ok: true, url: 'https://dav.example.org/vault/' });
    expect(validateWebdavUrl('https://dav.example.org/vault/')).toEqual({ ok: true, url: 'https://dav.example.org/vault/' });
    expect(validateWebdavUrl('https://dav.example.org')).toEqual({ ok: true, url: 'https://dav.example.org/' });
    expect(validateWebdavUrl('https://dav.example.org/v?x=1')).toEqual({ ok: true, url: 'https://dav.example.org/v/?x=1' });
  });

  it('says why it refuses an empty, relative or unencrypted address', () => {
    expect(validateWebdavUrl('')).toEqual({ ok: false, message: expect.stringMatching(/address/i) });
    expect(validateWebdavUrl('dav.example.org/vault')).toEqual({ ok: false, message: expect.stringMatching(/not a valid address/i) });
    expect(validateWebdavUrl('http://dav.example.org/vault')).toEqual({ ok: false, message: expect.stringMatching(/https:\/\//) });
    expect(validateWebdavUrl('ftp://dav.example.org/')).toMatchObject({ ok: false });
  });
});

describe('EMBED-027 the sentences', () => {
  it('describes the state', () => {
    expect(syncStatusMessage({ configured: false })).toBe('This vault is not synchronised.');
    expect(syncStatusMessage({ configured: true, url: 'https://d.example/v/', username: 'ann' })).toBe('Synchronised with https://d.example/v/ (ann).');
    expect(syncStatusMessage({ configured: true, url: 'https://d.example/v/' })).toBe('Synchronised with https://d.example/v/.');
    setLocale('fr');
    expect(syncStatusMessage({ configured: false })).toBe('Ce coffre n’est pas synchronisé.');
  });

  it('sums up a synchronisation, with plurals', () => {
    const s = { uploaded: 2, downloaded: 1, deletedLocal: 1, deletedRemote: 3, conflicts: [{ path: 'a.md', copy: 'a (c).md' }] };
    expect(syncSummaryMessage(s)).toBe('2 files sent, 1 file received, 1 file deleted on this device, 3 files deleted on the server, 1 conflict (both versions kept).');
    expect(syncSummaryMessage({ uploaded: 0, downloaded: 0, deletedLocal: 0, deletedRemote: 0, conflicts: [] })).toBe('Already up to date: nothing to transfer.');
    expect(syncSummaryMessage(undefined)).toBe('Synchronisation finished.');
    setLocale('fr');
    expect(syncSummaryMessage({ ...s, uploaded: 1, conflicts: [] })).toBe('1 fichier envoyé, 1 fichier reçu, 1 fichier supprimé sur cet appareil, 3 fichiers supprimés sur le serveur.');
    setLocale('zh');
    expect(syncSummaryMessage({ ...s, conflicts: [] })).toMatch(/2.*1.*1.*3.*。$/);
  });

  it('lists the conflicts as path → copy', () => {
    expect(syncConflictLines({ uploaded: 0, downloaded: 0, deletedLocal: 0, deletedRemote: 0, conflicts: [{ path: 'a.md', copy: 'a (2026-12-13 09:41).md' }, { path: 'b.md' }] })).toEqual([
      'a.md → a (2026-12-13 09:41).md',
      'b.md (remote version restored)',
    ]);
    expect(syncConflictLines(undefined)).toEqual([]);
  });

  it('turns every error code into a message in the language, and an unknown one into the general message', () => {
    const codes = ['no_vault', 'not_a_folder', 'read_only', 'not_configured', 'not_https', 'too_long', 'unauthorized', 'not_found', 'network', 'invalid', 'local', 'path', 'failed'];
    const general = syncErrorMessage('what');
    expect(general).toBe('The synchronisation failed.');
    expect(syncErrorMessage(undefined)).toBe(general);
    const messages = codes.map((c) => syncErrorMessage(c));
    for (const [i, m] of messages.entries()) {
      expect(m, codes[i]).not.toMatch(/hostsync\./);
      if (codes[i] !== 'failed') expect(m, codes[i]).not.toBe(general);
    }
    expect(new Set(messages).size).toBe(codes.length);
    setLocale('fr');
    expect(syncErrorMessage('unauthorized')).toMatch(/refus/);
    setLocale('zh');
    expect(syncErrorMessage('unauthorized')).not.toBe(messages[codes.indexOf('unauthorized')]);
  });

  it('labels a synchronisation by the local date and time', () => {
    expect(syncLabel(new Date(2026, 11, 13, 9, 41, 7))).toBe('2026-12-13 09:41');
    expect(syncLabel(new Date(2027, 0, 2, 23, 5))).toBe('2027-01-02 23:05');
  });
});

describe('EMBED-028 the sentences', () => {
  it('shortens a commit to 10 characters', () => {
    expect(shortCommit('0123456789abcdef0123456789abcdef01234567')).toBe('0123456789');
    expect(shortCommit('v1.2')).toBe('v1.2');
    expect(shortCommit(undefined)).toBe('');
  });

  it('describes the report', () => {
    expect(updateReportMessage({ status: 'upToDate', commit: '0123456789abcdef' })).toBe('Already up to date (version 0123456789).');
    expect(updateReportMessage({ status: 'installing', commit: 'fedcba9876543210' })).toBe('New version fedcba9876 downloaded and checked: the installation is starting.');
    setLocale('fr');
    expect(updateReportMessage({ status: 'upToDate', commit: '0123456789abcdef' })).toBe('Déjà à jour (version 0123456789).');
  });

  it('turns every error code into a message, and an unknown one into the general message', () => {
    const codes = ['android_only', 'manifest', 'invalid', 'download', 'corrupt', 'too_large', 'cache', 'write', 'no_file', 'no_activity', 'join', 'failed'];
    const general = updateErrorMessage('what');
    expect(general).toBe('The update failed.');
    const messages = codes.map((c) => updateErrorMessage(c));
    for (const [i, m] of messages.entries()) if (codes[i] !== 'failed') expect(m, codes[i]).not.toBe(general);
    expect(new Set(messages).size).toBe(codes.length);
  });
});

/** A host whose answers the test sets, recording its calls. */
type FakeSync = SyncHost & { config: { url: string; username: string } | null };
function fakeSync(over: Partial<SyncHost> = {}): FakeSync {
  const host: FakeSync = {
    config: null,
    status: vi.fn(async () => (host.config ? { configured: true, ...host.config } : { configured: false })),
    save: vi.fn(async ({ url, username }: { url: string; username: string; password: string }) => {
      host.config = { url, username };
      return { ok: true as const };
    }),
    forget: vi.fn(async () => {
      host.config = null;
      return { ok: true as const };
    }),
    sync: vi.fn(async (_label: string) => ({ ok: true as const, summary: { uploaded: 1, downloaded: 0, deletedLocal: 0, deletedRemote: 0, conflicts: [{ path: 'a.md', copy: 'a (x).md' }] } })),
    ...over,
  };
  return host;
}

const parts = (view: SyncSettingsView) => {
  // Mounted, as a host does: a form outside the document is not submitted.
  document.body.replaceChildren(view.element);
  const q = <T extends Element>(s: string) => view.element.querySelector<T>(s)!;
  const buttons = [...view.element.querySelectorAll('button')];
  const named = (name: string) => buttons.find((b) => b.textContent === name)!;
  return {
    state: q<HTMLElement>('.host-sync-state'),
    url: q<HTMLInputElement>('input[type=url]'),
    user: q<HTMLInputElement>('input[autocomplete=username]'),
    password: q<HTMLInputElement>('input[type=password]'),
    result: q<HTMLElement>('[role=status]'),
    conflicts: () => [...view.element.querySelectorAll('.host-sync-conflicts li')].map((li) => li.textContent),
    save: named('Save'),
    forget: named('Forget'),
    sync: named('Synchronise now'),
  };
};

describe('EMBED-027 SyncSettingsView', () => {
  it('shows the state, labelled fields, the buttons and a polite result area', async () => {
    const host = fakeSync();
    host.config = { url: 'https://d.example/v/', username: 'ann' };
    const view = new SyncSettingsView(host);
    await flush();
    const p = parts(view);
    expect(p.state.textContent).toBe('Synchronised with https://d.example/v/ (ann).');
    expect(p.url.value).toBe('https://d.example/v/');
    expect(p.user.value).toBe('ann');
    expect(p.password.value).toBe('');
    expect(p.password.getAttribute('autocomplete')).toBe('new-password');
    for (const input of [p.url, p.user, p.password]) expect(input.closest('label')?.textContent).toBeTruthy();
    expect(p.result.getAttribute('aria-live')).toBe('polite');
    expect(p.save && p.forget && p.sync).toBeTruthy();
  });

  it('refuses an http address in the page, without calling the host', async () => {
    const host = fakeSync();
    const view = new SyncSettingsView(host);
    await flush();
    const p = parts(view);
    p.url.value = 'http://d.example/v';
    p.save.click();
    await flush();
    expect(host.save).not.toHaveBeenCalled();
    expect(p.result.textContent).toMatch(/https:\/\//);
    expect(p.result.classList.contains('error')).toBe(true);
  });

  it('saves with the trailing slash, empties the password and reads the state again', async () => {
    const host = fakeSync();
    const view = new SyncSettingsView(host);
    await flush();
    const p = parts(view);
    p.url.value = 'https://d.example/v';
    p.user.value = 'ann';
    p.password.value = 'secret';
    p.save.click();
    expect(p.save.disabled && p.forget.disabled && p.sync.disabled).toBe(true);
    await flush();
    await flush();
    expect(host.save).toHaveBeenCalledWith({ url: 'https://d.example/v/', username: 'ann', password: 'secret' });
    expect(p.password.value).toBe('');
    expect(host.status).toHaveBeenCalledTimes(2);
    expect(p.state.textContent).toBe('Synchronised with https://d.example/v/ (ann).');
    expect(p.result.textContent).toBe('Saved.');
    expect(p.save.disabled || p.forget.disabled || p.sync.disabled).toBe(false);
  });

  it('keeps the password and tells the error when the host refuses', async () => {
    const host = fakeSync({ save: vi.fn(async () => ({ ok: false as const, error: 'not_found' })) });
    const view = new SyncSettingsView(host);
    await flush();
    const p = parts(view);
    p.url.value = 'https://d.example/v/';
    p.password.value = 'secret';
    p.save.click();
    await flush();
    await flush();
    expect(p.result.textContent).toBe(syncErrorMessage('not_found'));
    expect(p.password.value).toBe('secret');
  });

  it('forgets and reads the state again', async () => {
    const host = fakeSync();
    host.config = { url: 'https://d.example/v/', username: 'ann' };
    const view = new SyncSettingsView(host);
    await flush();
    const p = parts(view);
    p.forget.click();
    await flush();
    await flush();
    expect(host.forget).toHaveBeenCalled();
    expect(p.state.textContent).toBe('This vault is not synchronised.');
    expect(p.url.value).toBe('');
  });

  it('synchronises with the date and time as label, and shows the summary and the conflicts', async () => {
    const host = fakeSync();
    const view = new SyncSettingsView(host);
    await flush();
    const p = parts(view);
    p.sync.click();
    await flush();
    expect(host.sync).toHaveBeenCalledWith(expect.stringMatching(/^\d{4}-\d\d-\d\d \d\d:\d\d$/));
    expect(p.result.textContent).toBe('1 file sent, 1 conflict (both versions kept).');
    expect(p.conflicts()).toEqual(['a.md → a (x).md']);
  });

  it('tells the general message when a host method throws or rejects, without an unhandled rejection', async () => {
    const host = fakeSync({
      sync: vi.fn(() => Promise.reject(new Error('boom'))),
      forget: vi.fn(() => {
        throw new Error('boom');
      }),
    });
    const view = new SyncSettingsView(host);
    await flush();
    const p = parts(view);
    p.sync.click();
    await flush();
    expect(p.result.textContent).toBe('The synchronisation failed.');
    expect(p.sync.disabled).toBe(false);
    p.forget.click();
    await flush();
    expect(p.result.textContent).toBe('The synchronisation failed.');
  });

  it('says so when the state cannot be read', async () => {
    const view = new SyncSettingsView(fakeSync({ status: vi.fn(() => Promise.reject(new Error('x'))) }));
    await flush();
    expect(parts(view).state.textContent).toBe('The state of the synchronisation could not be read.');
  });

  it('refresh() reads the state again, redraws it and clears the old result', async () => {
    const host = fakeSync();
    const view = new SyncSettingsView(host);
    await flush();
    const p = parts(view);
    p.sync.click();
    await flush();
    expect(p.conflicts()).toHaveLength(1);
    host.config = { url: 'https://other.example/w/', username: 'bob' };
    const done = view.refresh();
    expect(done).toBeInstanceOf(Promise);
    await done;
    expect(host.status).toHaveBeenCalledTimes(2);
    expect(p.state.textContent).toBe('Synchronised with https://other.example/w/ (bob).');
    expect(p.url.value).toBe('https://other.example/w/');
    expect(p.result.textContent).toBe('');
    expect(p.conflicts()).toEqual([]);
  });
});

describe('EMBED-027 syncNow', () => {
  it('resolves with the message and the conflict lines', async () => {
    const host = fakeSync();
    await expect(syncNow(host)).resolves.toEqual({ ok: true, message: '1 file sent, 1 conflict (both versions kept).', lines: ['a.md → a (x).md'] });
    expect(host.sync).toHaveBeenCalledWith(expect.stringMatching(/^\d{4}-\d\d-\d\d \d\d:\d\d$/));
  });

  it('resolves with the error, or the general message when the host rejects', async () => {
    await expect(syncNow(fakeSync({ sync: vi.fn(async () => ({ ok: false as const, error: 'network' })) }))).resolves.toEqual({ ok: false, message: syncErrorMessage('network'), lines: [] });
    await expect(syncNow(fakeSync({ sync: vi.fn(() => Promise.reject(new Error('x'))) }))).resolves.toEqual({ ok: false, message: 'The synchronisation failed.', lines: [] });
  });
});

describe('EMBED-028 AppUpdateView and updateApp', () => {
  const answering = (answer: () => unknown): UpdateHost => ({ update: vi.fn(answer) as UpdateHost['update'] });

  it('draws the button and tells the report, the button disabled meanwhile', async () => {
    let release!: (v: unknown) => void;
    const host = answering(() => new Promise((r) => (release = r)));
    const view = new AppUpdateView(host);
    const btn = view.element.querySelector('button')!;
    const result = view.element.querySelector('[role=status]')!;
    expect(btn.textContent).toBe('Update the app');
    btn.click();
    expect(btn.disabled).toBe(true);
    release({ ok: true, report: { status: 'installing', commit: 'abcdef0123456789' } });
    await flush();
    expect(result.textContent).toBe('New version abcdef0123 downloaded and checked: the installation is starting.');
    expect(btn.disabled).toBe(false);
  });

  it('tells an error code, and the general message when the host throws', async () => {
    const view = new AppUpdateView(answering(async () => ({ ok: false, error: 'corrupt' })));
    view.element.querySelector('button')!.click();
    await flush();
    expect(view.element.querySelector('[role=status]')!.textContent).toBe(updateErrorMessage('corrupt'));
    const thrown = new AppUpdateView(
      answering(() => {
        throw new Error('x');
      }),
    );
    thrown.element.querySelector('button')!.click();
    await flush();
    expect(thrown.element.querySelector('[role=status]')!.textContent).toBe('The update failed.');
  });

  it('is in French in French', () => {
    setLocale('fr');
    expect(new AppUpdateView(answering(async () => ({ ok: true }))).element.querySelector('button')!.textContent).toBe('Mettre à jour l’app');
  });

  it('updateApp resolves with the message', async () => {
    await expect(updateApp(answering(async () => ({ ok: true, report: { status: 'upToDate', commit: '0123456789abcdef' } })))).resolves.toEqual({ ok: true, message: 'Already up to date (version 0123456789).' });
    await expect(updateApp(answering(async () => ({ ok: false, error: 'android_only' })))).resolves.toEqual({ ok: false, message: updateErrorMessage('android_only') });
    await expect(updateApp(answering(() => Promise.reject(new Error('x'))))).resolves.toEqual({ ok: false, message: 'The update failed.' });
  });
});
