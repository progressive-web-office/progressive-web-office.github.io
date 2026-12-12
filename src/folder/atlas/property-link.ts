import { appendPropertyLink, propertyLinkPath } from '@semanticatlas/web';
import { isPropertyKey, readProperties } from '../../document/note-properties';

/** Replace only the named YAML entry, preserving other fields, Markdown and line endings. */
export function withSuggestedLink(text: string, key: string, target: string, sameTarget: (path: string) => boolean) {
  if (!isPropertyKey(key, { spaces: true }) || key.length > 81 || /[\[\]|#\n\r]/.test(target)) throw new Error('Unsupported key or path');
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const front = /^(---[ \t]*\r?\n)([\s\S]*?)(^(?:---|\.\.\.)[ \t]*(?:\r?\n|$))/m.exec(text);
  const hasFront = front?.index === 0;
  if (!hasFront && /^---[ \t]*\r?\n/.test(text)) throw new Error('Unclosed front matter');
  const header = hasFront ? front![2]! : '';
  const lines = header ? header.replace(/\r?\n$/, '').split(/\r?\n/) : [];
  const locations = lines.flatMap((line, i) => (line.startsWith(key + ':') ? [i] : []));
  if (locations.length > 1 || lines.some((line) => line.startsWith('"' + key + '":') || line.startsWith("'" + key + "':")))
    throw new Error('Ambiguous key');
  const start = locations[0] ?? lines.length;
  let end = start;
  if (start < lines.length) {
    end++;
    while (end < lines.length && /^(?:\s|-(?:\s|$))/.test(lines[end]!)) end++;
  }
  const existing = readProperties({}, lines.slice(start, end).join('\n'))[0]?.value;
  const value = existing?.kind === 'text' ? existing.text || undefined : existing?.kind === 'list' ? existing.items : existing;
  const values = appendPropertyLink(value, '[[' + target + ']]', (item) => {
    const path = propertyLinkPath(item);
    return path !== null && sameTarget(path);
  });
  lines.splice(start, end - start, key + ':', ...values.map((item) => '  - ' + JSON.stringify(item)));
  const block = lines.join(newline) + newline;
  return hasFront
    ? front![1] + block + front![3] + text.slice(front![0].length)
    : '---' + newline + block + '---' + newline + text;
}
