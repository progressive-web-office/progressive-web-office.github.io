/**
 * IMG-007, IMG-008: the properties of a picture — its metadata listed by
 * group, each changed, added or removed, a group or all of them removed;
 * IMG-009: before a re-encoded picture replaces one that held metadata, the
 * question whether to keep its descriptive fields.
 */
import { button, h } from '../app/dom';
import { t, type MessageKey } from '../i18n';
import { descriptiveEdits, keepDescriptive, META_GROUPS, MetadataError, pictureFormat, readMetadata, writeMetadata, type MetaEdit, type MetaField, type MetaGroup, type PictureMetadata } from './metadata';

/** Friendly names of the usual fields; the others are shown by their standard name. */
const LABELS: Record<string, MessageKey> = {
  ImageDescription: 'picmeta.f.description',
  'dc:description': 'picmeta.f.description',
  'Caption-Abstract': 'picmeta.f.description',
  Description: 'picmeta.f.description',
  XPTitle: 'picmeta.f.title',
  'dc:title': 'picmeta.f.title',
  ObjectName: 'picmeta.f.title',
  Title: 'picmeta.f.title',
  Headline: 'picmeta.f.headline',
  'photoshop:Headline': 'picmeta.f.headline',
  Artist: 'picmeta.f.author',
  XPAuthor: 'picmeta.f.author',
  'dc:creator': 'picmeta.f.author',
  'By-line': 'picmeta.f.author',
  Author: 'picmeta.f.author',
  Copyright: 'picmeta.f.copyright',
  'dc:rights': 'picmeta.f.copyright',
  CopyrightNotice: 'picmeta.f.copyright',
  DateTimeOriginal: 'picmeta.f.dateTaken',
  'photoshop:DateCreated': 'picmeta.f.dateTaken',
  DateCreated: 'picmeta.f.dateTaken',
  CreateDate: 'picmeta.f.dateDigitized',
  'xmp:CreateDate': 'picmeta.f.dateDigitized',
  ModifyDate: 'picmeta.f.modified',
  Make: 'picmeta.f.make',
  Model: 'picmeta.f.model',
  LensModel: 'picmeta.f.lens',
  Software: 'picmeta.f.software',
  'xmp:CreatorTool': 'picmeta.f.software',
  Orientation: 'picmeta.f.orientation',
  OwnerName: 'picmeta.f.owner',
  SerialNumber: 'picmeta.f.serial',
  GPSPosition: 'picmeta.f.position',
  GPSAltitude: 'picmeta.f.altitude',
  ThumbnailImage: 'picmeta.f.thumbnail',
  PhotoshopThumbnail: 'picmeta.f.thumbnail',
  'dc:subject': 'picmeta.f.keywords',
  Keywords: 'picmeta.f.keywords',
  XPKeywords: 'picmeta.f.keywords',
  City: 'picmeta.f.city',
  'photoshop:City': 'picmeta.f.city',
  'Country-PrimaryLocationName': 'picmeta.f.country',
  'photoshop:Country': 'picmeta.f.country',
  Comment: 'picmeta.f.comment',
  XPComment: 'picmeta.f.comment',
  UserComment: 'picmeta.f.comment',
  'xmp:Rating': 'picmeta.f.rating',
  Rating: 'picmeta.f.rating',
};

const label = (name: string): string => (LABELS[name] ? t(LABELS[name]) : name);
const groupLabel = (g: MetaGroup): string => t(`picmeta.group.${g}` as MessageKey);

function errorText(e: unknown): string {
  return e instanceof MetadataError ? t(`picmeta.error.${e.code}` as MessageKey) : String(e);
}

/** The human reading of a value, when it helps: the orientation, the position. */
function reading(f: MetaField): string {
  if (f.name === 'Orientation' && /^[1-8]$/.test(f.value)) return t(`picmeta.orientation.${f.value}` as MessageKey);
  return '';
}

