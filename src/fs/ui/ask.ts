/**
 * Questions asked in the page (EMBED-013), in place of the browser's
 * `prompt`, `confirm` and `alert`: the window of a host application (a Tauri
 * window, for example) may refuse those, and they freeze the page while open.
 *
 * Each is a modal `<dialog>` labelled by its question: the answer button is
 * the form's submit button (Enter answers), Escape and Cancel give up, and
 * nothing is left in the page once answered. Without the interface's
 * messages, so that the explorer stays a library (FOLDER-004): the labels of
 * the buttons are given. The application asks through `src/app/dialogs.ts`.
 */

export interface AskLabels {
  /** The answer button. */
  ok: string;
  /** The button giving up the question. */
  cancel: string;
}

/** How a dialog of the page is answered. */
interface Answers<T> {
  ok: string;
  /** The answer given with the answer button or Enter. */
  answer: () => T;
  /** The answer given with Escape, and with the Cancel button when there is one. */
  giveUp: () => T;
  /** The label of a Cancel button, if any. */
  cancel?: string;
  /** The element focused first (default: the answer button). */
  focus?: HTMLElement;
  focusCancel?: boolean;
}

let count = 0;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** A modal dialog of the page asking `question` (unless `body` holds an `.ask-message`), above `body`. */
function ask<T>(question: string, body: HTMLElement[], how: Answers<T>): Promise<T> {
  return new Promise((resolve) => {
    const ok = el('button', 'primary', how.ok);
    ok.type = 'submit';
    const actions = el('div', 'dialog-actions');
    const form = el('form', '');
    form.method = 'dialog';
    form.append(...body, actions);
    let label = form.querySelector<HTMLElement>('.ask-message');
    if (!label) {
      label = el('p', 'ask-message', question);
      form.prepend(label);
    }
    label.id = `ask-${++count}`;
    const dialog = el('dialog', 'dialog ask-dialog');
    dialog.setAttribute('aria-labelledby', label.id);
    dialog.append(form);
    let done = false;
    const finish = (value: () => T): void => {
      if (done) return;
      done = true;
      if (dialog.open && typeof dialog.close === 'function') dialog.close();
      dialog.remove();
      resolve(value());
    };
    let initialFocus = how.focus ?? ok;
    if (how.cancel !== undefined) {
      const cancel = el('button', '', how.cancel);
      cancel.type = 'button';
      if (how.focusCancel) initialFocus = cancel;
      cancel.addEventListener('click', () => finish(how.giveUp));
      actions.append(cancel);
    }
    actions.append(ok);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      finish(how.answer);
    });
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      finish(how.giveUp);
    });
    // The keys typed here are for the question only, not for the window, the
    // editor or the shortcuts of the page below it; Escape gives up.
    dialog.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key !== 'Escape') return;
      e.preventDefault();
      finish(how.giveUp);
    });
    dialog.addEventListener('keyup', (e) => e.stopPropagation());
    document.body.append(dialog);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    initialFocus.focus();
  });
}

/**
 * Ask for a text, as `prompt` did: the text typed (possibly empty), or null
 * when the user gives up. A file name is selected without its extension.
 */
export function askTextIn(labels: AskLabels, label: string, value = '', fileName = false): Promise<string | null> {
  const input = el('input', '');
  input.type = 'text';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.value = value;
  const field = el('label', 'ask-field');
  field.append(el('span', 'ask-message', label), input);
  const asked = ask<string | null>(label, [field], { ok: labels.ok, cancel: labels.cancel, answer: () => input.value, giveUp: () => null, focus: input });
  // Selected, ready to be replaced: a file name without its extension, another text whole.
  const dot = fileName ? value.lastIndexOf('.') : -1;
  input.setSelectionRange(0, dot > 0 ? dot : value.length);
  return asked;
}

/** Ask a yes/no question, as `confirm` did: true when the user accepts. */
export function askConfirmIn(labels: AskLabels, message: string, focusCancel = false): Promise<boolean> {
  return ask(message, [], { ok: labels.ok, cancel: labels.cancel, answer: () => true, giveUp: () => false, focusCancel });
}

/**
 * Ask to pick one of `options` (the first checked): the index of the one
 * picked, or null when the user gives up.
 */
export function askChoiceIn(labels: AskLabels, message: string, options: string[]): Promise<number | null> {
  const name = `ask-choice-${count + 1}`;
  const list = el('div', 'ask-choices');
  list.setAttribute('role', 'radiogroup');
  list.setAttribute('aria-label', message);
  const radios = options.map((option, i) => {
    const input = el('input', '');
    input.type = 'radio';
    input.name = name;
    input.value = String(i);
    input.checked = i === 0;
    const label = el('label', 'ask-choice');
    label.append(input, ` ${option}`);
    list.append(label);
    return input;
  });
  const answer = (): number | null => {
    const i = radios.findIndex((r) => r.checked);
    return i < 0 ? null : i;
  };
  return ask<number | null>(message, [list], { ok: labels.ok, cancel: labels.cancel, answer, giveUp: () => null, ...(radios[0] ? { focus: radios[0] } : {}) });
}

/** Tell something, as `alert` did; resolves once the user has read it. */
export function tellIn(ok: string, message: string): Promise<void> {
  return ask<void>(message, [], { ok, answer: () => undefined, giveUp: () => undefined });
}
