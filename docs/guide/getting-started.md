---
description: Open the app, install it as a PWA, create, open and save files.
---

# Getting started

Progressive Web Office is a Progressive Web App (PWA): a web page that can be installed
and works offline. Everything happens in your browser — files are never sent
to a server.

## Opening the app

The app is published at
**[progressive-web-office.github.io](https://progressive-web-office.github.io/)**
(the **Open the app** link at the top of this documentation); its start
screen links back here.

To host your own copy, serve the built application (`just build` then deploy the `dist/` folder to any
static web server) or run it locally with `just dev` and open the printed URL.

## Installing

In Chromium-based browsers, use the *Install* icon in the address bar
(or *Add to Home screen* on mobile). In Safari, use *Share → Add to Dock / Home
Screen*. Once installed, the app starts without a network connection.

Where the browser supports the File Handling API, the installed app registers
itself for the supported file types, so you can open a file with
*Open with → Progressive Web Office* from your operating system.

### Recovering a blank installed app

Open [the public recovery page](https://progressive-web-office.github.io/docs/recover.html) in the same browser profile as
the installed app while connected to the internet. Save any work in other PWO
windows, then choose **Repair the offline application**. Wait for **Open PWO**.
The repair verifies application files in PWO's offline cache and fetches a fresh
copy of damaged files. Local notebooks, drafts, settings and attachments stay
on the device. For a self-hosted installation, open `docs/recover.html` under the application URL.

## Start screen

The start screen offers:

- **New document**, **New spreadsheet**, **New presentation**
- **Open file…** — or drop a file anywhere in the window. Drop **several
  files** (PDF, Word, OpenDocument…) or **a whole folder** at once and they
  open in the [folder panel](./folders.md), the first document shown: no need
  to zip them first.
- the list of **recent files** (stored only in your browser)

### Ardoisix notebook

In the shared notebook, **Modules complémentaires** offers a bundled,
declarative title-filter view. Enable it explicitly, enter a literal title
fragment and request a search; only titles authorised by the open vault are
shown. Disabling the view, closing its dialogue or leaving the vault clears
its results and invalidates pending requests. The view does not install code,
read note bodies or use the network. Its permission lasts only for the open
dialogue. The native application's isolated third-party extension host and
the semantic Atlas plugin are not provided by this browser view.

On the PWO start screen, **In this browser** lists one **Documents** vault for all files and folders already saved to PWO’s browser storage. Choose it to open the existing folder. The same list shows each named Ardoisix vault and its protection type. Choosing an encrypted vault brings up its password prompt. The Documents trash, history and device synchronisation apply to the Documents vault.

Choose **Ardoisix (experimental)** on the start screen. Give each vault a name and choose its storage when creating it. **Non chiffré** is the default. **Chiffré** requires a password at each opening. Losing it makes the notes unrecoverable. Vault names stay visible in the selector.

For encrypted vaults the password manager can save **Vault name (UUID)** as the username. Choose the matching entry to fill both the identity and password. The UUID belongs to the file and stays the same when transferred. If you give an imported copy a local alias, that alias appears before the UUID.

With no note open, the desktop start page offers **Nouvelle note**, **Note du jour**, **Aller au fichier**, content search and the command palette. Clear vaults also offer **Nouvelle base** and **Nouveau canevas**, which create editable documents in the vault. On desktop the explorer, editor and context panel appear side by side. Click a calendar day to open its daily note. If it is missing, the calendar creates the note with its initial text. A dot marks days with a note. **Aujourd’hui** opens today’s note, the calendar icon opens local events, and the gear sets the folder, name format, heading and template for this session. The vertical ribbon also opens the daily note and calendar. Incoming and outgoing links use saved Markdown in the open vault. On phones, tap the tab count beside the note title to switch tabs or create a note. The floating **Menu** opens the ribbon and reveals the toolbar after typing. Choose a side panel there to reach the explorer or calendar. **Menu → Actions du coffre** includes the simple Markdown editor. To leave that editor, save any drafts and tap **Revenir au carnet complet**. The visual notebook reopens the same note. In visual and reading mode, **Liens entrants** under the note shows a passage from each citing note. Tap a passage to open its source. Expand **Mentions non liées** to find plain-text mentions in other saved notes. This section can be switched off in editor settings.

Use the **⋯** menu beside a panel tab to move it to the opposite side or join another group. Drag a side separator to widen the explorer or calendar, or focus it and press the arrow keys. **Panneaux** reopens closed panels and restores the initial layout. Use the gear for searchable settings, including seven themes, and **À propos** for the browser build and licence.

Inside the notebook use Ctrl (⌘ on Mac) with **S** to save, **K** or **O** to find a note, **P** for commands, **Alt+N** (⌥N with ⌘ on Mac) to create and **,** for settings. Browser or operating system shortcuts can take precedence before the page receives a key. The start page and toolbar expose these actions by click or touch.

Save Markdown notes with **Enregistrer**. Use the explorer to search titles and note text, the tabs to switch drafts, and **Actions du coffre → Changer de coffre** to open another vault. The original encrypted web notebook appears as **Mon carnet**. Vaults are specific to this browser profile. Clearing site data removes them. Save all drafts in a new encrypted vault, then choose **Exporter le coffre chiffré** to download a password-protected copy. From **Mes coffres**, choose **Importer un coffre chiffré (.kdbx)** and enter the file password. If the name already exists, choose another local name. Each import creates an independent copy.

The shared `notes/1` format carries Markdown notes up to 16 MiB per encrypted file. The native file adapter and the web notebook have exchanged a synthetic file in both directions. Attachments, plain vault export and migration of earlier encrypted vaults are outside this version.

Choose **Ouvrir une vue .base** under **Actions du coffre** in the shared workspace and select a local YAML definition. Ardoisix Core evaluates the first view against saved notes in the open vault. Select a result to open the note. This file picker shows matching paths. A base opened inside a clear vault uses the full base renderer. The definition and results stay in memory.

For example, save this definition as `terrain.base` and open it to find notes with the `terrain` tag:

```yaml
filters:
  and:
    - file.hasTag("terrain")
views:
  - type: table
    name: Terrain
```

### Templates, properties and recent notes

In a visual note, place the caret and choose **Actions de la note → Insérer
un modèle…**. Pick a note from the vault. The notebook fills `{{title}}` with
the current note's name and adds any missing properties. Existing values win.
For example, if the template specifies room B and the note already specifies
room A, the note keeps room A.

Choose **Panneaux → Plan de la note** to see headings in the active note.
Select one to scroll to it in visual or reading mode. In Markdown mode the
cursor moves to the start of the heading line. The outline follows edits.

Choose **Panneaux → Toutes les propriétés** to explore the saved notes.
Expand a property to see its values, then a value to open a matching note.
The notebook reads properties locally with the same engine as the desktop
application. After the first online load, the panel also works offline.
To try the experimental tree for tags and links, turn on **Panneaux ManyUI**
under **Paramètres → Mots-clés**. The regular panels remain available if
the experimental ones cannot load.

Open a new tab with **+** to find **Modifiées récemment**. The most recently
edited note comes first. The list belongs to the vault and stays encrypted
in an encrypted vault. **Paramètres → Fichiers et liens → Notes récentes**
lets you change the number shown (20 by default) or clear the list.

### Formatting and drawings in Ardoisix

In Visual mode, use **Paramètres → Éditeur → Outils de la barre** to add
**Insérer une image** or rearrange the formatting tools. On a phone, tap
**Insérer** above the keyboard and choose **Insérer une image**.

The image button imports a local PNG, JPEG, GIF or WebP (up to 2 MiB per file)
into the Markdown. It also accepts SVG and InkML as drawing sources. On a clear
vault the pen creates a separate file under `Dessins/` next to the note.
Its arrow lets you keep the sketch inside the note instead. An ink-only sketch
keeps its InkML. Adding shapes keeps the whole scene as SVG. To replay timed
ink, open the drawing and select “Lire le tracé”. Untimed ink has no recorded
clock. A clear backup containing drawing files uses format version 2.
In an encrypted notes/1 vault, drawings stay inside the encrypted Markdown.


## Languages

The interface is available in **English**, **French** (Français) and
**Simplified Chinese** (简体中文). The language is chosen from your browser
preferences on the first visit; change it with the 🌐 language selector on the
start screen — the choice is remembered in this browser.

## Light and dark theme

The theme button in the toolbar cycles between **◐ System** (default: follows
the light or dark setting of your device), **☀ Light** and **☾ Dark**. The
choice is remembered on this device. Slides keep their own background in
every theme.

**The paper of documents** — *View › Paper of documents* in a text document,
or *Settings › General* — is **As the theme** (default: white paper with a
light theme, dark paper with a dark theme), **Light** (dark text on white) or
**Dark** (light text on black, for reading at night). On dark paper the text
keeps its colours turned towards light ones (red stays red, a highlight stays
yellow) and the pictures, drawings and diagrams keep their own colours. Only
the screen changes: printing, the PDF and the saved files keep the colours of
the document.

## Recent files and recovered drafts

A document saved **in the browser** (*Save ▸ In the browser*, or in the
folder *Browser storage*) appears in **Recent files** marked 🗄️ *Browser
storage*: it reopens from there, as it is now, not as an old copy. The card
**🗄️ In this browser** of the start screen lists all of them.

To open one quickly, **Go to file…** (`Ctrl+Shift+O`, or from the command
palette `Ctrl+Shift+P`) lists the documents kept in the browser — and those
of the folder open — the latest first, each under its folders (the first and
the last ones always shown, the middle cut when the path is long): type part
of the name or of the folder, then `Enter`.

Files you open are added to **Recent files** on the start screen (up to 12,
files under 100 MB), with their format, size and the date and time they were
last opened. The copies are stored only in this browser (IndexedDB);
**×** removes an entry and deletes its stored copy, **Clear recent files**
removes them all.

While a document has unsaved changes, a draft is saved in the browser every
30 seconds. If the tab is closed or crashes, the start screen offers to
**restore** it. Saving or closing the document discards the draft.

## Saving

::: tip Files, browser, sharing, collaboration, Git, cloud, synchronisation, backups…
[Where are my documents?](./where.md) compares them all, and tells which to choose.
:::

- **Save** (<kbd>Ctrl</kbd>+<kbd>S</kbd>) writes the file in its current format.
- **Save as…** converts to another format of the same family
  (for example `.docx` → `.odt`, `.xlsx` → `.ods`, `.pptx` → `.odp`).

When the browser supports the File System Access API you choose where to
save; otherwise the file is downloaded.

A dot (●) next to the file name indicates unsaved changes; the browser warns
you before closing the tab in that case.

## Renaming the file

Click the file name at the top of the window to rename it. Only the name is
edited: the extension is shown beside it and kept (typing it again does not
double it). <kbd>Enter</kbd> (or a click elsewhere) renames, <kbd>Esc</kbd>
cancels.

- A file of the open [folder or archive](./folders) is renamed there; the
  folder panel, and the links of other notes to it, follow.
- Another file takes the new name the next time it is saved; the recent
  files list it under its new name.
- Its [versions](#versions) follow it.
- A file of a Git repository, Grist or a Nextcloud / WebDAV server keeps the
  name it has there.

## Versions

Each time you save a document (to a file, a folder, Nextcloud or a Git
repository), the app keeps a copy of it in this browser: **🕘 History** lists
them, newest first (the last 30 per document, an unchanged save adds none).
There you can:

- **Keep the current state** as a version, with an optional name ("Sent to
  the class");
- **Compare with now**: what changed since that version — lines added,
  removed or changed, the words struck through or underlined (see
  [Comparing versions](./git.md#comparing-versions));
- **Open** an older version: it replaces the content of the document, which
  stays where it is, so saving makes it the current one;
- **⬇ Download** a version as a file, or **✕** delete it.

Versions stay in this browser only: clearing the site's data erases them.

## Keyboard shortcuts

| Shortcut | Action |
|----------|--------|
| <kbd>Ctrl</kbd>+<kbd>O</kbd> | Open a file |
| <kbd>Ctrl</kbd>+<kbd>S</kbd> | Save |

## Documentation, source code and About

The start screen shows three buttons under the title: **📖 Documentation**
(this site), **⌨️ Source code** and **ℹ️ About**. In the toolbar, **?** opens
the documentation and **ℹ** the About window.

**About** shows the version and
the git commit of the build, whether the app is installed and works offline,
and links to this documentation, the source code, the changelog and the
problem tracker. Its **QR code** opens the app on another device: scan it with
a phone camera. Click it to show it full screen, which is easier to scan from
a distance or on a projector. **Open-source components** lists the libraries
the app is built with, with their exact versions, licences and project
pages. When reporting a problem, **Copy details** copies the version, the
browser information and the component versions to paste into the report.

## Limits

Files larger than 200 MB (ZIP archives: 1 GB, read one file at a time) are refused to keep the browser responsive.

## On a phone

On a narrow screen the header keeps one line: the document name, **Save**
and **⋯**, which holds the other actions (open, save as, share, collaborate,
print, close…). Editing toolbars are a single row: swipe it sideways to
reach the other buttons, so that the document stays visible above the
keyboard.

## Read-only

🔓 in the header (in **⋯** on a phone) shows the open document **read-only**:
toolbars disappear and nothing can be changed by accident; a banner reminds
it. **Edit** allows changes again; **Edit a copy** turns it into an
untitled copy, saved as a new file. Save does not write a read-only
document (Save as keeps a copy).

Documents from a place that cannot be written, such as a folder opened
read-only by the browser, always open read-only: only **Edit a copy** is
offered.

## Keyboard shortcuts on a Mac

This guide writes the shortcuts as on Windows and Linux. On a Mac, an iPad
or an iPhone, <kbd>⌘</kbd> does what <kbd>Ctrl</kbd> does, and the
application shows its shortcuts as Apple does: <kbd>⌘</kbd> for Ctrl,
<kbd>⌥</kbd> for Alt and <kbd>⇧</kbd> for Shift, so *Find and replace
(⌘F, ⌘H)* and <kbd>⇧⌘P</kbd> for the command palette (UI-025).

## Command palette

![The command palette: every action, by category](/screenshots/palette.png)

Press <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd>, click **⌘ Commands** in
the header, or — on a phone — the round **⌘** button at the bottom right of
the screen. The palette holds **every action of the screen**: the buttons of
the toolbars and panels, those folded in their menus (Insert, Format, Share,
Review…), the *Save as* formats, and what the document's context menu offers
(fields, springs, the rows and columns of the table the cursor is in).

- With nothing typed, it lists them all **by category**: browse it to see
  what can be done.
- Type part of an action's name or of its category, in any order: *table*,
  *insert image*, *share*, *docx*, *solution*… Each is shown as
  **Category: Action** — *Share: Sync by QR*, *Insert: Table*.

While a document is open, *Home* goes back to the start screen (the
document is closed, after asking if it has changes).

<kbd>↑</kbd> <kbd>↓</kbd> choose one, <kbd>Enter</kbd> runs it,
<kbd>Esc</kbd> closes the palette; on a phone it takes the whole screen. The
keyboard shortcut of a command, when it has one, is shown beside it: next
time, use it directly.

