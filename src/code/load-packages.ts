/**
 * CODE-016: packages of the Python distribution loaded for sure. Pyodide's
 * loadPackage resolves even when a package failed to load (a fetch that
 * failed under load): it only reports it. The packages still missing are
 * asked for once more; still missing, it fails, naming them.
 */
export interface PackageLoader {
  loadedPackages: Record<string, unknown>;
  loadPackage(names: string[], options?: { messageCallback?(m: string): void; errorCallback?(m: string): void }): Promise<unknown>;
}

export async function loadPackagesSurely(py: PackageLoader, names: readonly string[], report: (message: string) => void, tries = 2): Promise<void> {
  let wanted = [...names];
  for (let attempt = 1; ; attempt++) {
    const errors: string[] = [];
    await py.loadPackage(wanted, {
      messageCallback: report,
      errorCallback: (m) => {
        errors.push(m);
        report(m);
      },
    });
    wanted = wanted.filter((n) => !(n in py.loadedPackages));
    if (!wanted.length) return;
    if (attempt >= tries) throw new Error(`${wanted.join(', ')} could not be loaded${errors.length ? `: ${errors[errors.length - 1]}` : ''}`);
  }
}
