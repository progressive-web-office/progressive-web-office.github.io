import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

const root = new URL('../node_modules/@progressive-web-office/ardoisix-web/ardoisix-shell/', import.meta.url);
const policy = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src data: blob:; media-src data: blob:; connect-src 'none'; worker-src 'self' blob:; form-action 'none'; base-uri 'none'";

// MODULE-028: the notebook's connect-src is 'none'. Package the bytes checked by
// the optional panel loader in a lazy module, leaving the frame's fetch untouched.
function bundlePanelAssets(files: Map<string, Buffer | string>) {
  const assets: Record<string, string> = {};
  const manifest = new Set(files.get('SHARED-UI-SHA256SUMS')!.toString().split(/\r?\n/));
  for (const [file, bytes] of files) {
    if (file !== 'panel-view.wasm' && !/^vendor\/manyui-web\/[^/]+\.(js|css|wasm)$/.test(file)) continue;
    const digest = createHash('sha256').update(bytes).digest('hex');
    if (!manifest.has(digest + '  ' + file)) throw new Error('Unverified panel asset: ' + file);
    assets[file] = Buffer.from(bytes).toString('base64');
  }
  files.set('pwo-panel-assets.js', 'export default ' + JSON.stringify(assets) + ';');
  const loader = 'ardoisix-manyui-tags.mjs';
  // This binding is local to the loader. Its own digest checks still run.
  files.set(loader, files.get(loader)!.toString() + `
async function fetch(url) {
  const {default: assets} = await import('./pwo-panel-assets.js');
  const file = Object.keys(assets).find(name => new URL(name, import.meta.url).href === url.href);
  if (!file) throw new Error('Unknown panel asset');
  return new Response(Uint8Array.from(atob(assets[file]), char => char.charCodeAt(0)));
}
`);
}

export function notebookFiles(styles: string[], development = false) {
  const files = new Map<string, Buffer | string>();
  function visit(folder: string) {
    for (const item of readdirSync(new URL(folder, root), {withFileTypes: true})) {
      const path = join(folder, item.name);
      if (item.isDirectory()) visit(path + '/');
      else if (item.isFile()) files.set(path, readFileSync(new URL(path, root)));
      else throw new Error('Unexpected shared notebook entry: ' + path);
    }
  }
  visit('');
  bundlePanelAssets(files);
  const pkg = JSON.parse(readFileSync(new URL('../package.json', root), 'utf8'));
  const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
  const resolved = lock.packages['node_modules/@progressive-web-office/ardoisix-web']?.resolved ?? '';
  const commit = resolved.match(/#([a-f0-9]{40})$/)?.[1] ?? '';
  const icon = 'data:image/svg+xml;base64,' + readFileSync(new URL('ardoisix-icon.svg', root)).toString('base64');
  const page = files.get('index.html')!.toString()
    .replace('<html lang="fr">', `<html lang="fr" data-module-version="${pkg.version}" data-module-commit="${commit}" data-icon-src="${icon}">`)
    .replace(/<link rel="stylesheet" href="\.\.\/assets\/[^"]+">/g, '')
    .replace('<title>', styles.map(path => `<link rel="stylesheet" href="../${path}">`).join('') + '<title>')
    .replace('</head>', '<script type="module" src="./browser-entry.js"></script></head>');
  files.set('index.html', page.replace('<meta charset="utf-8">', `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">`));
  if (development) files.set('modules.js', files.get('modules.js')!.toString().replaceAll('../embed.js', '../src/embed.ts'));
  files.set('browser-entry.js', readFileSync(new URL('../src/host/ardoisix-frame.js', import.meta.url)));
  files.set('ardoisix-extensions.js', readFileSync(new URL('../src/host/ardoisix-extensions.js', import.meta.url)));
  return files;
}

export const devNotebook = (): Plugin => ({
  name: 'serve-shared-notebook',
  apply: 'serve',
  configureServer(server) {
    const files = notebookFiles([], true);
    server.middlewares.use('/ardoisix-shell/', (req, res, next) => {
      const path = new URL(req.url ?? '/', 'http://localhost').pathname.slice(1);
      const file = files.get(path);
      if (!file) return next();
      res.setHeader('Content-Type', /\.m?js$/.test(path) ? 'application/javascript' : path.endsWith('.html') ? 'text/html' : path.endsWith('.css') ? 'text/css' : 'text/plain');
      res.end(file);
    });
  },
});
