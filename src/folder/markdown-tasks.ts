import MarkdownIt, { type Token } from 'markdown-it';
import { parseFrontMatter } from '../document/frontmatter';

export interface MarkdownTask {
  line: number;
  text: string;
  state: string;
  /** UTF-16 offset of the marker, for slicing the same source string. */
  offset: number;
}

const parser = new MarkdownIt('commonmark', { html: true });
const item = /^((?:[ \t]*>[ \t]?)*[ \t]*(?:[-*+]|\d+[.)])[ \t]+\[)([^\]\r\n])\][ \t]+(.*?)[ \t]*$/;

/** EMBED-029: Markdown block parsing identifies real list items. Slice the original source for writes. */
export function markdownTasks(source: string): MarkdownTask[] {
  if (!/\[[^\]\r\n]\]/.test(source)) return [];
  const body = /^\uFEFF?---/.test(source) ? parseFrontMatter(source).body : source;
  const start = source.length - body.length;
  const firstLine = 1 + (source.slice(0, start).match(/\r\n|\r|\n/g)?.length ?? 0);
  const tokens: Token[] = [];
  parser.block.parse(body.replace(/\r\n?/g, '\n'), parser, {}, tokens);
  const rows = new Set(tokens.flatMap(token => token.type === 'list_item_open' && token.map ? [token.map[0]] : []));
  const tasks: MarkdownTask[] = [];
  let row = 0;
  for (const line of body.matchAll(/([^\r\n]*)(?:\r\n|\r|\n|$)/g)) {
    if (rows.has(row)) {
      const match = item.exec(line[1]!);
      if (match) tasks.push({ line: firstLine + row, text: match[3]!, state: match[2]!, offset: start + line.index! + match[1]!.length });
    }
    row++;
  }
  return tasks;
}
