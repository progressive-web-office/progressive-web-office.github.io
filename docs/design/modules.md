---
search: false
description: Design note (proposal, not decided) — PWO modules that run both as a Progressive Web App and as a native application, with PWO as the entry point; Ardoisix as the first module.
---

# Modules: one PWA, native applications too (design note)

- Status: **proposal, not decided** (2026-12-10). Kept for when the
  integration of Ardoisix becomes a priority; questions 1 to 5 of §11 stay
  open. No requirement, test or code follows from it until they are
  decided — except the two fixes of question 6, which stand on their own.
- Written jointly by the PWO side and the Ardoisix side. This note in PWO
  is the source of truth; the Ardoisix specification links to it and
  holds the requirements of its own side.
- Changes to the shared contracts (the host contract, the extension points,
  the anchors Ardoisix depends on today) are agreed by both sides first.

## 1. Goal

Every module of Progressive Web Office can run:

- **as a Progressive Web App**, in the browser, offline, installable;
- **as a native application** (desktop, then mobile), with **PWO as its
  entry point**: the same interface, the same documents, the system's file
  system and capabilities through a native host.

**Ardoisix**, an encrypted notes vault with a native core, is the first
module integrated this way. What is decided for it must hold for the other
modules.

Not in scope here: the content of each module's features, the sync
protocol of Ardoisix, the store of third-party extensions.

## 2. Where we start

- **PWO** is one web application. Its components (editor, Markdown reader
  and writer, explorer, palette, atlas) have no public, versioned API:
  another project can only reuse its built files.
- **Ardoisix's desktop alpha** (Tauri 2) assembles its interface with
  `tools/assemble_desktop_ui.py` (Ardoisix `db3762f`). The script takes
  `pwo-notes-desktop-prototype` at a pinned commit and the PWO build. About
  70 Ardoisix files sit on top of it: workbench, dock, settings, graph,
  panels, bases, canvas, calendar, and the extensions' realm. The Rust host
  implements the prototype's `HOST-CONTRACT.md`.

Ardoisix depends on PWO in four ways, each of which breaks when PWO changes:

1. **Text patches**: 35 on the prototype's files and 2 on minified chunks of
   the PWO build, each anchored on an exact string that must occur once.
2. **Imports of build chunks**, found by file-name prefix and exported
   symbol:
   - `editor/DocumentEditor`, `fs/MemoryProvider`, `model/allParagraphs`;
   - `html/blocksToDom`, `markdown-reader/readMarkdown`,
     `markdown-writer/writeMarkdown`;
   - `vault/NoteVault`, `search/FolderIndex`, `palette/openPalette`;
   - `i18n/setLocale`, `calendar-view/CalendarView`, `view/CanvasView`.

   They come with a chunk found by its content (the schema, containing
   `ProseMirror-widget`), the index, editor and panel stylesheets, and the
   workers and WebAssembly files (`embed.worker`, `analysis.worker`,
   `engine.wasm`, `embed.wasm`).
3. **The page's structure**: Ardoisix finds PWO's elements by their ids and
   classes (`#notebook`, `.desk`, `.deskbar`, `#incoming`,
   `#notebook-plugins`, `.note-pane`, `.ProseMirror`, `.note-reading`,
   `.doc-scroll`, `textarea.note-source`…). It uses them to improve property
   fields, copy wikilinks, select headings with <kbd>Shift</kbd>+<kbd>↑</kbd>,
   show backlinks at the end of a note, and dock the panels.
4. **Two globals**, which most patches call:
   - `globalThis.ardoisixVault` receives hooks: `name`, `kind`, `readOnly`,
     `openSettings`, `configured`, `autosave`, `openLink`,
     `viewFile`/`showViewFile`, `resolveWiki`, `recentNotes`,
     `editorMounted`, `codeRendered`;
   - `globalThis.ardoisixShell` is exposed by `shell.js`: `configure`,
     `host`, `notes`, `current`, `open`, `inspect`, `run`, `idOf`, `sync`.

   Together they are, de facto, the list of extension points PWO lacks
   (§8).

The patches on minified chunks and the chunk imports break with any PWO
build. Replacing them comes first.

