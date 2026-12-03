/** ATLAS-018, ATLAS-019. Personal packages are inert until explicitly opened. */
export const ATLAS_ID = 'semantic-atlas';
const atlasKey = 'pwo.graph.atlas.enabled';
const packagesKey = 'pwo.graph.packages.v1';
export const MAX_PACKAGE_BYTES = 512 * 1024;
type Permission = 'graph' | 'note-text';
export interface GraphPlugin {
  api: 1;
  id: string;
  name: string;
  version: string;
  author: string;
  permissions: Permission[];
  html: string;
}
export interface InstalledPlugin extends GraphPlugin {
  enabled: boolean;
}

export function atlasEnabled(): boolean {
  try {
    return localStorage.getItem(atlasKey) !== 'false';
  } catch {
    return true;
  }
}
export function setAtlasEnabled(on: boolean): void {
  localStorage.setItem(atlasKey, String(on));
}

function validate(p: Partial<GraphPlugin>): GraphPlugin {
  if (
    !p ||
    p.api !== 1 ||
    typeof p.id !== 'string' ||
    !/^[a-z][a-z0-9-]{0,63}$/.test(p.id) ||
    p.id === ATLAS_ID ||
    typeof p.html !== 'string' ||
    !p.html.trim() ||
    p.html.length > MAX_PACKAGE_BYTES ||
    !Array.isArray(p.permissions) ||
    !p.permissions.includes('graph') ||
    p.permissions.some((x) => x !== 'graph' && x !== 'note-text')
  )
    throw new Error('Invalid graph plugin');
  for (const value of [p.name, p.author, p.version]) {
    if (typeof value !== 'string' || !value.trim() || value.length > 120) throw new Error('Invalid package metadata');
  }
  return {
    api: 1,
    id: p.id,
    name: p.name!,
    author: p.author!,
    version: p.version!,
    permissions: [...new Set(p.permissions)],
    html: p.html,
  };
}
export function parsePlugin(json: string): GraphPlugin {
  if (new Blob([json]).size > MAX_PACKAGE_BYTES) throw new Error('Package too large');
  return validate(JSON.parse(json));
}
export function listPlugins(): InstalledPlugin[] {
  const values: unknown = JSON.parse(localStorage.getItem(packagesKey) ?? '[]');
  if (!Array.isArray(values)) throw new Error('Invalid registry');
  return values.map((p) => ({ ...validate(p), enabled: p.enabled === true }));
}
/** Whether the exact reviewed package is still enabled on this device. */
export function canRunPlugin(reviewed: InstalledPlugin): boolean {
  try {
    return listPlugins().some(
      (p) =>
        p.enabled &&
        p.id === reviewed.id &&
        p.version === reviewed.version &&
        p.author === reviewed.author &&
        p.name === reviewed.name &&
        p.html === reviewed.html &&
        p.permissions.join() === reviewed.permissions.join()
    );
  } catch {
    return false;
  }
}

function save(packages: InstalledPlugin[]) {
  localStorage.setItem(packagesKey, JSON.stringify(packages));
}
export function importPlugin(p: GraphPlugin) {
  const plugins = listPlugins();
  if (plugins.some((other) => other.id === p.id)) throw new Error('Duplicate graph plugin');
  save([...plugins, { ...validate(p), enabled: false }]);
}
export function setPluginEnabled(id: string, enabled: boolean) {
  save(listPlugins().map((p) => (p.id === id ? { ...p, enabled } : p)));
}
export function removePlugin(id: string) {
  save(listPlugins().filter((p) => p.id !== id));
}
