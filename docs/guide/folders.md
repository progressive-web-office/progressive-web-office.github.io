# Folders and master documents

## Working on a folder

**Open a folder** (start screen) asks where the documents are. You can also
**drop a folder**, or several files, anywhere in the window: a dropped
folder opens as itself — and can be written where the browser allows it
(Chrome, Edge), read-only elsewhere — and several files open together as a
read-only folder, *Dropped files (n)*; the first document is shown.

**Open a folder** (start screen) asks where the documents are:

- **a folder of this device**;
- **browser storage**: a space kept by the browser for this site, with
  nothing to choose or allow, available offline and to the other apps of the
  same site (QRShare); clearing the site's data erases it;
- a **Nextcloud / WebDAV** account added with ☁ (see
  [Nextcloud / WebDAV](./cloud.md));
- a **Git repository** (GitHub, GitLab) of an account added with
  **Open from repository…** (see [Git repositories](./git.md)): choose the
  repository and the branch.

It then opens it as a project: its
documents are listed in a panel on the left, by sub-folder (a sub-folder
opens when you click it), under the folder itself — the first entry of the
tree, which folds the whole tree and whose right-click menu acts on the
whole folder (new file, import, download, **Pseudonymise…**, see
[Pseudonymisation](./pseudonymisation.md)). Click a document to open it; 📁
in the header shows or hides the panel.

The panel's toolbar manages the folder:

| Button | Action |
|--------|--------|
| ＋ | new Markdown note, in the selected folder, opened right away |
| 📝 📊 📽️ | new text document, spreadsheet or presentation (OpenDocument or Microsoft Office, as chosen in the settings), opened right away; a new drawing (.svg) is in the right-click menu |
| 📁＋ | new folder |
| 📥 | import files of this device into the selected folder |
| ✎ | rename the selected file or folder (<kbd>F2</kbd>) |
| 🗑 | delete the selected files and folders, after confirmation (<kbd>Del</kbd>) |
| ↻ | reload the folder |
| ⊟ | collapse all the folders |
| ◎ | show the open document in the tree |
| *Sort by* | order by name, date (newest first), size (largest first) or type; folders stay first, and the choice is remembered |

Each file shows its size and the date it was last changed (the full date in
its tooltip).

Drag a file or folder onto another folder (or onto the empty space below the
tree, for the top of the folder) to move it. The open document follows when
it is renamed or moved.

**Importing files**: drop files or folders from the desktop onto the tree
(onto a folder, or onto a file to import next to it), or use 📥. A name
already taken gets a number (`notes 2.md`).

**Context menu**: a right click on an entry (or the <kbd>Menu</kbd> key, or
<kbd>Shift</kbd>+<kbd>F10</kbd>) lists what can be done with it: open,
rename, duplicate, copy, cut, paste, download, copy the path, delete; on the
empty space below the tree, new document, new folder, import and paste.

**Copy, cut and paste**: <kbd>Ctrl</kbd>+<kbd>C</kbd>,
<kbd>Ctrl</kbd>+<kbd>X</kbd> then <kbd>Ctrl</kbd>+<kbd>V</kbd> in the tree
(or the context menu) copy or move the selected files and folders into the
selected folder; a name already taken gets a number. *Duplicate* makes a copy
next to the original (`plan 2.md`).

**Download**: a file is downloaded as it is; a folder, or several entries,
as a ZIP archive.

**Several at once**: <kbd>Ctrl</kbd>+click (<kbd>⌘</kbd>+click on macOS)
adds or removes an entry, <kbd>Shift</kbd>+click selects a range,
<kbd>Ctrl</kbd>+<kbd>A</kbd> selects every entry shown. Deleting or dragging
then acts on all of them.

**Undoing a deletion**: after a deletion, *Undo* (or <kbd>Ctrl</kbd>+<kbd>Z</kbd>
in the tree) puts the files back. Deletions larger than 64 MB cannot be
undone; the confirmation says so.

**Keyboard**: in the tree, <kbd>↑</kbd> <kbd>↓</kbd> move,
<kbd>Home</kbd> <kbd>End</kbd> go to the first and last entry,
<kbd>→</kbd> opens a folder (then goes into it), <kbd>←</kbd> closes it (or
goes to its parent), <kbd>Enter</kbd> opens a document,
<kbd>Shift</kbd>+<kbd>↑</kbd>/<kbd>↓</kbd> extends the selection.

- **Save** writes the document back into the folder, in place. *Save as*
  writes a new file wherever you choose (it is not added to the folder);
  the document then follows that new file.
