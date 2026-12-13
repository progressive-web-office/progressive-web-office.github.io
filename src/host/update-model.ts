/**
 * EMBED-028: the update of the application by its host (the Ardoisix
 * application on Android, for example): the sentences that tell what the
 * host did. Pure, every string from the catalogs (en, fr, zh).
 */
import { t, type MessageKey } from '../i18n';

export interface UpdateReport {
  status: 'upToDate' | 'installing';
  commit?: string;
}

export type UpdateAnswer = { ok: true; report?: UpdateReport } | { ok: false; error?: string };

/** EMBED-028: what the host gives the update view and `updateApp`. */
export interface UpdateHost {
  update(): UpdateAnswer | Promise<UpdateAnswer>;
}

/** EMBED-028: a commit for the eye, its first 10 hexadecimal characters; any other text as it is. */
export function shortCommit(commit: string | null | undefined): string {
  const text = String(commit ?? '');
  return /^[0-9a-f]{7,}$/i.test(text) ? text.slice(0, 10) : text;
}

/** EMBED-028: what the update did. */
export function updateReportMessage(report: UpdateReport | null | undefined): string {
  const commit = shortCommit(report?.commit);
  if (report?.status === 'upToDate') return commit ? t('hostupdate.upToDate', { commit }) : t('hostupdate.upToDateBare');
  if (report?.status === 'installing') return commit ? t('hostupdate.installing', { commit }) : t('hostupdate.installingBare');
  return t('hostupdate.finished');
}

const ERRORS: Record<string, MessageKey> = {
  android_only: 'hostupdate.error.androidOnly',
  manifest: 'hostupdate.error.manifest',
  invalid: 'hostupdate.error.invalid',
  download: 'hostupdate.error.download',
  corrupt: 'hostupdate.error.corrupt',
  too_large: 'hostupdate.error.tooLarge',
  cache: 'hostupdate.error.cache',
  write: 'hostupdate.error.write',
  no_file: 'hostupdate.error.noFile',
  no_activity: 'hostupdate.error.noActivity',
  join: 'hostupdate.error.join',
  failed: 'hostupdate.error.failed',
};

/** EMBED-028: the message of an error code of the host; the general one for a code it does not know. */
export function updateErrorMessage(code: string | null | undefined): string {
  return t((code && Object.hasOwn(ERRORS, code) ? ERRORS[code] : undefined) ?? 'hostupdate.error.unknown');
}
