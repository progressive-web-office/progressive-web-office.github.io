/** DEVSYNC-014: retain the selected vault before replacing its snapshot. */
import type { BrowserVault } from '@progressive-web-office/ardoisix-web/catalogue';

export interface PairedVaultManager {
  backup(id: string): Promise<{ filename: string; blob: Blob; generation: string }>;
  replace(id: string, generation: string, blob: Blob, password: string): Promise<boolean>;
  restore(file: File, name: string, password: string): Promise<BrowserVault>;
}

/**
 * Creates a separate copy before attempting the generation-checked replacement.
 * Cancellation cannot undo a storage transaction already started by replace().
 */
export async function preserveAndReplace(
  vault: BrowserVault,
  manager: PairedVaultManager,
  confirmedGeneration: string,
  incoming: Blob,
  password: string,
  copyName: string,
  active: () => boolean,
): Promise<'saved' | 'conflict' | 'cancelled'> {
  if (!active()) return 'cancelled';
  const previous = await manager.backup(vault.id);
  if (!active()) return 'cancelled';
  if (previous.generation !== confirmedGeneration) return 'conflict';
  await manager.restore(new File([previous.blob], previous.filename, { type: previous.blob.type }), copyName, password);
  if (!active()) return 'cancelled';
  return await manager.replace(vault.id, previous.generation, incoming, password) ? 'saved' : 'conflict';
}
