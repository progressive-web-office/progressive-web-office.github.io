import { describe, expect, it } from 'vitest';
import { loadPackagesSurely } from '../src/code/load-packages';

/** A Python whose package loads fail the first `failures` times, as a fetch can under load. */
function python(failures: number) {
  const calls: string[][] = [];
  const py = {
    loadedPackages: {} as Record<string, string>,
    async loadPackage(names: string[], options?: { messageCallback?(m: string): void; errorCallback?(m: string): void }): Promise<unknown> {
      calls.push(names);
      if (calls.length <= failures) {
        options?.errorCallback?.(`The following error occurred while loading ${names[0]}: request failed.`);
        return [];
      }
      for (const n of names) py.loadedPackages[n] = 'default channel';
      options?.messageCallback?.(`Loaded ${names.join(', ')}`);
      return [];
    },
  };
  return { py, calls };
}

describe('CODE-016 the packages of the widgets loaded for sure', () => {
  it('loads them once when all goes well', async () => {
    const { py, calls } = python(0);
    const messages: string[] = [];
    await loadPackagesSurely(py, ['traitlets', 'ipython'], (m) => messages.push(m));
    expect(calls).toEqual([['traitlets', 'ipython']]);
    expect(messages).toEqual(['Loaded traitlets, ipython']);
  });

  it('tries again when a package failed to load, which Pyodide only reports', async () => {
    const { py, calls } = python(1);
    await loadPackagesSurely(py, ['traitlets', 'ipython'], () => undefined);
    expect(calls).toHaveLength(2);
    expect(Object.keys(py.loadedPackages)).toEqual(['traitlets', 'ipython']);
  });

  it('fails, naming what is missing, when it fails again', async () => {
    const { py, calls } = python(5);
    await expect(loadPackagesSurely(py, ['traitlets', 'ipython'], () => undefined)).rejects.toThrow(/traitlets, ipython.*request failed/);
    expect(calls).toHaveLength(2);
  });

  it('asks again only for what is still missing', async () => {
    const { py, calls } = python(1);
    py.loadedPackages.traitlets = 'default channel';
    await loadPackagesSurely(py, ['traitlets', 'ipython'], () => undefined);
    expect(calls).toEqual([['traitlets', 'ipython'], ['ipython']]);
  });
});