## 3. Words

| Word | Meaning here |
|---|---|
| Module | A part of the suite with its own data and logic (text documents, spreadsheets, Ardoisix…), loaded by PWO |
| Host | What gives a module its storage and system services: the browser, or the native shell |
| Host contract | The versioned API a module calls on its host; the same in the browser and natively |
| Capability | An optional part of the host contract, discovered at run time |
| Shell | The native application: one window or more, the bridge to native code, the updater |
| Extension | Code installed by the user (a plugin), not part of PWO or of a module |

## 4. The boundary between PWO and a module

Proposed by the Ardoisix side; to be decided.

| Side | What |
|---|---|
| Ardoisix | the encrypted vault format and its keys, locking and unlocking, sync (planned), the Rust core (incremental index, backlinks, summary of tags and properties, graph data, validation of settings, vault templates), the native host, the MCP server, the isolation and permissions of extensions |
| PWO | the editor, the Markdown reader and writer, the explorer, the palette, the atlas, the generic workspace |
| To decide | the dock, the settings window, the graph view, the panels of backlinks, tags and properties, the views of bases and canvases, the calendar: generic interface in PWO, fed by a module through the host, or kept in Ardoisix |

In the PWA, Ardoisix would be a **module loaded on demand**, declared by a
manifest (identifier, version, capabilities it needs and provides), reached
by a route, with a storage backend implementing the host contract. Its
encryption runs in a worker: the keys are never in the page.

## 5. The host contract, version 1

Generalised from `HOST-CONTRACT.md`, versioned with SemVer.

### 5.1 Core (every host)

Notes read, written (with the base revision, atomically), created, listed,
renamed, duplicated, deleted; folders listed and created; settings. Every
call answers with an **outcome kind**: `opened`, `saved`, `conflict`,
`refused`, `invalid`, `failed`. Identifiers and revisions are opaque and
not secret (revisions look like `r<n>` today).

The calls Ardoisix's Rust host implements today: `list`, `read`, `write`,
`statNote`, `canMutateNote`, `create(title)`, `createAt(path)`,
`listFolders`, `createFolder`, `renameNote`, `duplicateNote`, `deleteNote`,
`listIndexable`.

### 5.2 Capabilities (optional, discovered)

What Ardoisix's native host adds today, written as *method → Tauri command
→ result*. Unless noted, a failure answers `null` or `[]`. The last column
says what PWO does in the browser.

**Index and links**

| Method | Result | In the browser |
|---|---|---|
| `listIndexable()` → `notes_list_indexable` | `string[]` | `list()` filtered by extension |
| `graph()` → `graph_get` | `{notes: [{path, tags, …}], links: [{from, to}]}` | the discovery snapshot |
| `backlinks(path)` → `note_backlinks_get` | `[{path, contexts: string[≤5]}]` | `discovery.js`, computed in JavaScript |
| `summary()` → `vault_summary_get` | `{tags: [{name, count}], properties: [{name, kind, count}], notes, skipped}` | — |
| `propertyValues(name)` → `property_values_get` | `[{value, count, notes[≤100]}]` | — |
| `baseView(source, {view, path})` → `base_view_get` | a view, or `{kind: 'invalid', message}` | — |

**Files and opening**

| Method | Result | In the browser |
|---|---|---|
| `statNote(noteId)` → `note_stat` | the note's state | (core) |
| `folderIcons()` → `folder_icons` | `{path: emoji}` | — |
| `setFolderEmoji(path, emoji)` → `folder_set_emoji` | `saved` \| `invalid` | — |
| `revealNote(noteId)` → `note_reveal` | `opened` \| `invalid` | — |
| `openNoteFile(noteId)` → `note_open_default` | `opened` \| `invalid` | — |
| `openExternal(url)` → `open_external` (http(s) and mailto only) | `opened` \| `invalid` | `window.open` |
| `openUri(url)` → `open_uri` | `opened` \| `cancelled` \| `invalid` | — |

**Settings**: `settings()` → `settings_get` gives `{device, vault}`;
`setDeviceSettings` and `setVaultSettings` answer `saved`, `invalid` or
`failed`, validated in Rust.

