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

interface PropertyField {
  key: string;
  items?: readonly string[];
  tags?: boolean;
}

/** Compare stored values, including the target of an aliased wikilink. Keep distinct sections and paths. */
function valueKey(value: string, tags?: boolean): string {
  const text = value.normalize('NFC').trim().toLowerCase();
  if (tags) return text.replace(/^#/, '');
  return text.replace(/^(\[\[[^|\]]+)\|[^\]]*\]\]$/, '$1]]');
}

/** NOTE-010: query the current catalogue on demand. Only the matching window is rendered. */
export function installPropertySuggestions(
  input: HTMLInputElement,
  links: () => Promise<string[]>,
  values: () => Promise<PropertyUsage[]>,
  field?: PropertyField,
): void {
  const list = h('div', { id: `property-options-${++nextId}`, role: 'listbox', class: 'note-property-options' });
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'false');
  input.autocomplete = 'off';
  const present = new Set(field?.items?.map(item => valueKey(item, field.tags)));
  let browsing = false;
  let request = 0;
  let active = 0;
  let options: string[] = [];
  let prefix = '';
  let suffix = '';
  function close(): void {
    request++;
    browsing = false;
    options = [];
    list.remove();
    input.removeAttribute('aria-activedescendant');
    input.removeAttribute('aria-controls');
    input.setAttribute('aria-expanded', 'false');
  }
  function select(index: number): void {
    active = index;
    [...list.children].forEach((el, i) => el.setAttribute('aria-selected', String(i === active)));
    input.removeAttribute('aria-activedescendant');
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
  async function update(browse: boolean): Promise<void> {
    if (browse && browsing) return;
    close();
    browsing = browse;
    const ticket = request;
    const value = input.value;
    const caret = input.selectionStart ?? value.length;
    const match = /\[\[([^\[\]\n]*)$/.exec(value.slice(0, caret));
    const query = (match?.[1] ?? (browse ? '' : value)).trim().toLowerCase();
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
    const current = browse && !field?.items && !match ? valueKey(value, field?.tags) : undefined;
    options = [...new Set(choices)].filter(choice => {
      const key = valueKey(choice, field?.tags);
      return key !== current && !present.has(key);
    }).slice(0, 40);
    if (!options.length) return;
    prefix = match ? value.slice(0, match.index) : '';
    suffix = match ? value.slice(caret).replace(/^\]\]/, '') : '';
    list.setAttribute('aria-label', match ? t('complete.notes') : field ? t('props.valuesOf', { key: field.key }) : t('props.title'));
    list.replaceChildren(...options.map((text, i) => {
      const row = h('div', { id: `${list.id}-${i}`, role: 'option' }, text);
      row.addEventListener('pointerdown', e => e.preventDefault());
      row.addEventListener('click', () => accept(i));
      return row;
    }));
    input.after(list);
    input.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-controls', list.id);
    select(browse ? -1 : 0);
  }
  input.addEventListener('focus', () => void update(true));
  input.addEventListener('click', () => void update(true));
  input.addEventListener('input', e => { if (!(e as InputEvent).isComposing) void update(false); });
  input.addEventListener('blur', close);
  input.addEventListener('keydown', e => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') {
      if (options.length) { e.preventDefault(); e.stopPropagation(); }
      close();
      return;
    }
    if (!options.length) return;
    if (active < 0 && (e.key === 'Enter' || e.key === 'Tab')) {
      close();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Enter', 'Tab'].includes(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key === 'Enter' || e.key === 'Tab') accept(active);
    else if (active < 0) select(e.key === 'ArrowDown' ? 0 : options.length - 1);
    else select((active + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
  });
}
