import { applyIfUnchanged, editDiff, type ProposedEdit } from '@semanticatlas/web';
import { button, h } from '../../app/dom';
import { t } from '../../i18n';
import type { StorageProvider } from '../../fs/types';

export interface ReviewHost {
  read(path: string): Promise<string>;
  resolve?(target: string, from: string): string | undefined;
  apply?(edit: ProposedEdit): Promise<void>;
}

export async function reviewedChange(provider: StorageProvider, edit: ProposedEdit, dirty: (path: string) => boolean) {
  if (!provider.capabilities.write || !provider.updateExisting) throw new Error(t('atlas.editConflict'));
  await provider.updateExisting(edit.path, async (blob) => {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const current = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (dirty(edit.path)) throw new Error(t('atlas.saveFirst'));
    const next = applyIfUnchanged(current, edit);
    const bom = bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191 ? '\uFEFF' : '';
    return new Blob([bom, next], { type: blob.type });
  });
}

export function previewChange(edit: ProposedEdit, host: ReviewHost) {
  const status = h('span', { role: 'status' });
  const diff = editDiff(edit.before, edit.content)
    .map((line) => ({ added: '+ ', removed: '− ', context: '  ' })[line.kind] + line.text)
    .join('\n');
  const apply = button(t('atlas.applyEdit'), async () => {
    apply.disabled = true;
    try {
      await host.apply!(edit);
      status.textContent = t('atlas.applied');
    } catch {
      status.textContent = t('atlas.editConflict');
    }
  });
  const download = button(t('atlas.downloadEdit'), () => {
    const url = URL.createObjectURL(new Blob([edit.content], { type: 'text/markdown' }));
    h('a', { href: url, download: edit.path.split('/').pop() }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  return h('section', {}, h('h4', {}, edit.path), h('pre', {}, diff), host.apply && apply, download, status);
}
