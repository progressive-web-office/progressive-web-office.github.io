/** Lazy access to MathLive (MATH-001, MATH-002): never loaded unless equations are used. */

type MathLive = typeof import('mathlive');
let loading: Promise<MathLive> | undefined;

export function loadMathLive(): Promise<MathLive> {
  loading ??= import('mathlive').then(async (m) => {
    const el = (m as { MathfieldElement?: { fontsDirectory: string | null; soundsDirectory: string | null } }).MathfieldElement;
    if (el && typeof document !== 'undefined') {
      // Fonts are bundled by Vite through the stylesheets below (no network, MATH-002).
      el.fontsDirectory = null;
      el.soundsDirectory = null;
      await Promise.all([import('mathlive/fonts.css'), import('mathlive/static.css')]);
    }
    return m;
  });
  return loading;
}

export async function latexToMathml(latex: string): Promise<string> {
  const m = await loadMathLive();
  return m.convertLatexToMathMl(latex);
}

export async function latexToMarkup(latex: string, display: boolean): Promise<string> {
  const m = await loadMathLive();
  return m.convertLatexToMarkup(latex, { defaultMode: display ? 'math' : 'inline-math' });
}

/**
 * Escape gives up a dialog even while its math field has the keyboard:
 * MathLive takes Escape to switch to LaTeX mode and stops it, so the dialog
 * never hears it. Outside LaTeX mode, Escape (alone) cancels the dialog; in
 * LaTeX mode, MathLive keeps it to leave that mode.
 */
export function cancelOnEscape(dialog: HTMLDialogElement, field: HTMLElement): void {
  dialog.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (!e.composedPath().includes(field) || (field as HTMLElement & { mode?: string }).mode === 'latex') return;
      e.preventDefault();
      e.stopPropagation();
      dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    },
    true,
  );
}

/**
 * Enter answers a dialog from its math field (outside LaTeX mode, where
 * MathLive keeps Enter to accept the LaTeX) or from its LaTeX source; with a
 * modifier, Enter is left to MathLive (a new row of an array).
 */
export function submitOnEnter(dialog: HTMLDialogElement, field: HTMLElement, source: HTMLInputElement, submit: () => void): void {
  dialog.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Enter' || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing) return;
      const path = e.composedPath();
      const fromField = path.includes(field) && (field as HTMLElement & { mode?: string }).mode !== 'latex';
      if (!fromField && !path.includes(source)) return;
      e.preventDefault();
      e.stopPropagation();
      submit();
    },
    true,
  );
}
