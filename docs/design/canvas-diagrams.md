---
search: false
description: Design note (validated) — one engine for canvases and diagrams, JSON Canvas kept as the file of a canvas, its cards edited as notes.
---

# Canvases and diagrams: one engine (design note)

- Status: **validated** by the user on 2026-12-10, with the decisions of
  §7. Each step of §6 still comes with its requirements.
- Why: the user, about the canvas, said « c'est vraiment à repenser avec
  l'éditeur de schémas ». Today PWO has two editors of boxes joined by
  lines. They have different handles, connectors, edge editing, keys and
  undo.
- Written with the Ardoisix side, which mounts PWO's canvas and wants its
  cards to behave like its notes.

## 1. What each editor does today

| | Diagram editor (`src/draw`, DRAW) | Canvas (`src/canvas`, CANVAS) |
|---|---|---|
| File | SVG, its drawing as JSON in `<metadata>`; foreign SVG imported; PNG, PDF, SPICE and BOM exported | JSON Canvas 1.0 (`.canvas`), unknown fields and node types kept |
| Things | rect, ellipse, line, free, text (rich runs), symbol (pins, ref, value), path, image, raw SVG; **no group** | text, file, link and group cards |
| Text in a box | a separate text shape, typed in a contenteditable | Markdown shown, edited in a plain `<textarea>` |
| Connectors | attached to a symbol's pins or to the four side midpoints of a rect or ellipse; straight or orthogonal with one bend (bends can be added); arrowheads at start and end; a label; they follow the shapes; wires with junction dots | edges between card sides; one Bézier curve; arrow at the end by default; label edited by double-click; colour from the toolbar; **no direction, no re-attaching** |
| Editing | select, band select, Shift; arrows (by grid step); Ctrl+D, R, M; align; front/back; grid and snap; undo (200) | select, move, resize (a group moves what it holds); arrows (10, Shift 50); undo (100); **no grid, align or z-order** |
| Where | a modal window, opened from a document, a slide, an SVG file or a new drawing | a view of its own, also mounted by Ardoisix |

Each editor has something the other lacks:
- The diagram editor has the better connectors (attach points, orthogonal
  routing, arrowheads at both ends, bends), plus grid, align and z-order.
- The canvas has groups, cards that hold notes, files and links, an open
  file format, and a place in the folder.

## 2. Proposal

**One board engine, two documents.**
1. **Extract a board engine** (`src/board/`) shared by the two editors:
   - the plane: zoom, pan, grid and snap;
   - selection: click, band, Shift;
   - keys, undo and redo;
   - align and z-order;
   - **connectors**: attach points, routing (curve, straight, orthogonal with bends), arrowheads at either end, label, colour, dash, width;
   - the **floating bar** of the selection.

   Moving and connecting run on the pointer events, with pointer capture,
   as #58 now does for the canvas.
2. **The diagram editor** keeps its SVG file and its shapes, and gains the
   canvas's groups (DRAW-001 asks for groups).
3. **The canvas** keeps JSON Canvas as its file. Its cards and edges are
   drawn and edited by the engine, so the canvas gets the diagram editor's
   connectors, grid, align and z-order.
4. **Cards are edited as notes** (§4), and **edges as connectors** (§5).

Two alternatives were considered and rejected:
- **Making the canvas a kind of drawing.** One file would have to hold
  both, and either the SVG or the JSON Canvas would lose. Other
  applications must keep reading `.canvas` files.
- **Copying features from one editor to the other.** The two would drift
  apart again. That is the situation today.

## 3. JSON Canvas and the engine

| JSON Canvas | Engine |
|---|---|
| `text` node | a card holding Markdown, edited as a note |
| `file` node (`file`, `subpath`) | a card showing a note, a picture or a file of the folder |
| `link` node (`url`) | a card showing an address |
| `group` node (`label`, `background`, `backgroundStyle`) | a group: a frame with a title that moves what lies inside it |
| `x`, `y`, `width`, `height` | position and size |
| `color` (`"1"`…`"6"` or `#rrggbb`) | the stroke and tint of a card, the stroke of an edge |
| order of `nodes` | z-order (JSON Canvas draws them in array order) |
| edge `fromNode`/`toNode` + `fromSide`/`toSide` | the ends of a connector, attached to the card's side midpoints: the same four points the diagram editor uses on a rect |
| edge `fromEnd`/`toEnd` (`none`, `arrow`) | arrowhead at start and end: none, →, ←, ↔ |
| edge `label` | the connector's label |

