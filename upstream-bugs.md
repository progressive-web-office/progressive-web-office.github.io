# Upstream bugs

Issues found in third-party dependencies. Always include exact versions for
reproducibility.

## Ardoisix Web 0.15.0 at 79ef3a3 — expanded properties collapse after a save

In PWO at `46fb91c`, save a Markdown note, immediately open **Toutes les
propriétés** and expand a property and a value (MODULE-026). The first poll
reads the updated vault within 700 ms. At 800 ms the delayed refresh replaces
the list, hiding the note before it can be opened.

[Ardoisix Web #64](https://github.com/progressive-web-office/ardoisix-web/pull/64)
skips the redundant refresh for panels that have already read the change.
Its WEB-019 regression test advances the browser clock across both events.

## vitepress 1.6.4 — bundles vulnerable vite 5 / esbuild (dev-only)

- Packages: `vitepress@1.6.4` → `vite@5.4.x` → `esbuild@<=0.24.2`
- Advisory: [GHSA-67mh-4wv8-2f99](https://github.com/advisories/GHSA-67mh-4wv8-2f99)
  (esbuild dev server accepts cross-origin requests)
- Impact on this project: documentation **dev server** only (`just docs-dev`);
  the published documentation and the application are not affected.
- Environment: Node.js 22.22.0, npm 10.9.4.
- Status: no fix available in the vitepress 1.x line; revisit when vitepress 2
  is stable.

## pdfjs-dist 6.3.289 — modern build requires `Map.prototype.getOrInsertComputed`

- Package: `pdfjs-dist@6.3.289` (`build/pdf.mjs`, `build/pdf.worker.mjs`).
- Symptom: `TypeError: this[#t].getOrInsertComputed is not a function` when
  rendering a page in Chromium 141 (Playwright 1.63.0 bundled browser,
  `chromium-1194`).
- Cause: the modern build relies on the TC39 "upsert" proposal
  (`Map.prototype.getOrInsertComputed`), not yet available in all current
  browsers.
- Workaround: the application imports `pdfjs-dist/legacy/build/pdf.mjs` and
  the matching legacy worker, which include a polyfill.
- Status: expected behaviour of the modern build (it targets the newest
  browsers); revisit when the method ships in all supported browsers.

## mermaid 12.0.0 — depends on vulnerable lodash-es 4.17.23

- Packages: `mermaid@12.0.0` → `chevrotain@11.1.2` (and `@chevrotain/gast`,
  `@chevrotain/cst-dts-gen`), `dagre-d3-es@7.0.14` → `lodash-es@4.17.23`.
- Advisories: [GHSA-r5fr-rjxr-66jc](https://github.com/advisories/GHSA-r5fr-rjxr-66jc)
  (`_.template` code injection), [GHSA-f23m-r3pf-42rh](https://github.com/advisories/GHSA-f23m-r3pf-42rh)
  (prototype pollution in `_.unset` / `_.omit`).
- Workaround: `package.json` `overrides` pins `lodash-es` to `^4.18.1`
  (`npm audit` no longer reports it).
- Environment: Node.js 22.22.0, npm 10.9.4.
- Status: drop the override once mermaid / chevrotain depend on a fixed lodash-es.

## Semantic Atlas core 0.21.0 — projection quality rejects small folders

PWO adapter 0.7.0 and engine 0.8.0, in Chromium with 13 indexed notes and
Granite. Calling `project('umap', {dims:3})` rejects the neighbourhood size
used to evaluate projection quality. The note map itself computes successfully.
Reported to the maintainer with the real-model browser regression in
`e2e/atlas.spec.ts`. Fixed in core 0.21.1, web 0.6.1 and PWO adapter 0.7.1.

## MathLive 0.111.0 can return focus to the input after opening its menu

On macOS 26.6.2 arm64 with Playwright WebKit 26.6, focus an editable
math field, then open its menu immediately. The menu takes focus, then
the deferred focus handler in MathLive moves it back to the field's
keyboard input. The menu remains visible. The same check after the focus
handler completes leaves focus in the menu.

The equation editor lets an open menu handle Enter and Escape, including
when the field's input has regained focus (MATH-008).

## macOS WebKit 21624.5.1.11.3 — shrinking a decorated SVG leaves old paper edges

On macOS 26.6.2 (25G83), zoom an embedded PWO 1.13 drawing from 158% to
213%, then back to 158% in small wheel steps. The WKWebView window surface
retains lines along the previous right and bottom paper edges. A WebKit
page snapshot repaints them. The DRAW-019 macOS regression test uses
ScreenCaptureKit to capture the test process’s own window. Putting the
shadow and keyboard focus outline on the surrounding HTML box restores the
background as the SVG shrinks.
