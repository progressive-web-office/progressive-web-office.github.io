/** DEVSYNC-014: never replace a browser vault without retaining the prior version. */
import { describe, expect, it, vi } from 'vitest';
import { preserveAndReplace } from '../src/devsync/paired-vault-preserve';

const vault = { id: 'one', name: 'Atelier', kind: 'encrypted' as const };

describe('DEVSYNC-014: the selected browser vault', () => {
  it('creates an independent copy of the exact old backup before replacement', async () => {
    const old = new Blob(['old']);
    const incoming = new Blob(['new']);
    const actions: string[] = [];
    const manager = {
      backup: vi.fn(async () => ({ filename: 'old.kdbx', blob: old, generation: 'r1' })),
      restore: vi.fn(async (file: File) => { expect(await file.text()).toBe('old'); actions.push('copy'); return { ...vault, id: 'copy' }; }),
      replace: vi.fn(async (_id: string, generation: string, blob: Blob) => { expect(generation).toBe('r1'); expect(blob).toBe(incoming); actions.push('replace'); return true; }),
    };
    const result = await preserveAndReplace(vault, manager, 'r1', incoming, 'password', 'Atelier copy', () => true);
    expect(result).toBe('saved');
    expect(actions).toEqual(['copy', 'replace']);
  });
  it('does not replace when creating the safety copy fails', async () => {
    const manager = {
      backup: vi.fn(async () => ({ filename: 'old.kdbx', blob: new Blob(['old']), generation: 'r1' })),
      restore: vi.fn(async () => { throw Error('quota'); }),
      replace: vi.fn(async () => true),
    };
    await expect(preserveAndReplace(vault, manager, 'r1', new Blob(['new']), 'password', 'copy', () => true)).rejects.toThrow('quota');
    expect(manager.replace).not.toHaveBeenCalled();
  });
  it('retains the independent copy and reports a stale generation', async () => {
    const manager = {
      backup: vi.fn(async () => ({ filename: 'old.kdbx', blob: new Blob(['old']), generation: 'r1' })),
      restore: vi.fn(async () => ({ ...vault, id: 'copy' })),
      replace: vi.fn(async () => false),
    };
    expect(await preserveAndReplace(vault, manager, 'r1', new Blob(['new']), 'password', 'copy', () => true)).toBe('conflict');
    expect(manager.restore).toHaveBeenCalledOnce();
  });
  it('does not replace after session revocation during copy creation', async () => {
    let active = true;
    const manager = {
      backup: vi.fn(async () => ({ filename: 'old.kdbx', blob: new Blob(['old']), generation: 'r1' })),
      restore: vi.fn(async () => { active = false; return { ...vault, id: 'copy' }; }),
      replace: vi.fn(async () => true),
    };
    expect(await preserveAndReplace(vault, manager, 'r1', new Blob(['new']), 'password', 'copy', () => active)).toBe('cancelled');
    expect(manager.replace).not.toHaveBeenCalled();
  });
  it('refuses a change between confirmation and the backup, before creating a copy', async () => {
    const manager = {
      backup: vi.fn(async () => ({ filename: 'old.kdbx', blob: new Blob(['newer draft']), generation: 'r2' })),
      restore: vi.fn(async () => ({ ...vault, id: 'copy' })),
      replace: vi.fn(async () => true),
    };
    expect(await preserveAndReplace(vault, manager, 'r1', new Blob(['remote']), 'password', 'copy', () => true)).toBe('conflict');
    expect(manager.restore).not.toHaveBeenCalled();
    expect(manager.replace).not.toHaveBeenCalled();
  });
});
