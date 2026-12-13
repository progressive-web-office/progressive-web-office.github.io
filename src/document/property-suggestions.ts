import { h } from '../app/dom';
import { t } from '../i18n';
import { noteName } from './wiki-links';

export interface PropertyUsage { value: string; notes: string[] }

/** An ambiguous basename is written with its folder. */
export function linkNames(paths: string[]): string[] {
  const names = paths.map(noteName);
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return paths.map((path, i) => counts.get(names[i]!) === 1 ? names[i]! : path.replace(/\.(md|markdown)$/i, ''));
}

let nextId = 0;

/** NOTE-010: query the current catalogue on demand. Only the matching window is rendered. */
export function installPropertySuggestions(input: HTMLInputElement, links: () => Promise<string[]>, values: () => Promise<PropertyUsage[]>): void {
  const list = h('div', { id: `property-options-${++nextId}`, role: 'listbox', class: 'note-property-options' });
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'false');
  input.autocomplete = 'off';
  let request = 0;
  let active = 0;
  let options: string[] = [];
  let prefix = '';
  let suffix = '';
  function close(): void {
    request++;
    options = [];
    list.remove();
    input.removeAttribute('aria-activedescendant');
    input.removeAttribute('aria-controls');
    input.setAttribute('aria-expanded', 'false');
  }
  function select(index: number): void {
    active = index;
    [...list.children].forEach((el, i) => el.setAttribute('aria-selected', String(i === active)));
    const el = list.children[active];
    if (el) {
      input.setAttribute('aria-activedescendant', el.id);
      el.scrollIntoView?.({ block: 'nearest' });
    }
  }
  function accept(index: number): void {
    input.value = prefix + options[index]! + suffix;
    close();
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  async function update(): Promise<void> {
    close();
    const ticket = request;
    const value = input.value;
    const caret = input.selectionStart ?? value.length;
    const match = /\[\[([^\[\]\n]*)$/.exec(value.slice(0, caret));
    const query = (match?.[1] ?? value).trim().toLowerCase();
    let choices: string[];
    try {
      if (match) {
        choices = (await links()).filter(name => name.toLowerCase().includes(query)).map(name => `[[${name}]]`);
      } else {
        const used = await values();
        choices = used.filter(v => v.value.toLowerCase().includes(query))
          .map(v => ({ text: v.value, count: new Set(v.notes).size }))
          .sort((a,b) => b.count - a.count || a.text.localeCompare(b.text)).map(v => v.text);
      }
    } catch { return; }
    if (ticket !== request || !input.isConnected || document.activeElement !== input) return;
    options = [...new Set(choices)].slice(0, 40);
    if (!options.length) return;
    prefix = match ? value.slice(0, match.index) : '';
    suffix = match ? value.slice(caret).replace(/^\]\]/, '') : '';
    list.setAttribute('aria-label', match ? t('complete.notes') : t('props.title'));
    list.replaceChildren(...options.map((text, i) => {
      const row = h('div', { id: `${list.id}-${i}`, role: 'option' }, text);
      row.addEventListener('pointerdown', e => e.preventDefault());
      row.addEventListener('click', () => accept(i));
      return row;
    }));
    input.after(list);
    input.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-controls', list.id);
    select(0);
  }
  input.addEventListener('input', e => { if (!(e as InputEvent).isComposing) void update(); });
  input.addEventListener('blur', close);
  input.addEventListener('keydown', e => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') {
      if (options.length) { e.preventDefault(); e.stopPropagation(); }
      close();
      return;
    }
    if (!options.length) return;
    if (!['ArrowDown', 'ArrowUp', 'Enter', 'Tab'].includes(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key === 'Enter' || e.key === 'Tab') accept(active);
    else select((active + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
  });
}
