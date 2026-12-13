/**
 * EMBED-028: the update of the application by its host: a button and its
 * result, a view the host mounts where it wants it (its `element`), and the
 * same for a command of its palette (`updateApp`). Fed by the host object it
 * is given and nothing else; a host method that throws or rejects gives the
 * general message.
 */
import { button, h, setStatus } from '../app/dom';
import { t } from '../i18n';
import { updateErrorMessage, updateReportMessage, type UpdateAnswer, type UpdateHost } from './update-model';

/** EMBED-028: ask the host to update the application; resolves with what to show, never rejects. */
export async function updateApp(host: UpdateHost): Promise<{ ok: boolean; message: string }> {
  let answer: UpdateAnswer;
  try {
    answer = await host.update();
  } catch {
    return { ok: false, message: updateErrorMessage(undefined) };
  }
  if (!answer || typeof answer !== 'object' || !answer.ok) return { ok: false, message: updateErrorMessage(answer && typeof answer === 'object' && !answer.ok ? answer.error : undefined) };
  return { ok: true, message: updateReportMessage(answer.report) };
}

export class AppUpdateView {
  readonly element: HTMLElement;
  private readonly result = h('p', { class: 'host-update-result', role: 'status', 'aria-live': 'polite' });
  private readonly button: HTMLButtonElement;

  constructor(private readonly host: UpdateHost) {
    this.button = button(t('hostupdate.button'), () => void this.update());
    this.element = h('section', { class: 'host-update', 'aria-label': t('hostupdate.button') }, this.button, this.result);
  }

  private async update(): Promise<void> {
    if (this.button.disabled) return;
    this.button.disabled = true;
    setStatus(this.result, t('hostupdate.working'));
    try {
      const { ok, message } = await updateApp(this.host);
      setStatus(this.result, message, !ok);
    } finally {
      this.button.disabled = false;
    }
  }
}
