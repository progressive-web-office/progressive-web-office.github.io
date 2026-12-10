---
description: Crop and retouch a picture, hide a region for good, and read, change or remove its metadata (EXIF, GPS, XMP, IPTC).
---

# Pictures: cropping, hiding, metadata

A PNG, JPEG or WebP picture can be retouched and its metadata managed in
two places:

- **a picture file** opened in the application: the toolbar above it holds
  **✂️ Crop and retouch**, **🎨 Paint on the picture** and **ℹ️ Properties
  and metadata…**;
- **a picture of a text document**: right-click it (long press on a phone),
  then **Edit the picture…** or **Properties and metadata…**.

## Cropping and retouching

**✂️ Crop and retouch** opens the photo editor on its crop tool: drag over
the part to keep. The same window turns (⟲ ⟳), mirrors (⇋), blurs, hides,
highlights, draws arrows and texts, signs, and changes the brightness, the
contrast and the size (see [Retouching a picture](./documents#pictures)).
Nothing changes until **Apply**. The picture keeps its format: a JPEG stays
a JPEG, a WebP a WebP, a PNG a PNG. Save it with **Save** as any file.

## Hiding a region

To hide a name, a number or a face before sharing a picture, choose
**■ Hide**, pick its colour (black by default) and drag over the region. An
opaque rectangle covers it, and the saved picture holds the rectangle's
pixels in place of the region's: what was under it cannot be recovered from
the file.

**▒ Blur** only softens: a blurred text may still be read, by eye or by a
program. Use **■ Hide** for a text.

::: warning The thumbnail
A camera often stores a small copy of the photo (the *thumbnail*) in its
metadata. A thumbnail still shows what was cropped or hidden. Pictures
edited here never keep it; for a picture you only send as it is, remove its
thumbnail or all its metadata (below).
:::

## Metadata

**ℹ️ Properties and metadata…** lists what the picture says about itself,
by group:

| Group | What it holds |
|---|---|
| EXIF (camera) | the camera's make and model, the date taken, the exposure, the orientation, the author and the copyright |
| GPS position | where the photo was taken, as *latitude, longitude* in decimal degrees (e.g. `48.8567, 2.3508`), and the raw GPS fields |
| Thumbnail | the small copy described above |
| XMP | title, description, creators, rights, keywords, rating… written by photo software |
| IPTC | the press fields: headline, caption, by-line, city, keywords, copyright notice |
| PNG texts | the text chunks of a PNG: Title, Author, Description, Copyright, Comment, or any keyword |
| Comments | the comments of a JPEG |
| Other data | blocks the application cannot read field by field (other application segments, Photoshop resources, the time a PNG was last changed): they can only be removed |

The usual fields have a name in your language, their standard name below
it (`DateTimeOriginal`, `dc:title`, `By-line`).

- **Change** a value in its box; it is checked when you leave the box
  (a date is written `2026:07:14 10:30:00`, an exposure `1/125`, a list of
  keywords or creators separated by `;`). A value that does not fit the
  field is refused, with the reason.
- **Add** a field: choose it at the end of its group, type its value,
  **Add**. A PNG text takes any keyword (1 to 79 Latin characters).
- **🗑** removes one field; **Remove the group** a whole group (the GPS
  position, the thumbnail…); **🧹 Remove all metadata** all of them.
  **Keep the orientation**, ticked by default, keeps the field that tells
  viewers which way the picture is turned, so that it is not shown on its
  side.

**Apply** writes the picture again with its new metadata, **without
re-encoding it**: its pixels are copied byte for byte, nothing is lost in
quality. In a document, the change can be undone like any other
(<kbd>Ctrl</kbd>+<kbd>Z</kbd>); a picture file is marked as changed until you
save it.

The colour profile (ICC) of a picture is not metadata about it: it is kept
and not listed. Maker notes, the private data of a camera brand, can only be
removed.

## Metadata after an edit

The photo editor and the painting editor write a **new** picture, which has
no metadata. When the original held some, the application says so before
applying the edit and offers to **Keep the description**: the title, the
description, the author, the copyright and the date taken are copied into
the new picture (in EXIF, XMP, IPTC or PNG texts, as the original had them
and as its format allows). The GPS position, the camera and the thumbnail
are never kept. **Drop them all** applies the edit without any metadata;
**Cancel** leaves the picture as it was.