**What JSON Canvas cannot hold** today:
- the routing of an edge (straight or orthogonal) and its bends;
- the dash and width of a line;
- the position of a label;
- a side other than the four midpoints;
- rich text outside Markdown;
- shapes that are not cards (an ellipse, a symbol, free drawing).

**Proposal**: keep these in one namespaced field per node or edge,
`"pwo": { "route": "ortho", "points": [[x, y], …], "dash": "dash" }`.
- PWO already keeps the fields it does not know, so the file stays valid
  JSON Canvas.
- Other applications ignore that field and draw their own curve.
- Without it, an edge is drawn as today, as a curve.
- A canvas holds **cards, groups and connectors only**. Diagram shapes
  stay in drawings, and a drawing can be shown on a canvas as a `file`
  card (an `.svg`).

## 4. Cards edited as notes

- **Text card.** A double-click opens a **light note editor** in the card.
  - It is the same Markdown and the same ProseMirror schema as the note
    editor, with:
    - the format bar (floating, over the card);
    - the shortcuts and input rules;
    - **`[[` completion** of note names, headings and blocks (the
      FOLDER-021/028 completion plugin, `src/document/pm/complete.ts`).
  - It writes the card's `text` when it closes (Escape, a click outside,
    Ctrl+Enter).
  - Today there is a single ProseMirror view (`DocumentEditor`, with its
    whole page). The light editor would be built from its schema,
    plugins and Markdown reader and writer, with no page, rulers, comments
    or panels.
  - `ViewContext.completions` answers only for `.md` files today. It
    would answer for `.canvas` files too.
- **Hosts.** Every note editor, full or light, sends the same life-cycle
  events, as the modules note proposes (`modules.md`, §8.3, item 4):
  - `editorMounted(editor, { fileName, place: 'note' | 'canvas-card', cardId? })`;
  - `editorUnmounted(editor)`, when it closes.
  - `fileName` is the file edited: the `.canvas` file for a card. `[[`
    links resolve from it, and pasted or dropped pictures go next to it.
  - `cardId` tells apart several card editors open at once, so a host can
    key its own state to each.
  - The host removes what it added to the editor when it gets
    `editorUnmounted`.
  - Ardoisix attaches its own `[[` picker and hybrid Markdown there, with
    no hook specific to the canvas.
- **File card of a note.**
  - It shows the note, read-only, as today. A double-click opens it.
  - **Edit here** opens the light editor on the note's file itself.
    Saving writes the note the way every note is written, through the
    host's note write and its revision check, never as a raw file write.
    A stale revision is refused and the card shows the note again. A tab
    where the note is open reloads it.
- **Link card.** Its address is edited in the floating bar.

## 5. Edges edited as connectors

Asked by the user through Ardoisix.

**A click on an edge** selects it and shows the floating bar with:
- its **label**;
- its **direction**: none, →, ←, ↔ (`fromEnd`/`toEnd`);
- its **colour**;
- its **route**: curve, straight, orthogonal (in `pwo`);
- **Delete**.

**Other gestures:**
- A double-click edits the label in place, as today.
- Dragging an end re-attaches it to another side or another card.

The diagram editor's connectors get the same bar.

## 6. Steps

Each step is one PR with its requirements, validated first.

1. Edges, on the current canvas: the floating bar (label, direction,
   colour, delete) and re-attaching an end (CANVAS-006). This is useful at
   once and small.
2. The board engine, extracted from the diagram editor: plane, selection,
   undo and connectors. The diagram editor runs on it with no visible
   change (DRAW regression tests).
3. The canvas on the engine: connectors with routes, grid, align and
   z-order (CANVAS-007), with `pwo` fields.
4. The light note editor and `editorMounted` for cards (CANVAS-005).
5. Groups in the diagram editor (DRAW-001).

## 7. Decisions (2026-12-10)

1. **One engine, two files.** Drawings stay SVG, so they remain readable
   everywhere and keep their symbols, wires and exports. Canvases stay
   JSON Canvas, readable by other notes applications, and hold cards,
   groups and connectors. A drawing goes on a canvas as a `file` card (an
   `.svg`), edited by a double-click.
2. **The `pwo` field** holds routes, bends and dashes in `.canvas` files.
   Where another application drops it, an edge falls back to a curve.
3. **A file card of a note** is shown read-only. **Edit here** opens the
   light note editor on the note itself, as described in §4.
4. **The edge bar comes first**, in the order of §6.