**Extensions**

| Method | Command |
|---|---|
| `plugins()`: `[{id, name, version, author, description, desktopOnly, enabled, granted, intact, network, digests, url, manifest}]` | `plugins_list` |
| `installPlugin()` (a folder chosen in a dialog) | `plugin_install` |
| `fetchPlugin(link)`: a review `{token, source, repository, tag, id, name, version, author, description, desktopOnly, files: [{name, size, sha256}]}`, or `failed{code}` | `plugin_fetch` |
| `installStagedPlugin(token)`, `discardStagedPlugin()` | `plugin_install_staged`, `plugin_discard_staged` |
| `configurePlugin(id, enabled, granted)` | `plugin_configure` |
| `setPluginNetwork(id, hosts)` | `plugin_network` |
| `removePlugin(id)` | `plugin_remove` |
| `pluginData(id)`, `savePluginData(id, data ≤ 1 MiB)` | `plugin_data`, `plugin_data_save` |

Outcomes: `installed`, `saved`, `removed`, `cancelled`, `failed{code}`. The
browser has none of this today; it would need a sandboxed frame with its
own origin per extension.

**Vaults** (the gate, outside the notes' host):

- `vaults`, `add`, `forget`, `choose(kind)`, `templates`;
- `createWithDialog(template)`, `createFolder(template)`;
- `open(path, secret, readOnly)`, `openFolder`, `copy`, `lock`, `status`,
  `pending`;
- `exportMarkdown(mode)`, `importMarkdown`, `about`, `version`.

In the browser, this would be a folder chosen with File System Access or
the origin private file system, with WebCrypto in a worker for an encrypted
vault.

**Planned, not done**: allowing an extension to handle file types
(`set_file_types`, needed for Pencil's `.pencil` files), and attachments
(where inserted pictures go, set per vault).

### 5.3 Implementations

| Host | Storage | Notes |
|---|---|---|
| Browser | Origin private file system, File System Access, IndexedDB | what PWO uses today |
| Native | Tauri commands, Rust | one namespace of commands per module (§6) |

## 6. The native shell

Proposed: **one Tauri shell** whose entry point is PWO and which loads the
modules, Ardoisix first. A shell per module would repeat the security work
(protocols, content security policy, isolation), the updater and the
signing.

- The Rust side becomes a workspace: the shell's crate, and one crate per
  module exposing its commands under its namespace.
- Platforms, in order: macOS (the only one built and tested so far), then
  Linux and Windows, then iOS and Android.

## 7. Packaging PWO

The Ardoisix side needs a **versioned npm package** of PWO's components
(ES modules, types, SemVer), in this order of priority:

1. mounting and configuring the workspace (today
   `globalThis.ardoisixShell`);
2. extension points of the editor and the reader: hooks on property fields
   (suggested links and values), copy and paste of wikilinks, selection on
   headings;
3. registering panels, commands and buttons in the explorer, the dock and
   the palette;
4. stable CSS custom properties for themes.

Until then, **vendoring** PWO's source with its provenance recorded (commit
and checksum) is acceptable.

*To be studied on the PWO side: splitting the application into an
application and packages, what becomes public API, how it is versioned,
built and tested, and its cost.*

## 8. From text patches to extension points

The inventory comes from the Ardoisix side (`db3762f`). Priority 1 breaks
with every PWO build or blocks the work, 2 is needed, 3 is cosmetic.

### 8.1 On the PWO build (priority 1)

| Coupling | Why | What replaces it |
|---|---|---|
| `note-properties` chunk: `` if(i.startsWith(`[`)){let e=r(i); `` | YAML reads an unquoted `key: [[Note]]` as a nested list; Ardoisix shows the link as written | a fix in PWO's property reader, or a hook that parses property values |
| `editor` chunk: Backspace in an empty list-property field | it removes the last item; Ardoisix asks first | a fix in PWO, or a `beforeRemoveItem` hook |
| the chunk imports (§2) | Ardoisix needs these classes and functions | entry points of the package exporting them |

### 8.2 On the prototype

| File (patches) | Patch | Prio | What replaces it |
|---|---|---|---|
| `shell.js` (9) | exposes `globalThis.ardoisixShell` | **1** | a workspace handle returned by `mount()`: `configure`, `host`, `notes`, `current`, `open`, `inspect`, `run`, `idOf`, `refreshFromHost`/`sync` |
| | `positionPlugins` skipped: Ardoisix docks the panels | 2 | an option turning off the built-in panel layout, or registering docks and panels |
| | `configured(patch)` after a settings change | 2 | an `onSettingsChanged` event |
| | read-only vaults open in reading mode | 2 | a `readOnly` option |
| | autosave per entry | 2 | an `onDirty`/`onChange(entry)` event and a `save(entry)` method |
| | external links opened by the host | 2 | an `onOpenLink(href)` handler that may take the link |
| | « Enregistré dans le coffre », twice | 3 | i18n, or an option giving the status texts |
| | the paste and drop file blockers let files through when `ardoisixVault.insertsFiles(target)` says so | 2 | an `onInsertFiles(files, target)` handler that may take the files |
| `discovery.js` (8) | wikilinks resolved by the host (`resolveWiki`), 2 patches | **1** for large vaults | a wikilink resolver capability: the host's index answers `resolve(name, from)` |
| | search as you type, on a cached snapshot (6 patches) | 3 | a PWO option, or PWO's default |
| `note-pane.js` (8) | reading mode forced for read-only vaults and viewed files | 2 | a registry of views by file type: `registerFileView(ext, {render, modes})` |
| | `.base` and `.canvas` drawn by `viewFile`/`showViewFile` | 2 | the same registry |
| | a click on a wikilink in the visual editor opens the note, <kbd>Alt</kbd>+click in the panel | 2 | an option for what a click on a link does |
| | `editorMounted(editor, fileName)` | 2 | events of the editor's life cycle, with the entry |
| | `readMarkdown(source, ardoisixVault.markdownOptions(fileName))`: images resolved from the vault (`resolveImage`) | 2 | an image resolver capability: the host answers `resolveImage(src, from)` |
| | `blocksToDom(…, ardoisixVault.readerImages(doc))`: images shown in reading mode | 2 | the same image resolver, used by the reading view too |
| | `codeRendered(fragment, infos)`: labels of code blocks | 3 | a hook after the reading view is drawn |
| `library-controls.js` (4) | the settings button opens the host's settings | 2 | an `onOpenSettings` option |
| | « Nouveau coffre » hidden; title and storage notice | 3 | `branding` and `storageNotice` options |
| `workspace.html` (3) | title, subtitle, Ardoisix's styles and boot | 3 | a mount API: the host owns the page |
| `vault-session.mjs` (2) | the vault's name from the host; `createVault` off for one vault | 3 | `vaultName` and `singleVault` options |
| `notes-tabs.js` (1) | recent notes first in the tab chooser | 3 | a `recentNotes` provider |

### 8.3 What PWO would offer

Gathered from §8.1 and §8.2, the API the package would need:

1. **Entry points** exporting the editor, the Markdown reader and writer,
   the model, the vault, the index, the palette, the calendar and canvas
   views, the locale, with the styles, workers and WebAssembly as assets.
2. **`mount(container, options)`** returning a **workspace handle**
   (`configure`, `host`, `notes`, `current`, `open`, `inspect`, `run`,
   `idOf`, `refreshFromHost`).
3. **Options**: `vaultName`, `singleVault`, `readOnly`, `branding`,
   `storageNotice`, status texts, the built-in panel layout on or off,
   `recentNotes`, what a click on a link does, search as you type.
4. **Events and handlers**: `onSettingsChanged`, `onOpenSettings`,
   `onDirty`/`onChange` with `save(entry)`, `onOpenLink`, `onInsertFiles`,
   the editor's life cycle (with the entry), after the reading view is drawn.
5. **Registries**: views by file type, docks and panels, commands of the
   palette.
6. **Hooks on properties**: parsing a value, before an item is removed,
   suggestions of links and values.
7. **Host capabilities PWO can call**: wikilink and image resolution, backlinks,
   graph, summary, property values, views of bases (§5.2).
8. **Stable CSS custom properties** for themes. PWO's ids and classes stay
   private: what Ardoisix does through them today becomes a hook above.

## 9. Isolation

**Today, in Ardoisix:**

- **Origin and sandbox.** Each installed extension runs in its own origin
  (`ardoisix-plugin://<id>/`), in a frame sandboxed with `allow-scripts
  allow-same-origin`, under a strict content security policy. On Windows
  and Android, all extensions share one origin
  (`http://ardoisix-plugin.localhost/<id>/`): they are cut off from the
  application but not from each other.
- **What is refused.** Frames and forms are refused, and there is no key to
  the native bridge.
- **Network.** It is opened per extension through `connect-src`, to at most
  8 HTTPS hosts checked in Rust.
- **Files.** They are pinned by SHA-256, and reads are granted per vault.
- **Installing from a GitHub link.** Rust downloads only from GitHub's own
  hosts, checking every redirect and size limit, and stages the files. The
  user then reviews the source, the digests, the comparison with the
  catalogue and the risks. Installing takes exactly the reviewed files,
  through a token over their digests, and leaves the extension disabled.

**The gap**: **every PWO script** runs in the top-level page, next to the
bridge to native commands. This includes the bundled panels such as the
atlas.

**Proposed rule for the contract:**

- **only trusted first-party code** runs in the page that holds the bridge;
- module or extension interface code from a third party reaches the host
  only through a **message port limited to the capabilities granted to
  it**;
- native capabilities are scoped per window or webview;
- on platforms where extensions share one origin, the contract says so and
  limits what they may share.

## 10. Licences

PWO and Ardoisix are both AGPL-3.0-or-later, with the same copyright
holder: no conflict for packaging, vendoring or one native application.
Third-party extensions (Semantic Atlas, Pencil: MIT) are installed by the
user, not bundled. Every bundled dependency is checked (REUSE, SPDX).

## 11. Questions for the user

1. The boundary (§4): which of the views "to decide" move into PWO?
2. The shell (§6): one shell with PWO as entry point, as proposed?
3. Packaging (§7): one package or several, published where, and is
   vendoring acceptable meanwhile?
4. The isolation rule (§9), including for PWO's own bundled panels such as
   the atlas.
5. The order of the work: which extension points first.
6. The two patches on PWO's build (§8.1) look like fixes PWO could make on
   its own, each with its requirement, before any package exists: reading
   an unquoted `key: [[Note]]` as a link, and asking before Backspace
   removes the last item of a list property. Do them first?

## 12. Next steps

1. ~~Complete §5.2 and §8 with the Ardoisix side~~ (done, Ardoisix
   `db3762f`). Study, on the PWO side, the cost of splitting into packages
   (§7).
2. The user validates this note.
3. EARS requirements on both sides, then tests and code, one feature per
   pull request.

### Shared Ardoisix notebook

After a vault opens, PWO loads the desktop notebook frontend in its own document
and supplies the selected web vault's note operations. Both clear and encrypted
vaults use this path. The browser package retains the password and handles
persistence. The editor receives note IDs, Markdown and opaque revisions. A
failed save keeps the workspace open when switching vaults, exporting, or
returning home. The Markdown-only editor remains available for recovery.

The production host opens the notebook under a build-specific directory so an HTTP cache can retain an older release without mixing its shell files with the current release. The editor entry has a content-addressed alias beside the public embed entry. The service worker precaches the versioned notebook. Older hosts keep their original online paths. Both versions use the same browser vault catalogue and records (MODULE-013).

The notebook shares the explorer, tabs, visual editor, frontmatter properties,
Markdown source and reading view. The calendar, note links, start page, settings, About window and dock are shared native UI components. Browser adapters supply supported actions and data. Graph visualization, native attachment services and plugins require their own adapters. The shell's own
content policy blocks network requests from embedded note images.

From the vault chooser, select a vault, choose **Supprimer ce coffre**, retype its exact name and confirm. This removes its local notes or KDBX ciphertext, including for a locked vault. Exported files remain available. A concurrent change requires a fresh confirmation.
