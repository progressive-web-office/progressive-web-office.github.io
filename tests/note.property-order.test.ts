import { describe, expect, it } from 'vitest';
import { moveProperty, readProperties, writeProperties } from '../src/document/note-properties';
import { orderFrontMatter, parseFrontMatter, writeFrontMatter } from '../src/document/frontmatter';
import { readMarkdown } from '../src/document/markdown-reader';
import { writeMarkdown } from '../src/document/markdown-writer';

// NOTE-011: the properties of a note in the order the user gives them.

const keys = (props: { key: string }[]): string[] => props.map((p) => p.key);

describe('NOTE-011 property order', () => {
  it('orders the keys of a YAML text, each with all its lines and the comments before it', () => {
    const yaml = 'a: 1\n# about b\nb:\n  - x\n  - y\nc: 3';
    expect(orderFrontMatter(yaml, ['c', 'b', 'a'])).toBe('c: 3\n# about b\nb:\n  - x\n  - y\na: 1');
    // Keys the order does not name keep their place after those it names.
    expect(orderFrontMatter(yaml, ['c'])).toBe('c: 3\na: 1\n# about b\nb:\n  - x\n  - y');
  });

  it('reads the order of a front matter only when it differs from the order PWO writes', () => {
    expect(parseFrontMatter('---\ntitle: T\ntags: [a]\n---\nText\n').order).toBeUndefined();
    expect(parseFrontMatter('---\ntags: [a]\ntitle: T\ndue: 2026-01-01\n---\nText\n').order).toEqual(['tags', 'title', 'due']);
  });

  it('writes the front matter in the order given, the document properties among the others', () => {
    expect(writeFrontMatter({ title: 'T', date: '2026-01-02' }, 'tags: [a]\ndue: 2026-01-01', ['due', 'title', 'tags', 'date'])).toBe(
      '---\ndue: 2026-01-01\ntitle: T\ntags: [a]\ndate: 2026-01-02\n---\n\n',
    );
  });

  it('keeps the order of a note read and written again', () => {
    const note = '---\ntags: [a]\ntitle: T\ndue: 2026-01-01\n---\n\nText\n';
    expect(writeMarkdown(readMarkdown(note))).toBe(note);
  });

  it('lists the properties in their order, and moves one before or after another', () => {
    const props = readProperties({ title: 'T' }, 'tags: [a]\ndue: 2026-01-01', ['tags', 'title', 'due']);
    expect(keys(props)).toEqual(['tags', 'title', 'due']);
    expect(keys(moveProperty(props, 2, 0))).toEqual(['due', 'tags', 'title']);
    expect(keys(moveProperty(props, 0, 2))).toEqual(['title', 'due', 'tags']);
    expect(keys(moveProperty(props, 0, 0))).toEqual(['tags', 'title', 'due']);
    // The lines of each property go with it; the order is written with them.
    const moved = writeProperties(moveProperty(props, 2, 0));
    expect(moved.order).toEqual(['due', 'tags', 'title']);
    expect(moved.extra).toBe('due: 2026-01-01\ntags: [a]');
    expect(writeFrontMatter(moved.meta, moved.extra, moved.order)).toBe('---\ndue: 2026-01-01\ntags: [a]\ntitle: T\n---\n\n');
  });
});
