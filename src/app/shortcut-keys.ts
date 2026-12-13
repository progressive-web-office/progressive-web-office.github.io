/**
 * UI-025: the keyboard shortcuts as the platform writes them. On Apple
 * platforms, Ctrl, Alt and Shift are shown as ⌘, ⌥ and ⇧ (in that order:
 * ⌃⌥⇧⌘, no `+`), since every handler of PWO takes ⌘ for Ctrl there, as
 * ProseMirror's `Mod` does; elsewhere they stay as written.
 */

/** The same test as ProseMirror's keymap, which binds `Mod` to ⌘ on these platforms. */
export function applePlatform(platform: string | undefined = typeof navigator === 'undefined' ? undefined : navigator.platform): boolean {
  return /Mac|iP(hone|[oa]d)/.test(platform ?? '');
}

const SYMBOL: Record<string, string> = { Ctrl: '⌘', Cmd: '⌘', Alt: '⌥', Option: '⌥', Shift: '⇧', Maj: '⇧' };
const ORDER = '⌃⌥⇧⌘';
/** Modifiers joined by `+` before a key, not inside a word. */
const SHORTCUT = /(^|[^\p{L}\p{N}+])((?:(?:Ctrl|Cmd|Alt|Option|Shift|Maj)\+)+)(?=[^\s+])/gu;

/** `Ctrl+Shift+P` → `⇧⌘P`, in a label or a sentence. */
export function appleShortcuts(text: string): string {
  return text.replace(SHORTCUT, (_m, before: string, mods: string) => {
    const symbols = [...new Set(mods.split('+').filter(Boolean).map((m) => SYMBOL[m]!))];
    return before + symbols.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)).join('');
  });
}

let apple: boolean | undefined;

/** The shortcuts of `text` as this platform writes them. */
export function shortcuts(text: string): string {
  apple ??= applePlatform();
  return apple && text.includes('+') ? appleShortcuts(text) : text;
}
