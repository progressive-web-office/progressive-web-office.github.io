import { describe, expect, it } from 'vitest';
import { readMarkdown } from '../src/document/markdown-reader';
import { writeMarkdown } from '../src/document/markdown-writer';
import type { Paragraph } from '../src/document/model';

// MD-029: a note written back as it was written — its line breaks, no `<br>` for an empty paragraph.

const NOTE = `# Plan

The first line
of a paragraph broken by hand,
then a third.

- an item
  on two lines
- one line

> a quote
> on two lines

A hard break\\
kept as one.
`;

describe('MD-029 line breaks kept', () => {
  it('writes an unchanged paragraph, item or quote with the line breaks it was read with', () => {
    expect(writeMarkdown(readMarkdown(NOTE))).toBe(NOTE);
  });

  it('writes a changed paragraph again from its text, the others as they were', () => {
    const doc = readMarkdown(NOTE);
    const p = doc.blocks[1] as Paragraph;
    p.runs = [{ text: 'A new first paragraph.' }];
    const out = writeMarkdown(doc);
    expect(out).toContain('# Plan\n\nA new first paragraph.\n\n- an item\n  on two lines\n');
    expect(out).toContain('> a quote\n> on two lines\n');
    // Read back, the same text either way (a soft break reads as a space).
    expect(readMarkdown(out).blocks.map((b) => JSON.stringify(b))).toEqual(doc.blocks.map((b) => JSON.stringify(b)));
  });

  it('writes an empty paragraph as a blank line, and reads a paragraph of `<br>` alone as nothing', () => {
    const doc = readMarkdown('a\n');
    doc.blocks.push({ ...(doc.blocks[0] as Paragraph), runs: [] }, { ...(doc.blocks[0] as Paragraph), runs: [{ text: 'b' }] });
    // MD-031: one blank line more than the separator.
    expect(writeMarkdown(doc)).toBe('a\n\n\nb\n');
    expect(writeMarkdown(readMarkdown('a\n\n<br>\n\nb\n'))).toBe('a\n\nb\n');
    expect(readMarkdown('a\n\n<br>\n\nb\n').blocks).toHaveLength(2);
    // A line break inside a paragraph stays one.
    expect(writeMarkdown(readMarkdown('a<br>b\n'))).toBe('a\\\nb\n');
  });

  it('writes again what depends on the document: pictures, links by reference', () => {
    const src = 'See [the site][s]\nfor more.\n\n[s]: https://example.org\n';
    expect(writeMarkdown(readMarkdown(src))).toBe('See [the site](https://example.org) for more.\n');
    expect(writeMarkdown(readMarkdown('A [link](https://example.org)\nkept.\n'))).toBe('A [link](https://example.org)\nkept.\n');
  });
});