- **Search the folder** first lists the files whose **name** contains the
  words, then looks for them in all its documents at once (Markdown, LaTeX,
  text, BibTeX, Word, OpenDocument), ignoring case and accents. Click a
  result to open the document at the first match.
- **Links between documents**: a link to another file of the folder
  (`[chapter 1](chapters/one.md)`, a relative link in a Word or OpenDocument
  file) opens that document with <kbd>Ctrl</kbd>+click
  (<kbd>⌘</kbd>+click on macOS). Links to web pages open in a new tab.
- The folders are remembered: the start screen offers to reopen the last
  five folders of the device (the browser asks again for permission). The ✕
  next to one forgets it; the folder itself is not touched.

Chromium-based browsers (Chrome, Edge, Opera…) read and write the folder in
place. Other browsers open it **read-only**: documents can be read and
searched, and Save downloads a copy.

Hidden folders (`.git`…) and `node_modules` are left out.

## Linked notes

A folder of Markdown notes works as a set of linked notes:

- `[[Note]]` links to the note `Note.md` (in the same folder first, then
  anywhere in the folder, then by one of its `aliases:` in the front matter);
  `[[Note#Heading]]` goes to a heading, `[[Note#^id]]` to a block,
  `[[Note|shown text]]` shows another text. A click on a link shows it in a
  bubble (*Open* goes to the note; see [links](./documents.md#links));
  <kbd>Ctrl</kbd>+click follows it, and so does a click while reading; a link
  to a note that does not exist yet offers to create it. The pointer resting
  on a link to a note shows the beginning of the note (with <kbd>Ctrl</kbd>
  held, at once) — not while a mouse button is held, and after a key not
  until the pointer moves, so that selecting text or typing near a link is
  not interrupted; a key hides it.
- **How a link finds its file** — for wiki links, embeds (`![[…]]`),
  pictures and the file cards of a canvas, in this order: the path relative
  to the file naming it (`Sessions/S1.md`, `../Index.md`); the path from the
  root of the folder; a file whose path ends with the path named (a vault
  of notes kept in a folder of a ZIP archive names its files from its own
  root); a file of the same name. When several files match, the nearest to
  the file naming it wins: its own folder, then the most folders in common.
  Names compare without case; a note may be named without `.md`.
- Typing `[[` lists the notes of the folder, those whose name starts with
  what you type first; typing `#` and a letter lists the tags already used.
  <kbd>↑</kbd>/<kbd>↓</kbd> choose, <kbd>Enter</kbd> or <kbd>Tab</kbd>
  insert, <kbd>Esc</kbd> closes the list. After `[[Note#` the headings of
  that note are listed, after `[[Note#^` its paragraphs (`[[#` and `[[#^` for
  the note itself); a paragraph that has no identifier yet gets one, written
  at its end (`^x1y2z3`), when you choose it.
- **Note identifiers**: **🆔** in the explorer (or *New note with an
  identifier* in its menu) creates a note named after the date and time,
  `202410031530 Untitled.md`, with `id: 202410031530` in its front matter.
  `[[202410031530]]` links to it whatever its title becomes: a link made of
  8 to 14 digits goes to the note whose name starts with them, or whose front
  matter has that `id`.
- **Embeds**: `![[picture.png]]` shows a picture of the folder. `![[Note]]`
  shows that note in place, read-only — `![[Note#Heading]]` the section under
  the heading, `![[Note#^id]]` the block — with **↗** to open it; embeds alone
  on their line inside it are shown too, up to three levels, and a note
  already shown is not shown again. `![[file.pdf]]` shows the first page of
  the PDF file (`![[file.pdf#page=3]]` another page), and audio and video
  files (`mp3`, `wav`, `ogg`, `m4a`, `flac`, `webm`, `mp4`, `mov`) are
  played in the note.
- **☰ Outline** (in the *Document* menu of the toolbar) shows the headings
  of the document beside it; a click goes to a heading, and the heading of
  the part shown is marked.
- Under the page of the open note, **Linked from** lists the notes linking
  to it (backlinks), each with the words around the link, then the
  **related notes**: those sharing its tags or linked with it either way,
  the closest first, with the shared tags (FOLDER-026).
- **Find unlinked mentions** lists the notes writing its name — or one of
  its aliases — without a link; **Link** makes the first such mention in
  that note a link (`[[Note|as written]]`).
- **⚙** sets where the backlinks are shown (*at the bottom of the page* or
  *in the side panel*), their order (*by name* or *latest changed first*),
  the words around each link, and the unlinked mentions; **▾ Linked from**
  folds them. The settings are kept for the next notes.
- Renaming or moving a note in the panel updates the `[[links]]` to it in
  the other notes, and their relative Markdown links (`[text](Folder/Note.md)`,
  encoded or not).
- The YAML front matter of each note (tags, aliases, any key) is kept as it
  is.

### Properties of a note

The front matter of a Markdown note is shown above its page as a card of
**properties** (NOTE-001): tags as coloured chips, `[[links]]` and web
addresses as links to follow, dates, yes/no boxes and numbers. A link
written without quotes (`project: [[Alpha]]`) is a link too, kept as
written until changed, then quoted (NOTE-008).

- **Edit** changes a value in place; a value holding a link shows the link,
  and its pencil ✎ changes it. *Add a property* (or **View › Add a
  property…**) adds one with its type; the ✕ of a row removes it. The front
  matter is written back in its order, the other lines as they were.
- In the field of a list (tags, aliases, links), <kbd>Backspace</kbd> when
  it is empty marks the last item, and a second <kbd>Backspace</kbd>
  removes it; any other key leaves it (NOTE-009).
- To **reorder** the properties, drag one by its name (mouse, pen or
  finger) onto another: a line shows where it goes. Or press
  <kbd>Alt</kbd>+<kbd>↑</kbd> or <kbd>Alt</kbd>+<kbd>↓</kbd> in its field.
  The front matter is written in that order, each property with all its
  lines, the title and the other document properties among the others; the
  order of a note read is kept (NOTE-011).
- **Read** shows the values only, drawn: links, chips, dates in words.
- **YAML** shows the whole front matter as text, to change at once — taken
  back when you leave the field.

The way chosen is kept for the next notes; **View › Properties of the note**
hides the card.

### Daily notes and calendar

The **📅 Calendar** section of the folder panel shows the month (FOLDER-027):
a dot under each day that has its note; a click opens it, or creates it;
**‹ ›** change the month, **Today** comes back. **📅** in the panel's header
opens **today's note**, created when there is none.

With no folder open, the command palette (`Ctrl+Shift+P`) has **Calendar of
the notes** and **Today's note**: they open the documents kept in the
browser as the folder, then the calendar or today's note.

**⚙** sets:

::: v-pre

- **Name** — the format of the date, `YYYY/MM/YYYY-MM-DD` by default: a
  folder per year and per month (`Daily notes/2026/10/2026-10-05.md`), the
  note named after its day. `YYYY` year, `MM` month, `DD` day,
  `ddd`/`dddd` weekday, `MMMM` month name, `ww` week, `[text]` written as it
  is; each `/` makes a folder — `YYYY-MM-DD` puts them all in one.
- **Folder** — where the daily notes go, `Daily notes` by default (empty for
  the root of the folder).
- **Template** — a note copied into each new daily note, its fields filled:
  `{{title}}`, `{{date}}`, `{{date:dddd D MMMM}}`, `{{time}}`, `{{heading}}`
  (the date as a title, see below). Without one,
  a daily note gets the properties built in — `timestamp` (the day, at the
  time it is created), `year` (`[[2026]]`), `MOC`, `type`
  (`[[Daily note]]`), `title`, `description`, `tags` (`#daily`), `see
  also`, `previously`, `events`, `references`, `subsequently`. **Create the
  template, to change it** writes them as `Templates/Daily note.md` and uses
  that note from then on; its note begins with `date:` and the date as its
  title (`# Monday, October 5, 2026`).
- **Title** — how that date is written: in full, long or medium words of
  your language and region (*Monday, October 5, 2026* / *lundi 5 octobre
  2026*), as `YYYY-MM-DD`, or in a format of your own.

:::

### Tags

**Tags** (below the tree) lists the tags of the notes, the most used first
with the number of notes: the `tags` (or `keywords`) of their front matter,
and `#tags` written in the text (`#todo`, nested `#course/semester-1`; not
in code, links, headings or colours like `#fff`). Click a tag, or search
`#tag`, to list its notes. **✎** renames a tag in every note of the folder.

In the notes of the folder, `#tags` are shown as tags. The round button next
to a tag gives it a colour (red, orange, yellow, green, teal, blue, purple,
grey), used in the list and in the notes; colours are kept in this browser,
for each folder.

### Views of notes: table, cards, board

A **view** shows notes of the folder side by side (NOTE-003): the projects
with their status and due date, the people of an organisation, the books
read. *New view of notes…* in the command palette makes one; it is a file
of the folder, `Projects.view.yaml`, opened like a document:

- **Table**: one note per row, its properties as columns. Click a column's
  name to sort by it (again for the largest first); double-click a cell — or
  <kbd>Enter</kbd> on it — to change the property **in the note itself**.
- **Cards**: one card per note.
- **Board**: one column per value of a property (*Columns by*: `status`…).
  Drag a card to another column, or choose its column in the list of the
  card: the note's property follows. **＋ New note** in a column makes a note
  in that column.
- **Properties shown…** chooses the columns; **Edit the view** shows the
  file, to write its filters.

```yaml
title: Projects
from: Projects
where:
  - type = Project
  - status != archived
  - due <= 2026-12-31
columns: [name, status, due, lead, tasks]
sort: [due]
layout: board
group: status
groups: [todo, doing, done]
```

- `from`: the folder of the notes, and where notes made from the view go.
- `where`, one filter per line, all holding: `key = value`, `!=`, `<`,
  `<=`, `>`, `>=`, `key contains text`, `has key`, `!has key`, `#tag`,
  `!#tag`; `today` is today's date, and `[[links]]` compare by the name of
  the note (`lead = Ada Lovelace`). Filters are comparisons, never code.
- `columns`: the properties, and `name`, `path`, `folder`, `modified`,
  `tags`, `tasks` (done / total).
- `sort`: `-` first for the largest first; notes without the value last.
- `groups`: the columns of the board, in this order, even when empty.

A note made from the view takes what its `=` filters ask for (`type:
Project`), and the column it was made in. The view keeps only how to show
the notes: they stay the only source. The format is described by a
[JSON Schema](https://progressive-web-office.github.io/schemas/notes-view-1.schema.json).

### Bases (`.base` files)

A `.base` file of the folder is a view of its notes written in YAML: open it
from the folder panel. Its **views** are shown as tabs — a **table** or
**cards** — with the columns of `order`, the headers of `properties`
(`displayName`), sections by the value of `groupBy`, the sort of `sort` and
the `limit` of the view.

```yaml
filters:
  and:
    - file.hasTag("project")
    - file.inFolder("Projects")
formulas:
  ttc: price * 1.2
  late: if(due < today(), "late", "")
properties:
  formula.ttc:
    displayName: Price incl. tax
views:
  - type: table
    name: Open
    filters:
      not:
        - status == "done"
    order: [file.name, status, due, formula.ttc, formula.late]
    sort:
      - property: due
        direction: ASC
  - type: cards
    name: By status
    groupBy:
      property: status
      direction: DESC
    limit: 20
```

- **Filters**: an expression, or `and`, `or`, `not` lists of filters (nested
  as needed), for the whole file and for each view.
- **Expressions**: properties (`status`, `note.status`, `note["last
  contact"]`), the fields of the file (`file.name`, `file.basename`,
  `file.path`, `file.folder`, `file.ext`, `file.size`, `file.mtime`,
  `file.ctime`, `file.tags`, `file.links`), formulas (`formula.ttc`, which may
  use other formulas), `== != < <= > >=`, `&& || !`, `+ - * / %`,
  parentheses, lists `[…]`; the functions `if()`, `now()`, `today()`,
  `date()`, `number()`, `link()`, `min()`, `max()`; the methods
  `file.hasTag()` (a tag or a tag under it, `area` for `area/mech`),
  `file.inFolder()`, `file.hasLink()`, `file.hasProperty()`, and `contains`,
  `startsWith`, `endsWith`, `lower`, `upper`, `trim`, `isEmpty`, `.length`
  on text and lists; a date plus or minus a duration (`today() + "7d"`,
  `now() - "1 week"`: `y`, `M`, `w`, `d`, `h`, `m`, `s` or their names),
  a date minus a date (milliseconds), and the parts of a date (`.year`,
  `.month`, `.day`…). Dates written as text (`2026-12-01`) compare as dates.
- **Changes**: a click on a column sorts by it (a second click: the other
  way), kept in the file when it is saved; a double click on a property cell
  changes the property in the note itself, its other lines unchanged.
- **Not supported**: what the system does not know — another function or
  method, `this`, a view of another type, a key it does not read, a line it
  cannot parse — is listed above the view. A filter that cannot be evaluated
  **keeps** the notes it would have filtered, a column that cannot be
  computed shows *not supported*, a view of another type is shown as a table,
  and saving writes the file back as it was, with only the sort changed.
- Browsers do not tell when a file was created: `file.ctime` is the time of
  its last change.

### Querying the notes in SQL

The notes of the folder can be questioned in SQL (NOTE-002), from a
```` ```sql {run} ```` cell of a note — a dashboard — or from a `.sql` file
of the folder, a query kept to run again. Their front matter, tags, links
and tasks are tables:

| Table | Columns |
|-------|---------|
| `notes` | `path`, `name`, `folder`, `size`, `modified` |
| `props` | `path`, `key`, `pos`, `value` — one row per item of a list |
| `tags` | `path`, `tag` (without `#`) |
| `links` | `source`, `target` (the path of the note, or the name written when there is none), `resolved` |
| `tasks` | `path`, `line`, `text`, `done` |

`prop(path, key)` gives the (first) value of a property:

```sql
-- The people, with their organisation.
SELECT name, prop(path, 'organization') AS organization
FROM notes WHERE prop(path, 'type') = '[[Person]]' ORDER BY name;

-- The tasks still to do, by note.
SELECT n.name, k.text FROM tasks k JOIN notes n USING (path) WHERE NOT k.done;

-- The notes linking to Ada.
SELECT source FROM links WHERE target = 'People/Ada Lovelace.md';
```

The tables are read from the index of the notes for each query naming them;
changing them changes no note — the notes stay the only source. SQLite is
downloaded the first time, after you agreed (see
[Code cells](./code.md)).

### Graph of the notes

**🕸** next to the folder's name shows a map of the notes and of the links
between them (`[[wiki links]]` and relative Markdown links), each link with
an arrow towards the note it leads to. The map is laid out on your device;
nothing is sent anywhere.

- **Open a note**: double-click it, or select it and press **Enter**, or
  click its name in the table of links below the map.
- **Move around**: drag the background to move the map, the wheel zooms;
  drag a note to move it (keep **Shift** pressed to leave it there). A click
  on a note highlights it and the notes it is linked with.
- **From the keyboard** (the map focused with **Tab**): **n** and **p** go
  from note to note, the arrows move the map, **+** and **−** zoom, **0**
  shows everything, **Escape** clears the selection.
- **Around the open note**: tick *Only the notes around …* to see only the
  notes within one link of the open note, in either direction; *Links
  followed* goes further.

A link to a note not written yet leads to a hollow note of its own, the
link drawn with dashes and dots; opening it offers to create the note, at
the root of the folder. The line under the map counts the notes, the links
and the links to notes not written yet. The table lists, for each note, the notes it links to and
those linking to it: screen readers read it, and every name in it opens its
note. The map follows the theme, high contrast included, and draws the
result at once when your system asks for reduced motion.

**Links by meaning.** Once the *meaning of the notes* is on (see below),
*Links by meaning* also links each note to the notes closest to it in
meaning. *Semantic neighbours* does the same from the atlas's own analysis.
These links are dotted and drawn in a colour of their own (teal; in high
contrast, the colour of links), so they are never taken for written links.
The legend names them.

- **Pull together by meaning** (off by default, offered while links by
  meaning are shown): the notes linked by meaning draw closer, with the
  strength you set. Below the strongest setting, they pull less than written
  links. Turn it off to get back the layout of the written links alone.
- **Layout**: *By links* (the default) or *By meaning*, where the notes go
  where the map by meaning puts them, the written links drawn over them.
  The notes move from one layout to the other and the selected note stays
  selected. *By meaning* needs the meaning of the notes. Notes the map has
  not placed stand in a column on the right.
- **Group colours**: *Soft*, *Vivid* or *Okabe–Ito*, three palettes that stay
  distinct with colour-blindness. The choice is kept on this device for
  every folder.

The other choices of the graph are kept for each folder.

### Views of the notes, by their meaning

The window of **🕸** has five tabs:

- **Links**: the graph above.
- **Map by meaning**: the notes placed by what they talk about, coloured by
  group, the name of each group at its centre. The legend isolates a group;
  the table below lists the notes by group.
- **Explorer**: the same notes, coloured by the variable you choose (group,
  folder, tag, date changed, number of links) and sized by their links. You
  can show or hide the links and the **suggested links** (notes close in
  meaning, not linked yet), and drag the notes. A click on a note shows its
  card: its folder, tags, group and an excerpt. Choose a suggested note to
  explore its card without leaving the graph, or use *Open* to edit it.
  **Guided visit** starts from the selected note, the open note, or the first
  note shown. Follow the highlighted path with **Next note** and **Previous
  note**, or use **Auto-play** for one stop every six seconds. The visit follows
  semantic neighbours when available or written links in link mode. Each new
  stop opens its excerpt. Leaving the explorer pauses playback. Returning to
  it in the same open folder resumes at the saved stop.
  The selected view, colour variable and visible link kinds are remembered
  for each folder in this browser.
- **Space**: the notes in three dimensions, by meaning. Drag to turn it and
  use the wheel to zoom. The arrows turn it, **W A S D** move, **Q** and
  **E** go down and up, **N** and **P** go from note to note, and **Enter**
  opens the note. Without WebGL 2, the window says so and offers the
  explorer. The legend names the groups behind the colours and counts their notes.
- **Structure**: how the folders, links and tags agree with the groups by
  meaning. It lists the notes that seem to be in the wrong folder, the
  folders spread over several groups, and the groups whose notes are not
  linked to each other. Expand a group to see its notes in centrality order,
  their roles, and counts by last modification year. Each note contributes
  once to the year of its latest edit or to the undated count.

**Returning to a note map.** After opening a note in the graph, choose **Return
to graph** in the folder panel. Each graphical view remembers its framing and
selection while that folder remains open. Links uses the same group colours
as the map when meaning is enabled.

**Focus areas.** In **Map by meaning**, open **Focus areas** and enter one
reference text per line. Include one or more exact folder paths in wiki
links, such as `[[Physics/Work.md]]`, to use example notes for that focus.
A focus can combine examples and free text. Choose **Score focus areas**. Colour the notes by
the nearest focus, or by relevance to one selected text. The scale shows a
note’s percentile among all indexed notes in the folder. The matrix shows
each group’s mean cosine similarity to each text and the number of scored
notes. Select a cell to see its contributing notes in score order. A dash
means no score is available. Expand the timeline to plot current similarity
against last edit date and open notes from their points or the dated table. The reference texts stay in this browser.

**By meaning, or by links.** Until you turn on *meaning of the notes*, the
groups and the map come from the links, and the space waits for the meaning.
**Turn on…** explains what happens and asks first:

- The application computes on your device a short description (a vector) of
  each note, with a language model: *granite-embedding-97m-multilingual-r2*,
  by IBM, under the Apache 2.0 licence, for French and English alike.
- The model is about **130 MB**. **Download** fetches it once from the copy
  of the [release](https://github.com/SemanticAtlas/semantic-atlas-models/releases/tag/granite-r2-q8_0-v1)
  that Semantic Atlas publishes. Without the network, **Choose the files…**
  takes the three files of that release, downloaded elsewhere. Every file is
  checked against its pinned SHA-256, then kept in this browser.
- The text of the notes never leaves the device. The vectors are kept in
  this browser, and computed again only for the notes that changed. The
  first time takes about half a second per note on a computer.
- On a phone, the window warns first: the model needs about 350 MB of memory
  while it works, and computing takes time and battery.

Once the meaning is on, a folder can also be searched **by meaning**: under
the results found by their words, the **By meaning** list gives the closest
notes, even when they share no word with your search. Beside the open note,
**Close in meaning** lists the notes nearest to it that it does not link to
yet — only those closer to it than nine pairs of notes of the folder out of
ten, so that very short notes are not matched by chance; **Link** adds `[[that note]]` at the end of its file (save your changes
first). **Turn off** goes back to the links; the model stays in the browser
for the next time.

**Analysis history** in the focus report compares observed group counts,
nearest-focus counts and mean similarity on the days you score the same
axes. PWO retains the last 30 observed UTC dates for each of the eight
most recently scored sets of focus areas on this device. Recalculating on
the same date updates that day's observation.

### The atlas of the documents

**🗺 Atlas of the documents**, in the folder panel, shows every document of
the folder by its meaning — not only its notes — down to its paragraphs.
Files dropped together become a folder (see above): the atlas shows them
too. To take only some of them, select them in the explorer and choose
**Atlas of these documents**.

- **What is read**: Markdown and text, ODT, DOCX, RTF, HTML, EPUB, the text
  of a PDF (a scanned PDF, without text, is named as such), the slides of
  ODP and PPTX, and the cells of text of ODS, XLSX and CSV — each read as PWO
  opens it. The documents are not changed.
- **Three levels**: **Documents**, **Sections** (from a heading to the next,
  or a slide, a sheet, a page) and **Paragraphs**. Every point is coloured
  by its document. **Document** zooms into one document, and back to all of
  them.
- **Over the whole window**: the atlas takes the whole window; **Close**
  leaves it.
- **2D or 3D**: the explorer switches between **2D** and **3D** (with WebGL
  2), keeping the selection and the framing of each.
- **A passage opens at its place**: a double click, Enter, or **Open at this
  passage** in its card opens its document there, highlighted until you act:
  the paragraph in a text, the page in a PDF (its words found), the slide in
  a presentation, the row in a sheet.
- **Bridges**: with the meaning on, the card of a passage in the explorer
  lists the closest passages of the other documents, and the map draws these
  bridges.

**📍 Show in the atlas**, in the file tools of an open document, opens the
atlas on the paragraph at the cursor — or the page, slide or row shown —
centred and selected in the explorer; with a text selected, it lists the
paragraphs closest to it.

**Close passages in other documents**, in the folder panel beside an open
document, lists, once you ask, the passages of the other documents closest
to the one at the cursor, and follows the cursor; each opens at its place.
It needs the meaning turned on.

**🗺 Atlas of this document**, in the file tools of an open document, shows
its sections and paragraphs grouped by theme. **Repeats and outliers** lists
the passages that repeat each other and those far from the rest of the
document.

Without the model, the atlas shows the structure of the documents only. With
it (see above), the analysis runs on this device, with its progress, and is
kept in this browser for the folder, by the content of each document: an
unchanged document is not analysed again. Semantic Atlas groups by meaning
from ten documents or passages on; fewer are placed by their structure.
**Forget the analyses of documents** clears them.

### Templates of the folder

The documents of a `Templates` folder at the root of the folder are offered
in **Templates and examples**, and **Save as template…** can keep new ones
there: see [Templates](./templates.md#templates-of-a-folder).

::: v-pre
In a Markdown or text template, `{{title}}` (the template's name),
`{{date}}` (`YYYY-MM-DD`), `{{date:DD/MM/YYYY}}` (any format) and `{{time}}`
are filled in when a document is made from it.
:::

## Master documents

A **master document** gathers **sub-documents** — the chapters of a thesis,
a report or a course handout — that stay separate files, written separately,
possibly by different people.

- 📄 (*Include a document*) adds a sub-document at the cursor: choose a
  document of the folder. It shows as a frame with the path of the file and
  an **Open** button.
- **Assemble…** (in the header, for a document with sub-documents) saves the
  master document with the content of its sub-documents as **one file**, in
  the format you choose. Sub-documents may include others; numbering of
  figures, tables and equations, cross-references, footnotes and the
  bibliography run on across them. A missing sub-document, or one that
  includes itself, is reported and left out.

Sub-documents can be in any text format (`.md`, `.odt`, `.docx`, `.tex`…),
mixed in one master document. They are kept as:

| Format | Sub-document |
|--------|--------------|
| OpenDocument (`.odt`, `.odm`) | linked section, as in LibreOffice master documents |
| Word (`.docx`) | Word sub-document (`subDoc`) |
| LaTeX | `\include{chapter}` (`.tex` chapters) |
| Markdown | <code v-pre>{{#include chapters/one.md}}</code> on its own line (mdBook syntax) |

LibreOffice master documents (`.odm`) and LaTeX projects split with
`\include` / `\input` open as master documents. A LaTeX project opened as a
ZIP archive is read with its chapters already in place.

## For developers: the file system module

The explorer is built on `src/fs/`, a module that depends on nothing else in
the application, to be shared later with other web apps (such as QRShare).
It defines one `StorageProvider` interface (`list`, `read`, `write`,
`mkdir`, `move`, `remove`, with `write` and `persistentAccess`
capabilities) and providers for a local folder (File System Access API), the
browser's private storage (OPFS, shared by the apps of the same origin), a
read-only folder picked in any browser and memory, plus a framework-free
`Explorer` component whose texts and icons are given by the host.

## Graph plugins

Open **Graph plugins** in the folder panel. Semantic Atlas is bundled and
enabled by default. You can turn it off and continue using the manager.
**Import a plugin** accepts a local JSON package up to 512 KiB. Imported
plugins start disabled. Review the declared author and permissions before
enabling one. **Open** asks before sharing data from the current folder.
Disable or remove installed plugins here. These choices stay on this device.

**Only run plugins from authors you trust.** An imported package contains
executable code. Its declared author is self-reported. A plugin could
misrepresent notes, consume resources or disclose the data you share.

[Download an example graph plugin](/examples/note-directory.json).
The version 1 package includes `api: 1`, a unique lowercase `id`, a `name`,
`author`, `version`, `permissions` and an `html` string containing a
self-contained view. The host renders it in a sandboxed frame with an opaque
origin. Package code can read a JSON snapshot from the element `pwo-graph`.
The required `graph` permission supplies up to 2,000 nodes with `id` and
`label`, and explicit edges with `from` and `to`. Requesting `note-text`
also supplies the Markdown in `node.text`. A view can send
`{type: 'pwo.graph.select', id}` to its parent to offer an **Open** button
for an included note. The user decides whether to open it. This format is
for PWO graph extensions. Updating a package requires removing the old copy
and reviewing the replacement.

### Explore with the bundled atlas

- **Timeline** plots each group’s count by latest modification year, quarter
  or month. Filter by title or dates. Select a group, period or intersection
  in the table to open its notes. The counts describe the notes as they are today.
- In **Explorer**, start a guided visit to read excerpts, retrace steps or
  play through nearby notes. Choose the time per stop and **Vary the route**
  to explore other neighbours. Select a note and choose **Open submap** to
  focus on its group, folder or tag. A visit path can also become a submap.
  The shared submap tool accepts 20 to 2,000 notes. **Return to full map**
  restores the overview. **Layout** switches between projections and an
  interactive force layout in Explorer and Space.
- **Discover** offers an older reading selection, a random note, potential
  duplicates, and a semantic path between two notes. **Statistics** shows
  counts for the graph’s folder sample and the latest 30 indexing updates
  recorded on this device. Each run shows the resulting index size and duration.
- In **Ask the folder**, find local sources, select excerpts and review the
  request. **Send to** sends the displayed text to the configured assistant.
  **Internet sources** lets you submit a separate public query to Wikipedia
  or to Brave Search with your own key. Select the results to include them.
  Opening the graph or finding folder sources keeps that activity on the device.
- From a cited answer, select a note and preview a revision request. The
  second request includes the full saved Markdown of that note. Inspect the
  differences and choose **Apply this change** or download the proposal.
  Saving requires a writable folder and support for an exclusive writer.
  PWO checks the saved text and unsaved editor changes before replacing it.
  Suggested links on the Explorer note card offer the same review for a
  property you choose.
- In **Structure**, move **Group resolution** to adjust the granularity of
  the analysis. In **Explorer**, change point colour and size independently,
  including centrality, PageRank and recent activity. Display choices are local
  to the folder. In **Space**, the orientation control supports keyboard and
  pointer navigation. The scene settings include projection, lighting, exposure,
  ground grid, stars and shadows.
- **Indexing model** offers a larger Qwen3 model on desktop. PWO verifies
  the selected model's files and keeps its folder index separate. Parallel
  indexing is available in browsers that expose shared memory to this page.

### Choosing dates

Click a date field or press Alt+Down to open its month calendar. Use the arrow keys to move by day or week, Page Up or Page Down by month, and Shift with either page key by year. Enter chooses the day and Escape returns to the field. Choosing another day keeps the time in a date-and-time property. The calendar follows the application language.

Focus or click a text or list property to browse its available values. Values already in the list are omitted. Tab moves on without choosing until you use an arrow key. To search by name, type `[[` and part of a note name to search the whole vault. Other text matches previous values of the same property, most used first. Use the arrows and Enter or Tab to choose, or Escape to keep typing.

In an embedded tasks tab, each note has its own list, with open tasks first. Type words or `#tags` to filter by task text, path and note tags. Select the text to open its source line, or use the checkbox to update the note. The tab reports a refused or conflicting save.

### Open a folder as an Ardoisix notebook

Drop one directory on the PWO home screen and choose **Ardoisix · unencrypted local copy**, or open Ardoisix and select **Mes coffres → Ouvrir un dossier de notes**. Select the directory containing both the Markdown note and its pictures. A Markdown file selected alone gives the browser access to that file only.

The notebook keeps the original filenames and opaque files in its local backup. For local raster images, both the word processor and the notebook resolve the path relative to the note, including canonically equivalent Unicode names and literal Windows image separators. Ambiguous file trees are refused at notebook import. The source folder is never changed by importing it.

Click a Markdown link to a local picture, audio clip or video to open it in a read-only notebook tab. To download the original file instead, choose **Paramètres → Fichiers et liens → Ouvrir les fichiers du coffre** and select the download option. In the visual editor, Escape closes the link toolbar. A link that leaves the imported tree keeps the note open. This media setting is available for imported unencrypted folders.

For public repositories, use **Ouvrir un dépôt GitHub ou GitLab** and choose a branch or commit. To pull subsequent source changes, select the local vault, choose the source again and compare before applying. Existing local changes require a separate named copy. This workflow does not push changes upstream. See the [Ardoisix source folder contract](https://github.com/progressive-web-office/ardoisix-web#local-source-folders-and-public-repositories) for file types and size limits.

From **Mes coffres → Copier des fichiers entre coffres**, choose two clear browser vaults and select the files to copy. Include referenced images and other attachments, or select all files. The confirmation copies saved versions to their original relative paths. A path collision or concurrent vault modification rejects the entire selection. The originals stay available.

The preview of a linked drawing hides its automatic caption and keeps the
Markdown link. For an InkML sketch, tap **Actions du dessin** or focus the
menu and press Enter. In Visual mode, **Retirer de la note** removes one
occurrence. Undo restores it. **Retirer de la note et supprimer le fichier**
asks for confirmation before deleting the file and removing that occurrence.
Other links to the deleted file stay in the notes.

For an SVG drawing, click or tap the preview to open its actions. **Retirer
le lien** removes one occurrence. **Supprimer le fichier** asks for confirmation
before deleting the file and leaves its links visible.
