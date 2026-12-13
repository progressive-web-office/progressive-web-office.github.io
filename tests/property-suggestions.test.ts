import { describe, expect, it, vi } from 'vitest';
import { installPropertySuggestions, linkNames } from '../src/document/property-suggestions';
import { NoteVault } from '../src/folder/vault';
import { MemoryProvider } from '../src/fs';

describe('NOTE-010 / EMBED-015 property suggestions', () => {
  it('disambiguates duplicate file names and searches beyond the first 500 notes', async () => {
    const paths = [...Array.from({ length: 550 }, (_, i) => i + '.md'), 'People/Jean.md', 'Work/Jean.md'];
    const input = document.createElement('input');
    document.body.replaceChildren(input);
    const commit = vi.fn();
    input.onchange = commit;
    installPropertySuggestions(input, () => Promise.resolve(linkNames(paths)), async () => []);
    input.focus();
    input.value = 'owner [[je';
    input.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(document.querySelectorAll('[role=option]')).toHaveLength(2));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(input.value).toBe('owner [[Work/Jean]]');
    expect(commit).toHaveBeenCalledOnce();
  });

  it('ranks values by distinct notes, supports Tab and ignores late replies after Escape', async () => {
    const input = document.createElement('input');
    document.body.replaceChildren(input);
    let resolve!: (names: string[]) => void;
    installPropertySuggestions(input, () => new Promise(done => { resolve = done; }), async () => [
      { value: 'Amber', notes: ['a','a'] }, { value: 'Azure', notes: ['a','b'] }
    ]);
    input.focus();
    input.value = 'a';
    input.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(document.querySelector('[role=option]')?.textContent).toContain('Azure'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
    expect(input.value).toBe('Azure');
    input.value = '[[';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    resolve(['Late']);
    await Promise.resolve();
    expect(document.querySelector('[role=listbox]')).toBeNull();
  });

  it('browses once per focus/click and cancels a late catalogue on Escape', async () => {
    const input = document.createElement('input');
    document.body.replaceChildren(input);
    let resolve!: (rows: { value: string; notes: string[] }[]) => void;
    const values = vi.fn(() => new Promise<{ value: string; notes: string[] }[]>(done => { resolve = done; }));
    installPropertySuggestions(input, async () => [], values);
    input.focus();
    input.click();
    expect(values).toHaveBeenCalledTimes(1);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    resolve([{ value: 'Obsolete', notes: [] }]);
    await Promise.resolve();
    expect(input.getAttribute('aria-expanded')).toBe('false');
    input.click();
    expect(values).toHaveBeenCalledTimes(2);
  });

  it('uses each host catalogue independently and honours an empty answer', async () => {
    const provider = Object.assign(new MemoryProvider(), {
      noteIndex: { notes: async () => ['Hosted.md'], propertyValues: async () => [] },
    });
    const read = vi.spyOn(provider, 'read');
    const vault = new NoteVault(provider);
    expect(await vault.notePaths(['Fallback.md'])).toEqual(['Hosted.md']);
    expect(await vault.propertyValues('place')).toEqual([]);
    expect(read).not.toHaveBeenCalled();
  });

  it('indexes distinct values from scalar and list properties, once per note', async () => {
    const vault = new NoteVault(new MemoryProvider('mem','Test',{
      'a.md': '---\nplace: [North, South, North]\n---\n',
      'b.md': '---\nplace: North\n---\n'
    }));
    expect(await vault.propertyValues('place')).toEqual([{value:'North',notes:['a.md','b.md']},{value:'South',notes:['a.md']}]);
  });
});
