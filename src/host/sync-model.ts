/**
 * EMBED-027: the WebDAV synchronisation of a host's vault, as the host
 * application gives it (the Ardoisix applications, for example): what the
 * view checks before calling the host, and the sentences it shows. Pure,
 * every string from the catalogs (en, fr, zh).
 */
import { getLocale, t, type MessageKey } from '../i18n';

/** The state of the synchronisation; never the secret. */
export interface SyncStatus {
  configured: boolean;
  url?: string;
  username?: string;
}

/** A file changed on both sides: `copy` is the copy keeping one of them, none when the remote version was restored. */
export interface SyncConflict {
  path: string;
  copy?: string;
}

/** What a synchronisation did. */
export interface SyncSummary {
  uploaded: number;
  downloaded: number;
  deletedLocal: number;
  deletedRemote: number;
  conflicts: SyncConflict[];
}

/** An answer of the host: `error` is a short code (see `syncErrorMessage`). */
export type SyncAnswer = { ok: true } | { ok: false; error?: string };
export type SyncRun = { ok: true; summary?: SyncSummary } | { ok: false; error?: string };

/** EMBED-027: what the host gives the sync settings view and `syncNow`. */
export interface SyncHost {
  status(): SyncStatus | Promise<SyncStatus>;
  save(settings: { url: string; username: string; password: string }): SyncAnswer | Promise<SyncAnswer>;
  forget(): SyncAnswer | Promise<SyncAnswer>;
  /** `label`, the local date and time, names the conflict copies. */
  sync(label: string): SyncRun | Promise<SyncRun>;
}

/**
 * EMBED-027: the address of the collection, absolute and HTTPS only (the
 * credentials never travel in the clear), ending with a slash; or why not.
 */
export function validateWebdavUrl(text: string): { ok: true; url: string } | { ok: false; message: string } {
  const value = String(text ?? '').trim();
  if (!value) return { ok: false, message: t('hostsync.urlMissing') };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, message: t('hostsync.urlInvalid') };
  }
  if (url.protocol !== 'https:') return { ok: false, message: t('hostsync.urlNotHttps') };
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return { ok: true, url: url.href };
}

/** EMBED-027: whether, and where, the vault is synchronised. */
export function syncStatusMessage(status: SyncStatus | null | undefined): string {
  if (!status?.configured) return t('hostsync.notConfigured');
  const url = status.url || t('hostsync.someCollection');
  return status.username ? t('hostsync.configuredUser', { url, user: status.username }) : t('hostsync.configured', { url });
}

/** `{n} …`, by the plural rules of the language (French counts 0 and 1 as one). */
function count(key: 'files' | 'received' | 'deletedLocal' | 'deletedRemote' | 'conflicts', n: number): string {
  const category = new Intl.PluralRules(getLocale()).select(n) === 'one' ? 'one' : 'other';
  return t(`hostsync.${key}.${category}` as MessageKey, { n });
}

/** EMBED-027: what a synchronisation sent, received and deleted, and its conflicts. */
export function syncSummaryMessage(summary: SyncSummary | null | undefined): string {
  if (!summary) return t('hostsync.finished');
  const num = (n: unknown): number => (typeof n === 'number' && n > 0 ? n : 0);
  const parts: string[] = [];
  if (num(summary.uploaded)) parts.push(count('files', num(summary.uploaded)));
  if (num(summary.downloaded)) parts.push(count('received', num(summary.downloaded)));
  if (num(summary.deletedLocal)) parts.push(count('deletedLocal', num(summary.deletedLocal)));
  if (num(summary.deletedRemote)) parts.push(count('deletedRemote', num(summary.deletedRemote)));
  const conflicts = Array.isArray(summary.conflicts) ? summary.conflicts.length : 0;
  if (conflicts) parts.push(count('conflicts', conflicts));
  return parts.length ? t('hostsync.summary', { parts: parts.join(t('hostsync.separator')) }) : t('hostsync.upToDate');
}

/** EMBED-027: each conflict as `path → copy`, both versions kept. */
export function syncConflictLines(summary: SyncSummary | null | undefined): string[] {
  const conflicts = Array.isArray(summary?.conflicts) ? summary.conflicts : [];
  return conflicts.map((c) => (c?.copy ? `${c.path} → ${c.copy}` : t('hostsync.remoteRestored', { path: c?.path ?? '' })));
}

const ERRORS: Record<string, MessageKey> = {
  no_vault: 'hostsync.error.noVault',
  not_a_folder: 'hostsync.error.notAFolder',
  read_only: 'hostsync.error.readOnly',
  not_configured: 'hostsync.error.notConfigured',
  not_https: 'hostsync.error.notHttps',
  too_long: 'hostsync.error.tooLong',
  unauthorized: 'hostsync.error.unauthorized',
  not_found: 'hostsync.error.notFound',
  network: 'hostsync.error.network',
  invalid: 'hostsync.error.invalid',
  local: 'hostsync.error.local',
  path: 'hostsync.error.path',
  failed: 'hostsync.error.failed',
};

/** EMBED-027: the message of an error code of the host; the general one for a code it does not know. */
export function syncErrorMessage(code: string | null | undefined): string {
  return t((code && Object.hasOwn(ERRORS, code) ? ERRORS[code] : undefined) ?? 'hostsync.error.unknown');
}

/** EMBED-027: the label of a synchronisation, the local date and time, `2026-12-13 09:41`. */
export function syncLabel(date: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
