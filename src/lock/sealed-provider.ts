/**
 * LOCK-002: the browser's private storage, its files sealed while the lock
 * is set — encrypted when written, opened when read — for every part of the
 * application reading it (folders, synchronisation, backups) at once.
 */
import type { StorageProvider } from '../fs';
import { isEncrypted } from './crypto';
import { lockSet, seal, unseal } from './session';

export function sealed<T extends StorageProvider>(provider: T): T {
  return new Proxy(provider, {
    get(target, prop, receiver) {
      if (prop === 'read') return async (path: string) => openBlob(await target.read(path));
      if (prop === 'write') return async (path: string, data: Blob) => target.write(path, await sealBlob(data));
      if (prop === 'updateExisting' && target.updateExisting)
        return (path: string, transform: (current: Blob) => Promise<Blob>) =>
          target.updateExisting!(path, async raw => sealBlob(await transform(await openBlob(raw))));
      const value = Reflect.get(target, prop, receiver) as unknown;
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  });
}

async function openBlob(blob: Blob): Promise<Blob> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return isEncrypted(bytes) ? new Blob([(await unseal(bytes)) as BlobPart], { type: blob.type }) : blob;
}

async function sealBlob(data: Blob): Promise<Blob> {
  return lockSet() ? new Blob([(await seal(new Uint8Array(await data.arrayBuffer()))) as BlobPart]) : data;
}
