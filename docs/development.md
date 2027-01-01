---
description: How to build, test and contribute to Progressive Web Office.
---

# Development

## Requirements

- Node.js ≥ 20 and npm
- [just](https://github.com/casey/just) (command runner)
- Chromium for end-to-end tests (Playwright)
- [bun](https://bun.sh) only for the QRShare integration tests
- [uv](https://docs.astral.sh/uv/) for `uvx reuse lint` (licensing check)

## Commands

| Command | Description |
|---------|-------------|
| `just install` | Install dependencies (`npm ci`) |
| `just dev` | Start the development server |
| `just test` | Run the unit tests (Vitest + jsdom) |
| `just typecheck` | Type-check with `tsc --noEmit` (strict mode) |
| `just build` | Production build into `dist/` (with service worker) |
| `just preview` | Serve the production build |
| `just e2e` | End-to-end smoke tests (Playwright) |
| `just e2e-qrshare` | Integration tests with a real [QRShare](https://github.com/s-celles/QRShare) build (requires [bun](https://bun.sh)) |
| `just docs` | Build this documentation, plus `llms.txt` and `llms-full.txt` |
| `just docs-dev` | Live-preview this documentation |
| `just reuse` | Check that every file has its copyright and licence ([REUSE](https://reuse.software/): `REUSE.toml`, `LICENSES/`) |
| `just check` | Everything a contributor must run before committing |

On macOS 14.4 or newer with Xcode tools, the end-to-end suite also checks
the drawing editor in a native WKWebView. It compares captures of its own
window before and after a zoom cycle. Run this check on its own with
`npx playwright test e2e/drawing-zoom-macos.spec.ts` after a production build.

## Workflow

- Requirements are written with **EARS** (Easy Approach to Requirements
  Syntax) and prioritised with **MoSCoW**. Tests reference requirement IDs in
  their `describe()` titles (for example `DOC-001`).
- **Test-driven development**: write the failing test first, then the code.
- Commits follow [Conventional Commits](https://www.conventionalcommits.org/).
- The project follows [Semantic Versioning](https://semver.org/): roadmap
  phases were `0.0.x` milestones up to `0.0.13`, then `0.1.0` (see
  `ROADMAP.md`); new features bump the minor version while in `0.x`.
- Every notable change is listed in `CHANGELOG.md`
  ([Keep a Changelog](https://keepachangelog.com/)).
- AI assistance is disclosed with an `Assisted-by: AI` commit trailer.

## Translations

User-visible strings live in `src/i18n/en.ts` (reference), `fr.ts` and
`zh.ts`, and are looked up with `t('key', { param })`. The French and Chinese
catalogs are typed as `Record<MessageKey, string>`, so a missing key fails the
type-check, and `tests/i18n.test.ts` also checks that placeholders match.
To add a language: create a catalog, register it in `src/i18n/index.ts`
(`LOCALES`, `CATALOGS`, `detectLocale`).

## Questions to the user

Ask with `askText`, `askConfirm` and `tell` from `src/app/dialogs.ts`, which
open a window of the page and resolve with the answer; never with the
browser's `prompt`, `confirm` or `alert`, which the window of a host
application (a Tauri window) may refuse (EMBED-013). Await the answer before
changing anything, so that giving up leaves everything as it was.
`tests/page-dialogs.test.ts` fails on any use of the browser's dialogs in
`src/`; in end-to-end tests, answer with `answer` or `dismiss` from
`e2e/helpers.ts`.

## Experimental private Moodle document contract

`src/moodle/document.ts` defines a transport-independent prototype for one
private Markdown document. An adapter creates a named document, reads a snapshot
containing an opaque document ID, revision and UTF-8 text, and updates it only
against the supplied revision. A successful update returns its ID, name and a
fresh revision. The session rejects a read for another ID or an update that
returns the previous revision. It keeps edits made during a request and retains its
local text and last known revision after an error. It rejects overlapping saves.

This is not yet a Moodle connection or an editor command. The only adapter in
the tests is an in-memory simulation; no Moodle API, authentication, private
file discovery or course sharing is implemented. `src/moodle/protocol.ts`
exercises the provisional context/create/read/update messages through an
injected request function; it supplies no network transport or endpoint and
never retries requests. The session key is held only during a call. A lost
response leaves the server state uncertain. In particular, a lost create
response leaves no known ID and must not be retried automatically: real
creation needs an agreed, atomically stored idempotency key and retention policy.
For a lost update response, reread and compare without automatic overwrite;
matching content alone does not identify the request. A real integration still needs
an agreed server contract, same-origin session and CSRF handling, permission
checks, conflict recovery and a strategy for responses lost after a write.
It must not embed credentials. Moodle XML question export, GIFT and Moodle live
activities are separate from this private document contract.

Transport should preserve the Markdown UTF-8 bytes; opening and saving through
the editor can normalise Markdown syntax, so editor round trips are compared by
content and structure, not necessarily by byte identity. Media, shared course
resources and version history are outside this first prototype.
For example, the reader and writer turn a Setext heading into a `#` heading
and `*` list markers into `-` markers in the synthetic test.

## Experimental Moodle activity read

`src/moodle/activity-read.ts` prepares context and read calls for the
experimental activity, with same-origin credentials and no redirects. Each JSON
response is limited to 12,000,000 bytes. The base64 payload may represent up to
8 MiB after decoding. The adapter returns untrusted bytes and a revision.
Use `readActivityDocument` in `src/moodle/activity-document.ts` to obtain a
document and revision. The reader accepts native MDZ packages only. It checks
the entire directory, unambiguous relative names, contiguous local headers
and data ranges before inflating a file. The limits are 512 entries, 8 MiB
per entry, 32 MiB total and a 100-fold expansion above 1 MiB per entry.
Entries must be stored or deflated with complete local sizes. Directory
entries, encryption, spanning, ZIP64 and data descriptors are unsupported.
It verifies the actual lengths and CRC-32, checks the manifest and its assets
and requires UTF-8 text in `manifest.json` and `index.md`. A checksum detects
corruption. It does not authenticate the publisher.

The reader never runs cells, publishes or registers a service worker. Its
automated tests use an injected request function. For a local integration
check, store a native MDZ in a disposable Moodle course as a File resource.
Use the Moodle file API to read the stored content in the module context
after checking the view capability. Supply it to the test adapter as base64
with a revision. Verify the title, text, revision and the two actions
`context` and `read`. Repeat with a changed local header and expect refusal.
This exercises Moodle file storage separately from the experimental activity
endpoint. Its launch UI, sandbox, runtime restrictions and content security
policy still need integration testing.

The normal read-only editor also disables running cells. A living document
therefore needs an explicitly created local working copy while the server
remains read-only. The normal application records recent files and drafts, so
the experiment must address local persistence and disclosure before opening
course material. Same-origin PWO is itself trusted by Moodle; isolating the
cell runtime does not isolate the rest of the application.

## Shared ink geometry

The drawing editor measures the distance from the pointer to a segment to
select freehand strokes and insert bends. The vector painting editor uses the
same distance when selecting lines. These are existing Should requirements
DRAW-014, DRAW-017 and DRAW-018. Each editor owns its tolerance, coordinate
transform and selection order. The kernel takes six finite drawing coordinates
in a common unit and handles repeated points, including a zero-length segment.
As in the editors, squared lengths and dot products use ordinary double
precision. Coordinates large enough to overflow these products are outside
the supported drawing range.

Ardoisix can reuse this operation to pick segments of editable ink
(SHOULD-002). Ink does not require the two projects to agree on a document
schema. A Markdown/YAML import would first need an agreement on unknown
properties, preservation of source text and reporting losses (MUST-004).
Extracting the generic diff would require a contract for tokenization,
custom equality, edit limits and presentation of proposals (SHOULD-005).

### Use from Rust

The Rust source and native tests live in the
[shared geometry repository](https://github.com/progressive-web-office/pwo-ink-geometry).
A Rust consumer can depend on that repository with Cargo's `git` and `rev`
fields. PWO records its full source commit in `src/ink-geometry/revision`.
With adjacent local checkouts, use the following dependency in a consumer.

```toml
[dependencies]
pwo-ink-geometry = { path = "../pwo-ink-geometry" }
```

```rust
use pwo_ink_geometry::segment_distance;

let distance = segment_distance([3.0, 4.0], [0.0, 0.0], [6.0, 8.0]);
assert_eq!(distance, 0.0);
```

The default crate can also be linked into a Rust WebAssembly application.
PWO enables the optional `web-abi` feature to build a standalone module.
It exports `distance(px, py, x1, y1, x2, y2) -> f64` and imports the
two-argument norm from `Math.hypot` to preserve the browser calculation.
The web adapter embeds the module, initializes it on the first geometry
query and retains the TypeScript calculation for contexts that disable
WebAssembly. Ordinary web builds use the checked-in module offline.

To reproduce the checked-in module from the PWO root, clone the library
once and select the source revision recorded next to the embedded bytes.

```sh
git clone https://github.com/progressive-web-office/pwo-ink-geometry.git ../pwo-ink-geometry
git -C ../pwo-ink-geometry checkout --detach "$(cat src/ink-geometry/revision)"
rustup toolchain install 1.98.1 --profile minimal --target wasm32-unknown-unknown
just ink-test
just ink-wasm
```

CI checks out the same revision, rebuilds the module and compares its bytes.
The frontend contract is exercised by `tests/ink-geometry.test.ts`; the
drawing interaction is covered by the DRAW-017 test in `e2e/painting.spec.ts`.

### Provenance and redistribution

The Rust port derives from `src/paint/vector.ts` (`db8231a3`) and
`src/draw/editor.ts` (`391240a4`). Both functions were introduced by the
Git author `s-celles-bot`. The PWO package names Sébastien Celles as author.
The applicable file notice is **2026 Progressive Web Office contributors**,
**AGPL-3.0-or-later**, as recorded in `REUSE.toml`. The port carries the
notice in its source. Its build uses the Rust toolchain. The release module
contains the scalar geometry instructions and imports the browser norm.
Rust lists MIT and Apache-2.0 as its primary toolchain licenses and records
component-specific notices in its distribution. It bundles
no third-party geometry library or JavaScript binding runtime.

Keep the copyright and license notices and the AGPL license text when
redistributing the crate or its WebAssembly. Include the corresponding Rust
source and rebuild instructions with a binary distribution or provide them
as permitted by the license. The network source-offer provision applies to
modified versions used interactively over a network. The full terms are in
`LICENSES/AGPL-3.0-or-later.txt` at the root of PWO.

## Bundled Ardoisix panels

The notebook frame keeps `connect-src 'none'` even when the experimental
ManyUI panels are enabled (MODULE-028). At build time, `scripts/ardoisix-shell.ts`
checks the panel assets against Ardoisix's `SHARED-UI-SHA256SUMS` and packs
their bytes in a module loaded on demand. Only the ManyUI loader reads
these bytes through a module-local `fetch` binding. The loader still checks
its pinned digests. The service worker caches the versioned module and the
JavaScript and CSS used by the panels, avoiding duplicate WebAssembly downloads.

For the properties panel (MODULE-026), the parent compiles the same local
`base-view.wasm` asset used by Bases. The frame receives a compiled module
through `loadPropertyEngine()`. It cannot choose a URL. Each saved snapshot
has its own instance and memory. To check the offline path, load PWO once,
disconnect, then open a notebook and expand a property and a value.

When changing the Ardoisix revision, run the two `e2e/ardoisix-*.spec.ts`
suites against a production build. They exercise the notebook in PWO's
frame, including the offline panel and the linked InkML controls.

## Embedding in a host application

`npm run build` writes two files at the root of `dist/` for an application
that embeds PWO's components (the Ardoisix desktop and mobile applications,
for example). Their names do not change from one build to the next, unlike
those of the chunks, which carry a hash:

- `embed.js` (EMBED-001), an ES module whose named exports are listed
  below;
- `embed-manifest.json` (EMBED-002), which tells the host what to load:

  ```json
  {
    "api": "1.20.0",
    "version": "0.2.0",
    "commit": "…",
    "module": "embed.js",
    "styles": ["assets/….css", "…"],
    "runtime": {
      "embedWorker": "assets/embed.worker-….js",
      "analysisWorker": "assets/analysis.worker-….js",
      "engineWasm": "assets/engine-….wasm",
      "embedWasm": "assets/embed-….wasm"
    }
  }
  ```

  Link `styles` in their order. Paths are relative to `dist/`. Serve the
  whole of `dist/assets/`, because the module loads its other chunks from
  there.

The embedding API version is `1.20.0`. It follows
[Semantic Versioning](https://semver.org/) (EMBED-003):
- a new export raises the minor number;
- a removed or changed export raises the major number.

A test checks that `embed.js` exports exactly the names of this table.

| Export | What |
|---|---|
| `EMBED_API` | The version of this API |
| `BUILD` | PWO's version, commit, build date and open-source components |
| `DocumentEditor` | The text and Markdown editor; its `ViewContext` may give `linkedFiles` (since 1.3.0), whose `saveEdited` is also called for a drawing redrawn and whose `store` keeps a new drawing or painting as a file next to the note (since 1.6.0) and whose `rename` renames or moves the file of a picture (since 1.8.0); see [Hooks for a host application](#hooks-for-a-host-application) |
| `MemoryProvider` | A file system held in memory |
| `allParagraphs` | Every paragraph of a document, tables and cells included |
| `paragraphText` | The text of a paragraph |
| `wordCount` | The numbers of words and characters of a document |
| `blocksToDom` | A document's blocks drawn as HTML |
| `readMarkdown` | Markdown to a document |
| `writeMarkdown` | A document to Markdown |
| `NoteVault` | The notes of a folder: names, links and backlinks; `notesUsing(path, files)`, the notes using a file (since 1.3.0); `attachments(files)`, each note linked to the files it uses, for the graph (since 1.4.0) |
| `FolderIndex` | The full-text index of a folder |
| `collectCommands` | The commands of the buttons and menus on screen, for the palette |
| `documentText` | The text of a document, as the index reads it |
| `openPalette` | The command palette; `limit` sets the most results it shows (since 1.1.0) |
| `Explorer` | The tree of the files and folders; asks in the page, with the `ok` and `cancel` strings, when given no `prompt` or `confirm` (since 1.2.0); asks nothing before deleting what the provider's `asksBeforeRemoving(path)` says it asks about itself (since 1.3.0); a change renaming or moving an entry is at the path the provider's `move` answers, with the notes whose links it rewrote (`updated`, `failed`) when it tells them (since 1.4.0) |
| `setLocale` | The language of the interface |
| `getLocale` | The language in use |
| `t` | A message of the interface in the language in use |
| `CalendarView` | The calendar |
| `CanvasView` | The canvas (JSON Canvas) |
| `editDrawing` | `editDrawing(host, text, { tool, full, title, ink, sketch })`: the drawing editor on the text of an SVG file, a drawing made here, another SVG (its simple shapes editable), the text of an InkML file (its strokes, the freehand tool chosen unless `tool` says otherwise) or `null` for a new drawing; `tool` the tool at the start (`'free'` to draw at once), `full` the whole window (DRAW-022). A drawing changed by another program since it was saved asks first, in the page, whether to start from the SVG as it is or to keep the drawing; cancelled, it resolves with `null` (DRAW-026). Resolves with the text to write back: InkML while a drawing opened from InkML holds only strokes, else the standalone SVG (`drawingFormat` tells which), or `null` when the user cancels; the host reads and writes the file (since 1.5.0). `ink: 'compact'` writes that InkML for a sketch kept in a note: the channels X, Y and F only, coordinates rounded to 0.1 and pressure to 0.01, a single `ink` element without XML declaration nor whitespace; `ink: 'full'`, the default, keeps every channel the pen gave (since 1.7.0). `sketch: true` opens it with the sketch bar (DRAW-027) in place of the toolbar and the properties: pen, eraser, lasso, hand, eight colours and any colour, four widths, a pressure toggle, undo, redo, zoom, fit to the view, recentre, clear, *More tools* for the full rows, and ✕ to finish as Done does; Ordinary InkML opens with it unless `sketch: false` is given (since 1.9.0) |
| `drawingContent` | Inspect an existing SVG or InkML source for an empty-drawing placeholder (DRAW-039, since 1.19.0). |
| `drawingFormat` | `drawingFormat(text)`: `'svg'` or `'inkml'` by the root element of the text (an `ink` element of the InkML namespace), `null` for anything else; at once, without a promise (since 1.5.0) |
| `drawingSvg` | `drawingSvg(text)`, a promise of the picture of a drawing as a standalone SVG, for a host to show as an image (from a Blob URL) without opening the editor: an SVG drawing made here or InkML ink drawn as the editor draws it (pressure outlines, brushes), an SVG made elsewhere or changed by another program as it shows; without the editable drawing, scripts nor event handlers; `null` for a text that is not a drawing (since 1.7.0) |
| `isDrawing` | Whether the text of an SVG holds a drawing made here, editable as it was drawn (since 1.5.0) |
| `prepareInkReplay` | Read measured ink samples from InkML or the ink layer of a PWO diagram, without changing the source (1.16.0). |
| `editDrawingResult` | `editDrawingResult(host, source, options?)` edits a supported drawing with an explicit completion result (DRAW-038, 1.18.0). |
| `inkPressurePath` | Generate the filled SVG outline for a pressure-sensitive stroke or its visible prefix (1.17.0). |
| `flattenInkTiming` | Produce a separate editable copy without the recorded ink timing (1.16.0). |
| `canEditInkTimeline` | Tests whether the original InkML can be edited without conversion. See [Untimed InkML stroke timeline](#untimed-inkml-stroke-timeline-draw-033-embedding-api-1-13-0) (since 1.13.0). |
| `drawingStatus` | `drawingStatus(svg)`, a promise of `'drawing'` (a drawing made here), `'changed'` (a drawing made here whose visible part another program changed since, DRAW-026) or `'foreign'` (any other SVG); InkML is a `'drawing'`; `editDrawing` asks the user which one to edit when it is `'changed'` (since 1.5.0) |
| `DocumentEditor` property suggestions | The editor context accepts optional `notes() → string[]` (also async) and `propertyValues(name) → Promise<{value: string, notes: string[]}[]>`. A storage provider can supply the same catalogues on `noteIndex`. An empty result is authoritative. Each missing source uses the folder catalogue when available (EMBED-015, since 1.11.0). |
| `TasksView` | `new TasksView(element, host)` mounts a full-width task list. See [Markdown tasks in a host tab](#markdown-tasks-in-a-host-tab) (EMBED-029, since 1.12.0). |
| `SyncSettingsView` | `new SyncSettingsView(host)`: the WebDAV synchronisation settings of the host's vault, to mount from its `element` (EMBED-027): the state, the address, user name and password fields, *Save*, *Forget* and *Synchronise now*, and the result with the conflicts; `refresh()` reads the state again and resolves once it is drawn; see [Synchronisation and update by the host](#synchronisation-and-update-by-the-host) (since 1.10.0) |
| `syncNow` | `syncNow(host)`, a promise of `{ ok, message, lines }`: a synchronisation for a command of the host's palette, its message and its conflict lines to show in a notice; never rejects (since 1.10.0) |
| `AppUpdateView` | `new AppUpdateView(host)`: an *Update the app* button and its result, to mount from its `element` (EMBED-028) (since 1.10.0) |
| `updateApp` | `updateApp(host)`, a promise of `{ ok, message }`: the update of the application for a command of the host's palette; never rejects (since 1.10.0) |
| `Plugin` | ProseMirror's, as the editor uses it |
| `PluginKey` | ProseMirror's, as the editor uses it |
| `NodeSelection` | ProseMirror's, as the editor uses it |
| `TextSelection` | ProseMirror's, as the editor uses it |
| `Decoration` | ProseMirror's, as the editor uses it |
| `DecorationSet` | ProseMirror's, as the editor uses it |

A host's plugins, decorations and selections must be made with these
ProseMirror classes, not with another copy of ProseMirror. Another copy's
classes are not recognised by the editor.

### Handwriting text input (EMBED-039)

A host with a trusted local recognition bundle can supply the optional
`handwritingInput` in the context passed to `new DocumentEditor(document, context)`.
Pass the panel's mount function and the absolute URL of its immutable manifest:

```ts
const handwritingInput = { manifestUrl, mountHandwriting };
const editor = new DocumentEditor(documentModel, { ...context, handwritingInput });
```

In an editable paragraph, select text or place the cursor, open **Handwriting
input** in the command palette and confirm a reading. Undo restores the previous
selection's text. Closing the panel discards the pending insertion. If the note,
selection or editing mode changes, close and reopen the panel to choose a new
target. The host should destroy the editor when its note session ends.

The panel receives a container and `{ resources: { manifestUrl }, onCommit }`
and returns an object with `dispose()`. On explicit confirmation it calls
`onCommit({text, outputType: 'text'})` synchronously. The result is `inserted`,
`stale` or `unavailable`. Only a successful commit is acknowledged as inserted.
PWO ships no recognition code or weights through this hook. The host selects
and licenses the bundle and must permit its worker and resource loads in its CSP.

### Rebuilding an embedding distribution

Use the same Git commit, lockfile, toolchain and build options on both runs. From a Git checkout run:

```sh
npm ci
SOURCE_DATE_EPOCH="$(git log -1 --format=%ct)" npm run build
npm run test:embed-repro
```

`SOURCE_DATE_EPOCH` sets the build date in UTC seconds since 1970. When omitted, PWO uses the current time. Use the same values of `GITHUB_SHA` and `PWO_PAGES_RELEASE` on both builds if set, since they affect provenance and filenames. The regression test builds twice in a temporary directory, using a fixed epoch, and compares the filenames and SHA-256 digests of `embed.js`, `embed-manifest.json` and every file under `assets/`. The standalone site's service-worker repair script has a separate per-build name.

### Attachment actions in a note

A direct audio/video inclusion has an actions button and a context menu. The image
context menu uses the same occurrence checks. To integrate a custom menu,
call `editor.attachmentAt(element)` **when opening it** with the clicked image,
player, or child of a directly embedded media widget. An undefined result means
there is no supported occurrence. The returned handle exposes `ref` (file
reference or null), and synchronous `removeReference()` returning `removed`,
`stale` or `readOnly`. Discard the handle when the menu closes. Selection
changes are harmless; an edit, permission or mode change, or a destroyed
editor invalidates the action. Nested, read-only previews have no handle.
Removing a reference dispatches one undoable edit and leaves its file alone.

The built-in file action delegates to the optional `linkedFiles().delete(src)`
for local references. The host resolves the path relative to the note, checks vault
identity and file revision, confirms, and returns `deleted` or `cancelled` (or
rejects on failure). Only `deleted` permits removing the captured occurrence.
If completion is stale, the file has already been deleted and the note is left
alone. Undo restores the note reference only. The host retains responsibility
for other notes, files and pending saves.

### Completing a drawing edit

For existing files or fenced blocks, `drawingContent(source)` returns
`empty`, `present`, `unsupported` or `invalid`. Show a selectable placeholder
on `empty`. Metadata may still be present. The function checks PWO composite
SVG, basic SVG roots containing plain shapes or descriptions, supported flat XY InkML and reproducible PWO ink.
Other valid XML or unrecognised drawing payloads return `unsupported`.
This classification describes the source independently of a user's edit.

Pass the original file text (or `null` to create a diagram) to `editDrawingResult`.
The promise rejects for invalid or unsupported source or editor failure. Handle its successful results separately:

| Status | Host action |
| --- | --- |
| **cancelled** | Leave the note and attachment as they were. |
| **unchanged** | No write, including when Done leaves a new or previously empty surface empty. |
| **saved** | Offer the returned `text` through the host's revision-checked save. Inspect its format when an InkML sketch acquires a diagram object. |
| **emptied** | Done removed the last object or trace of a previously populated drawing. No replacement bytes are returned. The original source is still with the host. |

The editor counts objects and traces, including transparent objects and single samples.
The embedded API performs no filesystem operation. For an inline drawing the host
can remove the exact edited occurrence in one undoable transaction. For linked
files it must confirm file and reference removal separately, bind the decision
to the vault, file and affected note revisions, and keep the original on refusal or conflict.
An editor undo restores an occurrence and cannot restore a file deleted by the host.

Supported sources are exact PWO SVG writer output (including composite diagrams),
full or compact InkML which PWO can reproduce exactly, and the flat XY InkML profile
of the source-preserving timeline. That timeline edits trace elements in the original
XML and keeps document annotations, comments and remaining identifiers. Simple XY
opens in the timeline. Existing compact/full capture format is preserved.
Other SVG/InkML sources require a separate copy or another editor. A missing,
malformed or unsupported source must never be treated as an empty drawing.
The original `editDrawing` signature and behavior remain available.

### Synchronisation and update by the host

The host keeps the credentials, synchronises the vault and installs the
application; PWO draws the views and tells the results in the user's
language. The views use nothing but the host object they are given, and
ask nothing with the browser's dialogs.

`SyncSettingsView` and `syncNow` take a host with (EMBED-027):

| Method | Answers |
|---|---|
| `status()` | `{ configured, url, username }`, never the secret |
| `save({ url, username, password })` | `{ ok: true }` or `{ ok: false, error }` |
| `forget()` | `{ ok: true }` or `{ ok: false, error }` |
| `sync(label)` | `{ ok: true, summary }` or `{ ok: false, error }`; `summary` is `{ uploaded, downloaded, deletedLocal, deletedRemote, conflicts: [{ path, copy }] }`, `copy` missing when the remote version was restored |

The view reads `status()` when it is made and when `refresh()` is called
(when the vault changes, for example). It fills the address and the user
name from it, never the password. It calls `save` only with an absolute
HTTPS address, ending with a slash, and otherwise says why in the page; the
password field is emptied once saved. `sync` is given the local date and
time, `2026-12-13 09:41`, for the host to name the conflict copies with. The
buttons are disabled while a call runs. The error codes `no_vault`,
`not_a_folder`, `read_only`, `not_configured`, `not_https`, `too_long`,
`unauthorized`, `not_found`, `network`, `invalid`, `local`, `path` and
`failed` have their own messages; any other code, and a method that throws
or rejects, gives the general one.

`AppUpdateView` and `updateApp` take a host with `update()`, which answers
`{ ok: true, report: { status: 'upToDate' | 'installing', commit } }` or
`{ ok: false, error }` (EMBED-028). The message gives the first 10
characters of the commit. The error codes `android_only`, `manifest`,
`invalid`, `download`, `corrupt`, `too_large`, `cache`, `write`, `no_file`,
`no_activity`, `join` and `failed` have their own messages; any other code,
and a method that throws or rejects, gives the general one. The host
decides where the button and the command appear.

### The vault of the host

A host application that runs PWO's own page sets `globalThis.pwoHost`, or a
promise of it, before PWO's main module runs. PWO then opens the host's
vault as its only folder (EMBED-004):

```js
globalThis.pwoHost = { label: 'My vault', notes }
```

`notes` is a `NotebookHost` (`src/host/vault-provider.ts`). Notes are named
by opaque identifiers, and every change carries the revision it was based
on:

| Call | Answers (`kind`) |
|---|---|
| `list()`, `listFolders()` | `[{ noteId, path, stamp? }]`, `[path]` |
| `read(noteId)` | `opened` (`path`, `source`, `revision`) |
| `statNote(noteId)` | `stat` (`path`, `revision`) |
| `write({ noteId, baseRevision, source })` | `saved` (`revision`) |
| `createAt(path)` | `created` (`noteId`, `path`, `revision`) |
| `createFolder(path)` | `created` or `exists` |
| `renameNote({ noteId, baseRevision, name })` | `renamed` (`path`, `revision`); `name` has no extension |
| `deleteNote({ noteId, baseRevision })` | `deleted` |
| `renameFolder(path, name)`, `deleteFolder(path)` | `renamed` (`path`), `deleted` |

Any of them may also answer `conflict`, `refused`, `invalid`, `exists` or
`failed`.

- **Saving** (EMBED-005): the note being edited keeps the revision it was
  opened with, whatever the index reads of it meanwhile. On `conflict`,
  `refused` or `failed`, the draft stays and the user chooses.
- **Dialogs**: the explorer asks for names and confirmations in the page,
  not with `window.prompt` or `confirm`, which a Tauri window refuses.
- **Limits**: the vault holds notes (`.md`, `.base`, `.canvas`), and the
  inserted files when the host gives `notes.files` (see below); other files
  are refused. Notes and folders are renamed in place, not moved to another
  folder. Inserted files are renamed and moved only when the host gives
  `files.rename` (EMBED-020); otherwise renaming one is refused.

### The policy of the host's window

PWO's page works under a strict policy (EMBED-008, `e2e/host-csp.spec.ts`):
no inline script, no `eval`, workers from the application or `blob:`.
`connect-src` must allow `'self'`: PWO reads some of its own files with
`fetch`, such as the engine of the graph of the notes (WebAssembly). It
needs no other site.

Under such a policy, what needs a frame of its own or the network does not
work: running code cells (the cell says so), downloading the model of the
meaning of the notes (the dialog says so, and its files can be chosen
instead), remote pictures, Git hosting, synchronisation and AI providers.

### Following and driving PWO from the host

Two optional members of `pwoHost` (EMBED-007, EMBED-010, `src/host/shell.ts`):

```js
globalThis.pwoHost = {
  label: 'My vault',
  notes,
  // Called once the vault is open.
  ready(shell) {
    shell.on('open', ({ path }) => showPanelsOf(shell.idOf(path)))
  },
  // Drawn when no note is open, instead of PWO's start screen.
  startPage(container, signal) {
    container.append(myPage())
    signal.addEventListener('abort', () => myPageIsGone())
  },
}
```

| Member of `shell` | Gives |
|---|---|
| `current()` | the path of the open note, or `undefined` |
| `notes()` | the paths of the notes, sorted, as last listed |
| `idOf(path)` | the host's `noteId`, or `undefined` |
| `open(path)` | a promise: `true` when that note is now the open one, `false` when another stays open |
| `reveal(path)` | a promise, once the note is shown in the tree |
| `sync()` | a promise, once the vault was listed again and the tree shows it; the links follow in the background |
| `on(event, listener)` | a function that stops listening |

| Event | Detail | When |
|---|---|---|
| `'open'` | `{ path }` | a note was opened, or opened again |
| `'save'` | `{ path }` | the host answered `saved` |
| `'rename'` | `{ from, to, kind }` | a note (`file`) or a folder (`directory`) was renamed in the tree; one event for a folder, not one per note |
| `'delete'` | `{ path, kind }` | a note or a folder was deleted in the tree; one event for a folder |

An error thrown by `ready`, `startPage` or a listener is logged and PWO goes
on; when `startPage` throws, PWO shows its own start screen.

PWO does not see the changes the host makes to its vault by itself: call
`sync()` after them. The open note is never reloaded: if it changed in the
vault, its next save answers `conflict` and the user chooses.

### The index of the host

A host that keeps its own index of the notes gives it as `notes.index`
(EMBED-012, `StorageNoteIndex` in `src/fs/types.ts`). Every call is
optional, and `null` means "nothing" (no vault open):

| Call | Answer |
|---|---|
| `backlinks(path)`, `mentions(path)` | `[{ path, contexts }]` |
| `search(query, { case? })` | `[{ path, snippets }]`, the best first |
| `graph(opts?)` | `{ nodes: [{ path, kind, tags? }], edges: [[from, to]] }`, `kind` being `note`, `missing`, … |
| `aliases()` | `[{ alias, path }]` |

PWO then shows the backlinks, the unlinked mentions, the search and the
graph from them, and resolves links by the names listed and the host's
aliases, without waiting for its own index. A call that is missing, answers
`null` or fails leaves PWO's own index in use. The answers must include the
changes PWO made through `notes.write` once that call has resolved. The tags,
properties and tasks still come from PWO's own index.

`graph()` is called with no argument, as before, unless the user shows the
inserted files in the graph (EMBED-019, off by default, kept per folder with
the other choices of the graph). PWO then calls `graph({ attachments: true })`,
whose answer adds nodes `{ path, kind: 'attachment' }`, `path` being the
resolved vault path with its extension, and edges `[note, file]` from each note
inserting or linking the file; a link to a file the vault does not hold is a
`missing` node, and only the files some note uses are nodes. An older host
ignores the option, and its `attachment` nodes may hold the target as
written: PWO keeps an `attachment` node only when its path is one of
`files.list()`, and drops the others with their edges. Without `graph`, or
when it answers `null`, PWO finds the files from its own index of the notes,
resolved as their pictures are, as it does in a plain folder. The files are
drawn in a colour of their own, their links dashed, and named "File" in the
table of the graph; a click opens a file as the explorer does.

The links by meaning of the graph (EMBED-021, off by default, kept per folder
with the other choices of the graph) are never asked of the host: PWO finds
them in its own index of meaning, and only while the meaning of the notes is
on. They are kept apart from the written links, as a list `meaning: [[a, b]]`
of indexes of the nodes, the smaller first, once per pair of notes; `edges`
holds the written links only, as before, and a pair already linked by a
written link is left out of `meaning`. Only notes are linked by meaning, not
files or `missing` nodes. A host that draws its own graph uses the same
shape for its links by meaning, so that both graphs read them alike.

### The model of the meaning, from the host

A host that downloads models for the meaning of the notes gives
`notes.models` (EMBED-014, `StorageModels` in `src/fs/types.ts`):

- `ensure(modelId)`: the host asks the user, downloads the model from a
  source it pins itself, checks it, and answers its files
  `[{ name, size, sha256 }]`, or `null` when refused or not available.
  PWO asks for `granite-r2-q8_0-v1`, the id Semantic Atlas uses.
- `read(sha256, start, end)`: the bytes `start` to `end` (excluded). PWO
  reads 16 MiB at a time.

The "Download" button of the meaning of the notes then asks the host, and
PWO makes no request to the model's site. The component checks each file
by its SHA-256 before it keeps it.

The index of the notes and the atlas read a note again only when its
`stamp` changed (EMBED-011). The stamp is opaque and compared for equality
only, within a session; a note without one is read again at each refresh.

### The files inserted in the notes, from the host

A host that keeps the files inserted in the notes (pictures, sounds,
videos, PDF) gives `notes.files` (EMBED-016 to EMBED-018, `StorageFiles`
in `src/fs/types.ts`). PWO uses it only when all five calls are there; any
of them may reject, and PWO shows the message in the page:

| Call | Answer |
|---|---|
| `list()` | the vault paths of every file that is not a note (pictures, documents, tables…) |
| `read(path)` | the bytes (`Uint8Array`) of pictures, sounds, videos and PDF; `null` for the others (a `.docx`) or a file not there |
| `uses(path)` | `[{ path, contexts }]`, the notes whose pictures, embeds or links resolve to the file, or `null` |
| `delete(path)` | `{ kind: 'deleted', path }`, or `{ kind }` with `cancelled`, `missing`, `refused` or `failed` |
| `write(path, bytes, baseSha256?)` | `{ kind: 'saved', path }`, or `{ kind }` with `conflict`, `exists`, `invalid`, `tooLarge`, `refused` or `failed` |
| `rename(from, to, { skip }?)` (optional) | `{ kind: 'renamed', path, updated, failed }`, or `{ kind }` with `missing`, `exists`, `invalid`, `refused` or `failed` |

- The explorer lists the files beside the notes, opens them like any
  picture or PDF of a folder, and the pictures of the notes are read through
  `read`.
- `delete`: the host asks the user in its own dialog, naming the notes that
  use the file and saying where it goes (the trash or erased). PWO asks
  nothing before it, from the explorer or from "Delete the file…" in the
  menu of a picture; once `deleted`, the picture leaves the note, and
  `cancelled` changes nothing.
- `write` with `baseSha256` (hexadecimal) replaces the file only if its
  bytes still have that SHA-256, else `conflict`; without it, it makes a new
  file, `exists` when the path is taken. `invalid` is an empty file, an
  unclean path, or a type other than picture, sound, video or PDF;
  `tooLarge` is over 64 MiB; `refused` a read-only vault. PWO uses the
  `path` answered. A picture opened from the explorer and saved, and a
  picture of a note retouched, painted or redrawn (EMBED-018), are written
  over the bytes read; a copy is made next to the note under a free name
  such as `photo (2).png`, the next name tried on `exists`. A new drawing or
  painting of a note (EMBED-023) is a new file next to the note,
  `drawing.svg` or `painting.png` or the next free name.
- A file listed whose `read` answers `null` (a document such as `.docx`)
  opens with a message in the page saying that it cannot be read from the
  vault, in the language of the interface.
- `rename` (EMBED-020) is optional. `to` is a full vault path, so the call
  also moves the file to another folder; a rename in place passes the
  folder of `from` and the new name. Renaming (F2 or the menu) and moving
  (drag and drop, cut and paste) an inserted file in the explorer go
  through it; a name typed without an extension keeps the file's. The host
  rewrites the links of the notes using the file, each in the form it was
  written (a wikilink by name stays a name while it is unique, else gets the
  path; a Markdown link gets the path relative to the note), and answers
  the stored `path`, which PWO shows, and the notes whose links it rewrote
  (`updated`) or could not (`failed`). The open note, when in `updated`, is
  read again if it has no unsaved changes; otherwise its changes are kept
  and the user is told that its links changed in the vault. The notes of
  `failed` are named in a message in the page, and the other answers, or a
  rejection's message, are told there too. The host refuses dotted names
  and the types of notes (`.md`, `.base`, `.canvas`); notes keep
  `renameNote`. Without `rename`, renaming an inserted file is refused, as
  before.
- `rename`'s third argument `{ skip }` (EMBED-025, since 1.8.0) lists the
  notes whose links the host must leave as they are: PWO passes the open
  note when "Rename or move the file…" is chosen in the menu of one of its
  pictures, because the editor points that note's pictures to the new link
  itself, keeping its unsaved changes. It is best effort: a host that
  ignores it rewrites the open note too, and saving the note may then ask,
  as for a note changed in the vault. The other notes of `updated` are read
  again and those of `failed` named in the page, with the messages of
  EMBED-020.

### Untimed InkML stroke timeline (DRAW-033, embedding API 1.13.0)

Check `canEditInkTimeline(inkText)` from `embed.js` before offering the timeline.
Call `await editDrawing(host, inkText, { timeline: true })` on activation.
The host provides the original XML. A successful edit returns InkML text;
an unchanged document returns the original string and Cancel returns
`null`. If the source is unsupported the promise rejects before any write.
Check the active file and its revision when committing a changed result.
The editor itself performs no file I/O. Use `drawingSvg(inkText)` for a
read-only preview.

The timeline edits the order and coordinates of direct XY traces, preserving
the surviving XML nodes, including annotations, comments and trace IDs.
Serialization after an edit may change XML formatting. Ordinals are not
recorded times; the editor does not generate a T channel. The ordinary
`editDrawing` entry also takes this protected path for ink with annotations
or trace IDs. Other ink keeps the existing freehand editor by default.

### Editing untimed strokes from a canvas (embedding API 1.14.0)

The thumbnail strip selects an original trace. Play and Pause step through
the sequence at the chosen preview pace. Zoom centres on the selected stroke.
These controls do not add timing data or change the drawing. Moving a stroke
earlier or later edits its XML document order. Moving a sample edits its XY
position. An author-defined duration, an overlapping track, and a recorded
device timestamp have different meanings. This editor persists none of them.

Pass an optional fourth argument to `new CanvasView(bytes, ctx, fileName, fileHost)`.
Even an empty object selects reference-only file cards and group backgrounds.
The canvas never calls `ctx.folderProject` in this mode. Its JSON holds paths
and board layout. For an unchanged hosted board, save returns the original bytes.

| Host action | Contract |
| --- | --- |
| `pickFile()` | Optional. Return a promise of a literal path relative to the active vault root, or null to cancel. A cancelled or obsolete picker adds nothing. |
| `openFile(ref)` | Optional. A user requests a file with `{nodeId, path, subpath?}`. Check current vault and permissions before reading. |
| `editDrawing(ref)` | Optional. A user requests editing a linked SVG or InkML. The host resolves the reference and checks format, read/write access and revision. Read-only boards offer opening only. |

For a drop from the host's tree, look up the item in the authorised catalogue,
then call `view.addFileReference(path, {clientX: event.clientX, clientY: event.clientY})`.
It returns the new card ID, or null for a rejected addition. Omit the position
to add at the viewport centre. Use ordinary canvas edges to connect these cards.
The API treats path segments literally, without URL decoding. Check identity
and permissions again when the user opens a saved board reference.

For supported XY InkML use the timeline contract above. Check the original file
and revision again before writing changed XML. For external SVG or a different
InkML profile, offer an explicit conversion to a new file if supported.
The host owns storage, conflict handling and full-screen presentation.

### On-demand file previews (embedding API 1.15.0)

Supply `fileHost.readPreview(ref, {signal})` to offer **Show preview** on
individual file cards. Authorise the literal path and current vault generation on
every request. Read a bounded excerpt or decode a thumbnail locally, checking
the signal, generation and file revision again before returning. Reject or return
null on refusal. The canvas displays a generic failure message.

Return `{kind:'text', text}` (at most 16,384 UTF-16 code units) or
`{kind:'bitmap', pixels: ImageData}` (at most 1,024 × 1,024 pixels).
The canvas inserts plain text or copies decoded pixels. It loads no URL and
writes no preview to storage. The host chooses how to safely produce a preview
from a supported file, including any treatment of SVG or InkML. The canvas does
not enforce limits on host file reads or decoding. At most four requests may
remain unresolved, and at most four previews may be open or loading.

**Hide preview**, a structural redraw (including undo), and disposal discard
the preview and abort outstanding reads for the affected cards. Late answers
are ignored even if the provider continues. Call `view.revokeFilePreviews()`
**synchronously before locking or switching vaults** to clear all displayed
previews and permanently disable requests in that view. Create a new view for
the next authorised session. This controls the view and its owned canvas
pixel buffers. The host manages its own copies and the preceding file reads.

### Recording and replay in a note (embedding API 1.16.0)

To create a handwriting attachment, open the editor with an empty InkML root:
`editDrawing(host, '<ink xmlns="http://www.w3.org/2003/InkML"/>', {tool:'free',sketch:true,ink:'full'})`.
Cancel returns null. Inspect `drawingFormat(result)`: ink alone can be stored as
an .inkml attachment. If the author adds a rectangle, text or another diagram
object, store the complete .svg returned by the editor. It holds the editable
composition and an InkML layer. Insert the acknowledged attachment's relative
path into the note. Recheck permissions, destination and revision on write.

Call `await prepareInkReplay(source)` on opening the recorded attachment. It
returns null for untimed ink or an unsupported timing profile. Otherwise
`{width,height,durationMs,timing,strokes}` describes the ink layer: each
stroke carries `points` (XY pairs), `timesMs` on the playback clock, `color`,
`width` and optional `pressure` and `opacity`. Reveal each point when its
time is reached. A common capture clock preserves pen-up gaps. For
`timing: 'stroke-local'` the measured sequences from unrelated clocks play
back to back; their intervals are unknown. This reader accepts explicit
samples and local format references, up to 4 million text units, 4,096 strokes
and 50,000 samples. It performs no file I/O. Playback of a mixed diagram shows
the ink layer; its shapes, labels and connectors remain in the original SVG.

For pressure-sensitive strokes, pass the visible prefix of the point and
pressure arrays and the nominal width to `inkPressurePath(points, pressure, width)`.
Set the returned string as the SVG path's `d`, use the stroke colour as its
fill, disable its stroke and apply the original opacity. A single sample is a
dot. Two empty arrays give an empty string. The maximum prefix length is 4,096.
Provide one pressure from 0 to 1 per XY pair, finite coordinates from
−1,000,000 to 1,000,000 and a finite width from 0 to 10,000 drawing units.
Invalid input returns null. A host should identify unsupported paths explicitly
and retain the original drawing for display.

Call `await flattenInkTiming(source)` only after explaining that sample times,
durations and recorded pauses cannot be recovered from the flattened copy.
Offer Cancel by default. Write a new attachment only after confirmation and
permission from the host. A result equal to the input means the supported
source was already untimed. A null result means the format cannot be safely
flattened. Leave the existing attachment and note link in place on cancellation,
refusal or conflict. The operation has no file access and affects only the
current ink layer. Raster images keep their own metadata and animation.
Embedded SVG animations and nested SVG of unknown composition are refused.

## Hooks for a host application

An application that embeds PWO's editor (Ardoisix, for example) gives it a
`ViewContext` (`src/app/views.ts`). Besides `embedFile`, which finds and
reads the file of an embed, optional members let it change how notes show
other files and what becomes of them:

- `renderEmbed(target, bytes, part)` (MD-030) is called once the file of an
  embed (`![[…]]`) has been read, before the editor draws it. `part` holds
  the `path` found and what follows `#` (`heading`, `block` or `page`).
  Return a DOM node to show inside the embed's frame — which keeps its title
  and its **↗** — or `undefined` to let the editor show the embed. It is
  asked for nested embeds too, and an exception counts as `undefined`. The
  frame of an embed the host drew has the class `note-embed-host`.
- `linkPreview: false` (DOC-058) turns off the preview of a note shown when
  the pointer rests on a link to it (DOC-057). The preview is on whenever
  `embedFile` is given, unless this is `false`. It does not start while a
  mouse button is held, and after a key (other than a modifier) it is
  hidden and none starts until the pointer moves.
- `linkedFiles()` (EMBED-016, EMBED-018, EMBED-023, EMBED-025, since 1.3.0) gives the
  files the pictures of the note link to (`![](photo.png)`, `![[photo.png]]`),
  or `undefined` when the document is not a note of a folder. A host that
  embeds the editor implements this `LinkedFiles` (`src/app/views.ts`)
  itself; PWO's own application implements it for its folders and for a
  host's vault. `src` is the link as written in the note, relative to it:
  - `delete(src)`, when the storage asks the user itself, adds "Delete the
    file…" to the menu of such a picture. It answers `'deleted'` (the
    picture then leaves the note) or `'cancelled'`, and rejects with a
    message the editor shows.
  - `saveEdited(src, { bytes, mediaType }, original)` is called once such a
    picture was retouched, painted or, for an SVG drawing, redrawn (since
    1.6.0): ask the user, write, and answer the
    link the note now writes (the same when the file was replaced, the
    copy's otherwise), `null` to keep the previous picture, or `undefined`
    when the link names no file. Without `linkedFiles`, or on `undefined`,
    the edited picture is kept in the note itself rather than lost behind
    its old link.
  - `store(bytes, mediaType, name)` (optional, since 1.6.0) is called for a
    new drawing (`'image/svg+xml'`, `name` `drawing.svg`) or painting
    (`painting.png`) inserted in the note. Write it as a new file next to
    the note, or where the host keeps the files of its notes, under a free
    name (`drawing (2).svg` when `drawing.svg` is taken), and answer its
    link relative to the note, unencoded, which the picture's `src` then
    holds. Answer `undefined` when there is no file storage, and `null`
    when storing failed and the user was told: in both cases the picture is
    kept inside the note, as without `store`. A rejection is shown to the
    user and keeps the picture inside the note too. PWO's application
    writes through `files.write` without a base in a host's vault, and
    through the folder's storage otherwise.
  - `rename(src, to)` (optional, since 1.8.0) adds "Rename or move the
    file…" to the menu of such a picture. The new link is asked in the page,
    the current one given, the name selected without its extension; a name
    typed without an extension keeps the file's. `to` is that link, relative
    to the note and unencoded. Rename or move the file, make the links of
    every other note follow, but do not rewrite the note being edited: the
    editor points every picture of it with the same `src` to the link you
    answer (relative to the note, unencoded), as a change of the note that
    can be undone and is saved with it. Answer `null` when cancelled, or
    failed and the user was told; a rejection's message is shown in the
    page. Cancelling the question, or typing the same name, calls nothing.
    PWO's application gives it in a host's vault whose `files` has `rename`
    (through `files.rename(from, to, { skip: [note] })`), not in a plain
    folder, where the links to a file (embeds by name among them) would not
    all follow.
- A host that reads notes itself with `readMarkdown(text, { resolveImage })`
  must also pass `keepImageLinks: true`, so that each resolved picture keeps
  the link it was written with. Without it, the pictures are read as data
  only: they have no link for `linkedFiles()` to act on, and saving the note
  writes every one of them into it as a `data:` URI.

## Markdown interoperability fixtures

The versioned [Markdown interchange corpus](https://github.com/progressive-web-office/progressive-web-office.github.io/tree/main/tests/fixtures/markdown-interop)
pairs synthetic notes and an attachment with machine-readable expectations.
Run `npm test -- tests/markdown-interop.test.ts` to check PWO's reader and
writer. Consumers can use the same inputs to record their own round-trip
behavior and diagnostics.

The round-trip and inspection tests target Ardoisix revision
`9a0e039db6c094dfaa2c91682fca75b29ecec53d`. Build the CLI and supply its
executable when running the exchange from PWO.

```sh
ARDOISIX_BIN=/absolute/path/to/ardoisix npm test -- --environment=node tests/markdown-interop.test.ts
```

The test sends the original Markdown and PWO's export of each of the ten
notes to `markdown-roundtrip`. For the nine valid inputs, Ardoisix must
preserve the text of each version exactly. PWO then reimports it and
checks the paragraphs, properties, wikilinks and image references against
the corpus. PWO supplies the fixture's image bytes during reimport. The
attachment cases also reopen the exported Markdown alone to verify that
the paths remain available when the files are missing. The `attachment-paths`
case distinguishes two same-named images by their bytes, and tracks ordinary
hyperlink destinations independently.

The mixed collection includes ordered text lists and an `instrument` mapping
with `unit: mm` and `scale: 2`. PWO retains that mapping and the multiline
Unicode property as raw frontmatter. For the malformed flow list, the CLI
must report an error and leave standard output empty.

For the same two inputs, `markdown-inspect` returns the properties as tagged
JSON values. The test compares them with the Ardoisix expectations in
`tests/fixtures/ardoisix-inspect.json`. The `source` entry describes the
original note. A value of `null` means that inspection must reject it.
`afterPwoExport` records a different expected result where PWO changes the
source. For example, Ardoisix reads an explicit empty title as an empty
string, and the title is absent after PWO exports the note. Both date-like
values in the scalar fixture are observed as text in this Ardoisix version.

An additional synthetic note checks signed 64-bit identifiers before and after
PWO export. The inspection test reads large integers from the JSON reviver’s
original source digits as `BigInt` (Node.js 22 or later). This keeps adjacent
identifiers distinct and preserves the difference between numbers and quoted text.

Each CLI call is compared with a second call using `--diagnostics`. Both
must have identical standard output bytes and exit status. The diagnostic
on standard error must contain exactly the expected status, refusal code
(or `null` on success), and `loss_assessment: "not_performed"`. This also
applies to notes with image references. The exchange checks the refusal
codes for malformed YAML, an unsupported mixed list, invalid UTF-8 and
input larger than 8 MiB. A UTF-8 note of exactly 8 MiB is accepted.

To reproduce a result, record the revisions of both applications and the
corpus version. The regular PWO suite skips the exchange when
`ARDOISIX_BIN` is unset.

### Markdown tasks in a host tab

Mount the view with `const view = new TasksView(container, host)`. The host supplies the following methods and enforces access when each one runs.

| Method | Contract |
| --- | --- |
| `notes()` | Resolve to the paths in the current scope. The host chooses the whole vault or one folder. |
| `read(path)` | Resolve to `{text, revision?}` or reject if unavailable. |
| `write(path, text, revision?)` | Check the opaque revision atomically and return `{ok:true, revision?}` or `{ok:false, code}`. Use `conflict` for a stale revision and `refused` for a denied write. |
| `open(path, line?)` | Open the note with a one-based line hint. |
| `changed?(listener)` | Subscribe the view to scope or content changes and return an unsubscribe function. |

`await view.refresh()` rereads the host scope. Call `view.destroy()` when closing the tab.
A toggle rereads the selected item, replaces its single state character and passes back the revision from that read. A conflict refreshes the list. Hosts that omit revisions cannot detect edits made between that read and the write.

### Verifying a Pages release

The Pages workflow sets `PWO_PAGES_RELEASE` to the full Git commit. The entry and its JavaScript chunks include this revision in their URLs so a cached empty response from an earlier release cannot prevent the new release from starting. The embedding entry keeps its stable name. If the application module fails to load, its startup screen offers a reload that preserves local files and the current URL.
