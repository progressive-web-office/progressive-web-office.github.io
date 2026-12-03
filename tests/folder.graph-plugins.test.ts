import { beforeEach, describe, expect, it } from 'vitest';
import {
  atlasEnabled,
  importPlugin,
  listPlugins,
  parsePlugin,
  setAtlasEnabled,
  setPluginEnabled,
  removePlugin,
} from '../src/folder/plugins/registry';
import { MemoryProvider } from '../src/fs/providers/memory';
import { reviewedChange } from '../src/folder/atlas/review';
import { submapNotes } from '../src/folder/atlas/submap';
import { withSuggestedLink } from '../src/folder/atlas/property-link';

const sample = {
  api: 1,
  id: 'my-map',
  name: 'My map',
  version: '1.0',
  author: 'A',
  permissions: ['graph'],
  html: '<p>My map</p>',
};
describe('ATLAS-018 and ATLAS-019 graph extensions', () => {
  beforeEach(() => localStorage.clear());
  it('starts with the bundled atlas and remembers when it is disabled', () => {
    expect(atlasEnabled()).toBe(true);
    setAtlasEnabled(false);
    expect(atlasEnabled()).toBe(false);
  });
  it('requires activation, protects an installed identity, and supports removal', () => {
    const p = parsePlugin(JSON.stringify(sample));
    importPlugin(p);
    expect(listPlugins()[0]?.enabled).toBe(false);
    setPluginEnabled(p.id, true);
    expect(listPlugins()[0]?.enabled).toBe(true);
    expect(() => importPlugin(p)).toThrow();
    removePlugin(p.id);
    expect(listPlugins()).toEqual([]);
  });
  it.each([{ api: 2 }, { id: 'semantic-atlas' }, { permissions: ['write'] }, { html: 42 }])(
    'rejects unsupported packages',
    (change) => {
      expect(() => parsePlugin(JSON.stringify({ ...sample, ...change }))).toThrow();
    }
  );
});

it('ATLAS-022 refuses a changed saved revision and an unsaved note', async () => {
  const files = new MemoryProvider('mem', 'test', { 'A.md': 'original' });
  const edit = { path: 'A.md', before: 'original', content: 'revision' };
  await expect(reviewedChange(files, edit, () => true)).rejects.toThrow();
  await reviewedChange(files, edit, () => false);
  expect(await (await files.read('A.md')).text()).toBe('revision');
  await expect(reviewedChange(files, edit, () => false)).rejects.toThrow();
  expect(await (await files.read('A.md')).text()).toBe('revision');
});

it('ATLAS-021 restricts each submap to displayed notes and preserves display order', () => {
  expect(submapNotes([{ id: 'c' }, { id: 'a' }, { id: 'b' }], ['b', 'c', 'removed'])).toEqual([{ id: 'c' }, { id: 'b' }]);
});

it('ATLAS-022 preserves front matter and detects an existing suggested link', () => {
  const before = '---\r\ntitle: "One"\r\nrelated: "previous"\r\n---\r\nBody\r\n';
  const after = withSuggestedLink(before, 'related', 'Folder/Two.md', (path) => path === 'Folder/Two.md');
  expect(after).toContain('title: "One"\r\n');
  expect(after).toContain('previous');
  expect(after).toContain('[[Folder/Two.md]]');
  expect(after).toMatch(/---\r\nBody\r\n$/);
  expect(() => withSuggestedLink(after, 'related', 'Folder/Two.md', (path) => path === 'Folder/Two.md')).toThrow();
});

it('ATLAS-023 compares observations only for the same folder and focus definitions', async () => {
  const { recordObservation } = await import('../src/folder/atlas/history');
  localStorage.clear();
  const row = { day: '2026-01-05', groups: [['Biology', 4] as [string, number]], counts: [4], means: [0.5] };
  expect(recordObservation('one', ['Plants'], row)).toHaveLength(1);
  expect(recordObservation('one', ['Plants'], { ...row, counts: [5] })).toHaveLength(1);
  expect(recordObservation('one', ['Plants'], { ...row, day: '2026-01-06' }).map((x) => x.counts)).toEqual([[5], [4]]);
  expect(recordObservation('two', ['Plants'], row)).toHaveLength(1);
  expect(recordObservation('one', ['Seeds'], row)).toHaveLength(1);
});

it('ATLAS-017 accepts a focus defined by text, example notes or both', async () => {
  const { focusDefinition } = await import('../src/folder/atlas/focus');
  const ids = ['Plants/Trees.md', 'Maps.md'];
  expect(focusDefinition('Forests', ids)).toEqual({ id: 'Forests', text: 'Forests' });
  expect(focusDefinition('[[Plants/Trees]]', ids)).toEqual({ id: '[[Plants/Trees]]', examples: ['Plants/Trees.md'] });
  expect(focusDefinition('Maps of forests [[Maps]]', ids)).toEqual({
    id: 'Maps of forests [[Maps]]',
    text: 'Maps of forests',
    examples: ['Maps.md'],
  });
});
