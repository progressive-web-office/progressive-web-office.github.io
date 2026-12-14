// PLT-011: loaded by the service worker after its build-specific shell manifest.
async function repairShell() {
  const scope = self.registration.scope;
  const { cachePrefix, files } = self.pwoShell;
  const cache = await caches.open(cachePrefix + '-precache-v2-' + scope);
  for (const [path, revision, integrity] of files) {
    const source = new URL(path, scope);
    const key = new URL(source);
    key.searchParams.set('__WB_REVISION__', revision);
    const stored = await cache.match(key);
    if (stored) {
      const digest = await crypto.subtle.digest('SHA-256', await stored.arrayBuffer());
      if ('sha256-' + btoa(String.fromCharCode(...new Uint8Array(digest))) === integrity) continue;
    }
    const response = await fetch(source, { cache: 'reload', integrity, redirect: 'error' });
    if (!response.ok) throw new Error('Shell repair HTTP ' + response.status);
    await cache.put(key, response);
  }
}

let repairing;
self.addEventListener('message', event => {
  if (event.data?.type !== 'PWO_REPAIR_SHELL' || !event.ports[0] || !event.source?.url) return;
  const page = new URL(event.source.url);
  const allowed = new URL('docs/recover.html', self.registration.scope);
  if (page.origin !== allowed.origin || page.pathname !== allowed.pathname) return;
  repairing ??= repairShell().finally(() => { repairing = undefined; });
  event.waitUntil(repairing.then(
    () => event.ports[0].postMessage({ ok: true }),
    () => event.ports[0].postMessage({ ok: false }),
  ));
});
