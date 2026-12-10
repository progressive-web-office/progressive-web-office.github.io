# Markdown interchange corpus, version 1.3.0

This directory contains original, synthetic UTF-8 notes for comparing Markdown
import and export across applications. Its first profile records observable
behavior of Progressive Web Office (PWO) at the `referenceRevision` in
[manifest.json](manifest.json). PWO's existing requirements are DOC-043,
NOTE-001, FOLDER-005 and MD-018. Ardoisix can use the same inputs to evaluate
MUST-004. Its storage model, diagnostic policy and output format are open.
The manifest's `referenceRevision` identifies the PWO reader and writer used
to establish these observations. The corpus itself is distributed at the
commit containing this directory; record both revisions when reporting results.

Version 1.3.0 adds `event-utc`, an event note as PWO writes it since
CAL-008: `start`, `end`, `exceptions` and `moved` in UTC (`Z`), with the
event's IANA `time zone`. It also has a time with an offset and a time
without zone, which PWO reads as local time. PWO's generic property reader
types only the time without zone as a date; the calendar reads all three
forms. The new open decision `time-zones` covers how other consumers
type and show such times. Ardoisix's inspection, recorded in
`tests/fixtures/ardoisix-inspect.json`, types all three as text: it has no
date type yet.

Version 1.2.0 added `attachment-paths`, a note two directories below the
manifest. It refers to two different SVG files named `marker.svg` and to a
missing third marker at an explicit path. Ordinary links and images are
recorded separately. The PWO reader and writer used by the earlier profile
are unchanged at this version's reference revision.

Version 1.1.0 added `flat-lists`, derived from `collections` by removing its
nested `instrument` mapping. It checks ordered strings in both block and flow
sequences, including a quoted item containing a comma. That version retained the original eight cases and manifest schema.

## Running a comparison

1. Read the JSON manifest and select a case by its stable `id`.
2. Resolve `input` and every `assets[].path` from the directory containing the
   manifest. Read the input as UTF-8. Resolve paths written *inside Markdown*
   from the input file's directory, using only the supplied assets. For example,
   `notes/attachments.md` refers to `../assets/marker.svg`, whose manifest
   path is `assets/marker.svg`. The PWO profile retains the relative references
   on export. The missing image in that case is intentional.
3. Import the note and record observable values and any diagnostics. Export
   as Markdown, import that output again with the same assets, and compare
   the observations at both stages. Report differences with the case ID,
   corpus version, implementation revision and stage.
4. For another application, record its own outcome alongside PWO's. A policy
   named in `openDecisions` still needs an independent product decision.

Run the PWO adapter from the repository root with
`npm test -- tests/markdown-interop.test.ts`. Other consumers only need the
JSON manifest, the Markdown inputs and the listed asset bytes. Pin a commit
when consuming the corpus remotely.

## Reading the expectations

| Field | Meaning in the PWO profile |
| --- | --- |
| `expected.properties` | Map of property names to typed values. The test compares lists in order. A `raw` value records uninterpreted source text and does not imply support for the corresponding YAML type. |
| `expected.paragraphs` | Visible text runs, concatenated for each paragraph. An image-only paragraph contributes an empty string. |
| `expected.wikiLinks` | Ordered targets (including any heading) and displayed labels. The examples exercise syntax and preservation, not vault-wide target lookup. |
| `expected.links` | Ordered ordinary text hyperlinks, with the destination string and displayed label. The profile checks the link text and target spelling. It does not open the target. |
| `expected.images` | Ordered paths, alternative text and availability. In 1.2.0, each resolved image names its declared file in `asset`, relative to the manifest. Compare the resource bytes with that exact file. Unresolved images omit `asset`. |
| `expectedReadError` | `null` means the PWO reader returns a document. It has no structured YAML diagnostic channel. The invalid flow list exercises this distinction. |
| `losses` | Observed export losses. The adapter checks each `sourceOnly` marker as a literal, case-sensitive substring present in the input and absent from the export. The accompanying description explains its significance. An empty list means no recorded loss among the tested observations. |
| `openDecisions` | Identifiers in the manifest's decision table. These identify choices such as date typing, unknown property retention, loss reporting or source formatting. |

The 1.x PWO profile defines only successful reads. Every case must supply
`expectedReadError: null` and an `expected` object. A consumer of this version
should reject a manifest using a non-null error or missing expectations.
An example requiring a thrown error needs a future format revision defining
its stable error identifier; exception messages are outside this contract.

Omitted `assets`, `wikiLinks`, `links` and `images` lists mean empty lists. The comparison checks the
declared semantics, and checks raw text where explicitly stated. It does not
compare entire files byte for byte, require property order or quote style,
or treat successful import as proof that YAML is valid.

## Exporting the attachment example

In `notes/field-notes/locations.md`, the local square is written as
`field%20kit/marker.svg`. The directory on disk is named `field kit`. The
shared circle is two directories up under `assets/`. The third reference
contains an explicit directory, `../unfiled/marker.svg`, where the file is
absent. Its alternative text and path survive the export. This case does
not specify how to choose between ambiguous bare filenames.

With the folder open, PWO writes the reference-style image inline, removes
its optional title and retains the three relative image destinations.
Reopening that exported Markdown by itself leaves all three images
unresolved. Supplying the same directory layout restores the square and
circle. The ordinary links remain clickable text with their original
destinations, including the link to the missing file.

In the PWO browser build used for this corpus reference revision, exporting the note as an MDZ package
includes both available SVGs, each with its own image entry. The Markdown
inside the package points the two images at those entries. The ordinary
links and the missing image still point to their original relative paths.
The corpus oracle describes plain Markdown; MDZ is a separate PWO export.

## Provenance and license

All examples and both SVG markers were written for this corpus. They contain
no user documents, personal data or third-party assets. The input files,
manifest and markers carry the repository notice **2026 Progressive Web Office
contributors**, **AGPL-3.0-or-later**, through `REUSE.toml`. Preserve the
notice and license when redistributing the fixtures. [License](../../../LICENSES/AGPL-3.0-or-later.txt)
