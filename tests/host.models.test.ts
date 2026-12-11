import { describe, expect, it } from 'vitest';
import { hostModelSource, HOST_MODEL_CHUNK } from '../src/folder/atlas/host-model';
import { HostVaultProvider, type NotebookHost } from '../src/host/vault-provider';

// EMBED-014: the model of the meaning of the notes, got by the host with the user's consent, read from it.

describe('EMBED-014 the model given by the host', () => {
  it('is read by its SHA-256, in pieces no larger than the host takes', async () => {
    const CHUNK = 4;
    const big = new Uint8Array(CHUNK * 2 + 1).map((_, i) => i + 10);
    const small = new Uint8Array([1, 2, 3]);
    const asked: [string, number, number][] = [];
    const files = [
      { name: 'model.gguf', size: big.length, sha256: 'aa' },
      { name: 'tokenizer.json', size: small.length, sha256: 'bb' },
    ];
    const source = hostModelSource(files, async (sha256, start, end) => {
      asked.push([sha256, start, end]);
      return (sha256 === 'aa' ? big : small).slice(start, end);
    }, CHUNK);
    expect(source.type).toBe('parts');
    expect(source.manifest.files).toEqual(files);
    expect(await source.read('model.gguf')).toEqual(big);
    expect(await source.read('tokenizer.json')).toEqual(small);
    expect(asked).toEqual([
      ['aa', 0, 4],
      ['aa', 4, 8],
      ['aa', 8, 9],
      ['bb', 0, 3],
    ]);
    expect(HOST_MODEL_CHUNK).toBeLessThanOrEqual(64 * 1024 * 1024);
  });

  it('refuses a piece of the wrong size and a file it was not given', async () => {
    const source = hostModelSource([{ name: 'a', size: 4, sha256: 'aa' }], async () => new Uint8Array(2));
    await expect(source.read('a')).rejects.toThrow();
    await expect(source.read('other')).rejects.toThrow();
  });

  it('comes from the notebook host when both of its calls are there', () => {
    const notes = { list: async () => [], listFolders: async () => [] } as unknown as NotebookHost;
    const models = { ensure: async () => null, read: async () => new Uint8Array() };
    expect(new HostVaultProvider({ ...notes, models } as NotebookHost, 'V').models).toBe(models);
    expect(new HostVaultProvider({ ...notes, models: { ensure: models.ensure } } as unknown as NotebookHost, 'V').models).toBeUndefined();
    expect(new HostVaultProvider(notes, 'V').models).toBeUndefined();
  });
});
