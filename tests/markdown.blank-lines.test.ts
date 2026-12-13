import { describe, expect, it } from 'vitest';
import { readMarkdown } from '../src/document/markdown-reader';
import { writeMarkdown } from '../src/document/markdown-writer';
import type { Block, Paragraph } from '../src/document/model';

// MD-031: blank lines beyond the separator, and after the last block, are empty paragraphs.

const texts = (blocks: Block[]): string[] => blocks.map((b) => (b.type === 'paragraph' ? b.runs.map((r) => ('text' in r ? r.text : '')).join('') : `<${b.type}>`));
const empty = (): Paragraph => ({ type: 'paragraph', style: 'normal', runs: [] });

describe('MD-031 blank lines kept', () => {
  it('reads each blank line beyond the separator of two blocks as an empty paragraph', () => {
    expect(texts(readMarkdown('a\n\nb\n').blocks)).toEqual(['a', 'b']);
    expect(texts(readMarkdown('a\n\n\nb\n').blocks)).toEqual(['a', '', 'b']);
    expect(texts(readMarkdown('# A\n\n\n\n- b\n').blocks)).toEqual(['A', '', '', 'b']);
  });

  it('reads each blank line after the last block as an empty paragraph, not the closing line break', () => {
    expect(texts(readMarkdown('a\n').blocks)).toEqual(['a']);
    expect(texts(readMarkdown('a').blocks)).toEqual(['a']);
    expect(texts(readMarkdown('a\n\n').blocks)).toEqual(['a', '']);
    expect(texts(readMarkdown('a\n\n\n\n').blocks)).toEqual(['a', '', '', '']);
  });

  it('keeps the blank lines after a front matter note (the reported case)', () => {
    const note = '---\ntitle: Note\n---\n\nHello\n\n\n\n';
    expect(texts(readMarkdown(note).blocks)).toEqual(['Hello', '', '', '']);
    expect(writeMarkdown(readMarkdown(note))).toBe(note);
  });

  it('writes each empty paragraph as one blank line, between blocks and at the end', () => {
    const doc = readMarkdown('a\n');
    const a = doc.blocks[0] as Paragraph;
    doc.blocks = [a, empty(), empty(), { ...a, runs: [{ text: 'b' }] }, empty()];
    const out = writeMarkdown(doc);
    expect(out).toBe('a\n\n\n\nb\n\n');
    expect(texts(readMarkdown(out).blocks)).toEqual(['a', '', '', 'b', '']);
  });

  it('round-trips blank lines around headings, lists, quotes, code and rules', () => {
    for (const src of ['# T\n\n\nText\n', '- a\n- b\n\n\n\nc\n', '> q\n\n\nx\n', '```\ncode\n```\n\n\nx\n\n', 'a\n\n\n---\n\n\nb\n']) {
      expect(writeMarkdown(readMarkdown(src))).toBe(src);
    }
  });

  it('leaves blank lines inside lists and code blocks, and the end of an unclosed fence, as they are', () => {
    expect(texts(readMarkdown('- a\n\n\n- b\n').blocks)).toEqual(['a', 'b']);
    const code = readMarkdown('```\na\n\n\nb\n```\n').blocks;
    expect(code.filter((b) => b.type === 'paragraph' && !b.runs.length)).toHaveLength(0);
    expect(readMarkdown('```\na\n\n\n').blocks.filter((b) => b.type === 'paragraph' && b.style === 'normal' && !b.runs.length)).toHaveLength(0);
  });

  it('counts the blank lines as written, around solution fences and before footnotes', () => {
    expect(texts(readMarkdown('a\n\n\n::: solution\nb\n:::\n').blocks)).toEqual(['a', '', 'b']);
    expect(texts(readMarkdown('a\n::: solution\nb\n:::\n').blocks)).toEqual(['a', 'b']);
    const notes = 'a[^1]\n\n\n\n[^1]: n\n\n';
    const doc = readMarkdown(notes);
    expect(texts(doc.blocks).slice(1)).toEqual(['']);
    expect(writeMarkdown(doc)).toBe('a[^1]\n\n[^1]: n\n\n');
  });

  it('writes a document of empty paragraphs only as one line break', () => {
    const doc = readMarkdown('');
    doc.blocks = [empty(), empty()];
    expect(writeMarkdown(doc)).toBe('\n');
  });
});