/** The picture with its metadata changed, or null when nothing was changed or the dialog was closed. */
export function editMetadata(host: HTMLElement, original: Uint8Array, name: string, opts: { readOnly?: boolean } = {}): Promise<Uint8Array | null> {
  let bytes = original;
  let changed = false;
  return new Promise((resolve) => {
    const dialog = h('dialog', { class: 'dialog meta-dialog', 'aria-labelledby': 'meta-title' });
    const body = h('div', { class: 'meta-body' });
    const alert = h('p', { class: 'meta-error', role: 'alert' });
    const keepOrientation = h('input', { type: 'checkbox', checked: true });
    const finish = (value: Uint8Array | null): void => {
      dialog.close();
      dialog.remove();
      resolve(value);
    };
    const apply = (edits: MetaEdit[]): void => {
      try {
        bytes = writeMetadata(bytes, edits);
        changed = true;
        alert.textContent = '';
        render();
      } catch (e) {
        alert.textContent = errorText(e);
      }
    };

    const fieldRow = (f: MetaField): HTMLTableRowElement => {
      const title = label(f.name);
      const shown = h('th', { scope: 'row' }, title, title !== f.name ? h('small', { class: 'meta-name' }, f.name) : '');
      let cell: HTMLElement;
      if (f.editable && !opts.readOnly) {
        const input = h('input', { type: 'text', value: f.value, 'aria-label': title, spellcheck: 'false' });
        if (f.name === 'GPSPosition') input.placeholder = t('picmeta.positionHint');
        input.addEventListener('change', () => apply([{ op: 'set', group: f.group, id: f.id, value: input.value }]));
        cell = h('td', {}, input);
      } else cell = h('td', {}, h('span', { class: 'meta-value' }, f.value));
      const hint = reading(f);
      if (hint) cell.append(h('small', { class: 'meta-reading' }, hint));
      const remove = opts.readOnly ? h('td', {}) : h('td', {}, button(t('picmeta.remove', { name: title }), () => apply([{ op: 'remove', group: f.group, id: f.id }]), { text: '🗑', title: t('picmeta.remove', { name: title }) }));
      return h('tr', {}, shown, cell, remove);
    };

    const addRow = (g: MetaGroup, m: PictureMetadata): HTMLElement | undefined => {
      const addable = m.addable.filter((a) => a.group === g);
      if (opts.readOnly || (!addable.length && g !== 'png')) return undefined;
      const value = h('input', { type: 'text', 'aria-label': t('picmeta.newValue', { group: groupLabel(g) }) });
      let pick: HTMLInputElement | HTMLSelectElement;
      if (g === 'png') {
        // Any keyword, the usual ones proposed.
        const list = h('datalist', { id: 'meta-png-keywords' }, ...addable.map((a) => h('option', { value: a.id })));
        pick = h('input', { type: 'text', list: 'meta-png-keywords', 'aria-label': t('picmeta.newField', { group: groupLabel(g) }) });
        const row = h('div', { class: 'meta-add' }, list, pick, value);
        row.append(button(t('picmeta.add'), () => pick.value.trim() && apply([{ op: 'set', group: g, id: pick.value.trim(), value: value.value }])));
        return row;
      }
      pick = h('select', { 'aria-label': t('picmeta.newField', { group: groupLabel(g) }) }, ...addable.map((a) => h('option', { value: a.id }, label(a.name) === a.name ? a.name : `${label(a.name)} (${a.name})`)));
      pick.addEventListener('change', () => {
        value.placeholder = addable.find((a) => a.id === pick.value)?.name === 'GPSPosition' ? t('picmeta.positionHint') : '';
      });
      return h('div', { class: 'meta-add' }, pick, value, button(t('picmeta.add'), () => apply([{ op: 'set', group: g, id: pick.value, value: value.value }])));
    };

    const render = (): void => {
      const m = readMetadata(bytes);
      body.replaceChildren();
      if (!m) {
        body.append(h('p', {}, t('picmeta.unsupported')));
        return;
      }
      if (!m.fields.length) body.append(h('p', { class: 'hint' }, t('picmeta.none')));
      for (const g of META_GROUPS) {
        const fields = m.fields.filter((f) => f.group === g);
        const add = addRow(g, m);
        if (!fields.length && !add) continue;
        const heading = h('h3', { id: `meta-group-${g}` }, groupLabel(g));
        if (fields.length && !opts.readOnly) heading.append(button(t('picmeta.removeGroup'), () => apply([{ op: 'removeGroup', group: g, keepOrientation: keepOrientation.checked }]), { title: t('picmeta.removeGroupOf', { group: groupLabel(g) }) }));
        const section = h('section', { class: 'meta-group', 'aria-labelledby': `meta-group-${g}` }, heading);
        if (fields.length) section.append(h('table', { class: 'meta-table' }, h('tbody', {}, ...fields.map(fieldRow))));
        if (add) section.append(add);
        body.append(section);
      }
    };

    const actions = h('div', { class: 'dialog-actions' });
    if (!opts.readOnly) {
      actions.append(
        h('label', { class: 'meta-keep' }, keepOrientation, ` ${t('picmeta.keepOrientation')}`),
        button(t('picmeta.removeAll'), () => apply([{ op: 'removeAll', keepOrientation: keepOrientation.checked }]), { icon: '🧹' }),
        button(t('common.cancel'), () => finish(null)),
        button(t('picmeta.save'), () => finish(changed ? bytes : null), { className: 'primary' }),
      );
    } else actions.append(button(t('common.close'), () => finish(null), { className: 'primary' }));
    dialog.append(h('h2', { id: 'meta-title' }, t('picmeta.title')), h('p', { class: 'hint' }, name), alert, body, actions);
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      finish(null);
    });
    render();
    host.append(dialog);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  });
}

