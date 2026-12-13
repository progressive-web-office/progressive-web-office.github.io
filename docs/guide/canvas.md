---
description: Canvases in the open JSON Canvas format (.canvas) — cards of text, files of the folder, web addresses and groups on an infinite plane, connected by arrows; opened, edited and saved in the same format.
---

# Canvases

A **canvas** is a large plane on which you place **cards** and connect them
with **arrows**: a mind map, a storyboard, a plan of a project, the outline of
a talk. Canvases are kept in the open **JSON Canvas 1.0** format (`.canvas`
files), which other note-taking applications read and write too.

## Opening and making a canvas

- Open a `.canvas` file like any other file, or click it in the folder panel
  (🧩).
- In an open folder, **New canvas (.canvas)** in the folder panel's toolbar
  makes an empty one.

## What a canvas holds

| Card | Shown as |
|------|----------|
| Text | its Markdown: headings, emphasis, lists, links, equations… |
| File | a note of the folder shown as its text, a picture as the picture, another file as its name (with the folder open) |
| Link | its web address |
| Group | a frame with its label (and its background picture, if any) |

Arrows go from a side of a card to a side of another, with an arrow head at
one end, both or none, an optional label and a colour. Colours are the six
preset ones (red, orange, yellow, green, cyan, purple) or any colour you
choose.

## Moving around

- **Move** by dragging the empty plane (or with the middle button, two
  fingers, the scroll bars).
- **Zoom** with the wheel (where the pointer is), a pinch, the **−** and **+**
  buttons, or the **+** and **−** keys; **Fit** (or **0**) shows the whole
  canvas.
- **Double-click** a file card to open its file, a link card to open its
  address (after a confirmation).

## Editing

- **Text**, **File…**, **Link…** and **Group** add cards; a double click on
  the empty plane adds a text card there. **Group** frames the cards
  selected.
- **Drag** a card to move it — moving a group moves the cards inside it —
  and its bottom-right corner to resize it. The arrow keys move the
  selection (with Shift, by larger steps).
- **Double-click** a text card to edit its Markdown (Ctrl+Enter or a click
  outside to finish, Escape to cancel), a group's label or an arrow to edit
  its label.
- **Connect** two cards by dragging from one of the dots on the sides of a
  card to another card.
- **Click an arrow** (its line or its label) to select it: a bar under it
  changes its **label**, its **direction** (no arrow, → at the end, ← at
  the start, ↔ at both ends) and its **colour**, or deletes it; it stays
  within the visible canvas (above the arrow when there is no room below,
  on two lines when the canvas is narrow), and <kbd>Esc</kbd> closes it. Drag one of
  the two round ends of the arrow selected onto another card, or another
  side, to attach it there (CANVAS-006).
- Choose a **colour** for the selected cards and arrows, **Delete** (or the
  Delete key) removes them — with the arrows of the cards removed.
- Shift+click adds to the selection; Ctrl+A selects every card.
- Every change can be undone (**Ctrl+Z**) and redone (**Ctrl+Y**).

## Saving

The canvas is saved in the JSON Canvas 1.0 format. Fields and kinds of cards
the application does not know — written by other applications or later
versions of the format — are kept as they are, in their place. A file that is
not a valid canvas is shown read-only and saved unchanged.

A host application can supply its own file picker and accept drops from its
note tree. In that mode a file card displays its path and available actions.
Open a daily note or edit a linked drawing directly from its card. The host
checks access to the file when you choose the action.

When a file card offers **Show preview**, activate it to see a text excerpt
or thumbnail. Use **Hide preview** to clear it. Changing the board layout
clears open previews, which you can request again.
