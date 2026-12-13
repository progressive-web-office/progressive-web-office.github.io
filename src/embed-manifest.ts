/**
 * EMBED-002: the manifest of the embedding module, written by the build next
 * to `embed.js`. It tells a host application which stylesheets to link and
 * where the runtime files are, by keys that do not change from one build to
 * the next (the file names carry a hash that does).
 */

/** What the build knows of one output file. */
export interface BundleFile {
  fileName: string;
  type: 'chunk' | 'asset';
  isEntry?: boolean;
  name?: string;
  /** Chunks imported statically. */
  imports?: string[];
  /** Stylesheets of the chunk. */
  css?: string[];
}

export interface EmbedManifest {
  /** Version of the embedding API (SemVer, EMBED-003). */
  api: string;
  /** Version and commit of PWO. */
  version: string;
  commit: string;
  /** The module to import. */
  module: string;
  /** Stylesheets to link, in this order. */
  styles: string[];
  /** Workers and WebAssembly files the components load. */
  runtime: Record<RuntimeKey, string>;
}

/** Files the components load at run time; a hash of 8 characters follows the name. */
const RUNTIME = {
  embedWorker: /^assets\/embed\.worker-[\w-]{8}\.js$/,
  analysisWorker: /^assets\/analysis\.worker-[\w-]{8}\.js$/,
  engineWasm: /^assets\/engine-[\w-]{8}\.wasm$/,
  embedWasm: /^assets\/embed-[\w-]{8}\.wasm$/,
} as const;
export type RuntimeKey = keyof typeof RUNTIME;

/** Version of the embedding API (EMBED-003): a new export raises the minor number, a removed or changed one the major. */
export const EMBED_API = '1.10.0';

export const EMBED_ENTRY = 'embed';
export const EMBED_FILE = 'embed.js';

export function embedManifest(files: BundleFile[], info: { api: string; version: string; commit: string }): EmbedManifest {
  const byName = new Map(files.map((f) => [f.fileName, f]));
  const entry = files.find((f) => f.type === 'chunk' && f.isEntry && f.name === EMBED_ENTRY);
  if (!entry) throw new Error(`EMBED-002: no ${EMBED_FILE} entry in the build`);
  // The module's own stylesheets first (the base styles, as the application's
  // page links them), then those of the chunks it imports, each chunk's after
  // those of the chunks it imports itself.
  const styles: string[] = [...(entry.css ?? [])];
  const seen = new Set<string>([entry.fileName]);
  const visit = (file: BundleFile): void => {
    if (seen.has(file.fileName)) return;
    seen.add(file.fileName);
    for (const name of file.imports ?? []) {
      const chunk = byName.get(name);
      if (chunk) visit(chunk);
    }
    for (const css of file.css ?? []) if (!styles.includes(css)) styles.push(css);
  };
  for (const name of entry.imports ?? []) {
    const chunk = byName.get(name);
    if (chunk) visit(chunk);
  }
  const runtime = {} as Record<RuntimeKey, string>;
  for (const [key, pattern] of Object.entries(RUNTIME) as [RuntimeKey, RegExp][]) {
    const found = files.filter((f) => pattern.test(f.fileName));
    if (found.length !== 1) throw new Error(`EMBED-002: ${found.length} files for ${key} in the build`);
    runtime[key] = found[0]!.fileName;
  }
  return { api: info.api, version: info.version, commit: info.commit, module: entry.fileName, styles, runtime };
}