/**
 * IMG-009: a picture re-encoded by an editor, given back the descriptive
 * fields of the original when the user asks for it; null when the user
 * cancels. Asked only when the original held metadata.
 */
export async function afterReencoding(host: HTMLElement, original: Uint8Array, edited: Uint8Array): Promise<Uint8Array | null> {
  let meta: PictureMetadata | undefined;
  try {
    meta = readMetadata(original);
  } catch {
    return edited;
  }
  if (!meta?.fields.length) return edited;
  // Into a format that holds none (OpenRaster), nothing can be kept.
  const descriptive = pictureFormat(edited) ? descriptiveEdits(meta) : [];
  const choice = await new Promise<'keep' | 'drop' | null>((resolve) => {
    const dialog = h('dialog', { class: 'dialog meta-dialog', 'aria-labelledby': 'meta-keep-title' });
    const finish = (v: 'keep' | 'drop' | null): void => {
      dialog.close();
      dialog.remove();
      resolve(v);
    };
    const groups = [...new Set(meta.fields.map((f) => f.group))].map(groupLabel).join(', ');
    dialog.append(
      h('h2', { id: 'meta-keep-title' }, t('picmeta.reencodeTitle')),
      h('p', {}, t('picmeta.reencodeText', { n: meta.fields.length, groups })),
      descriptive.length
        ? h('ul', { class: 'meta-kept' }, ...descriptive.map((d) => h('li', {}, `${label(d.name)} — ${d.value}`)))
        : h('p', { class: 'hint' }, t('picmeta.reencodeNothing')),
      h('p', { class: 'hint' }, t('picmeta.reencodeNever')),
      h(
        'div',
        { class: 'dialog-actions' },
        button(t('common.cancel'), () => finish(null)),
        button(t('picmeta.reencodeDrop'), () => finish('drop')),
        ...(descriptive.length ? [button(t('picmeta.reencodeKeep'), () => finish('keep'), { className: 'primary' })] : []),
      ),
    );
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      finish(null);
    });
    host.append(dialog);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  });
  if (choice === null) return null;
  if (choice === 'drop') return edited;
  try {
    return keepDescriptive(original, edited);
  } catch {
    return edited;
  }
}
