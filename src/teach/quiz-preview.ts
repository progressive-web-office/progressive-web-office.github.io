/** Preview the questions and grading in the actual Moodle XML (TEACH-007). */
import { button, h } from '../app/dom';
import { t } from '../i18n';

// Undo only the markup produced by moodleXml. The result stays a text node.
function previewText(field: Element | null): string {
  const text = field?.querySelector('text')?.textContent ?? '';
  if (field?.getAttribute('format') !== 'html') return text;
  return text.replaceAll('<br>', '\n').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
}

export function moodlePreview(xml: string): HTMLElement {
  const parsed = new DOMParser().parseFromString(xml, 'application/xml');
  const content = h('div', { class: 'quiz-preview' });
  for (const question of parsed.querySelectorAll('quiz > question')) {
    if (question.getAttribute('type') === 'category') {
      content.append(h('h3', {}, question.querySelector('category > text')?.textContent ?? ''));
      continue;
    }
    const section = h('section', { class: 'quiz-preview-question' });
    section.append(h('p', {}, previewText(question.querySelector('questiontext'))));
    const answers = h('ul');
    for (const answer of question.querySelectorAll('answer')) {
      const value = previewText(answer);
      const fraction = answer.getAttribute('fraction') ?? '0';
      answers.append(h('li', {}, `${value} (${fraction}%)`));
    }
    section.append(answers);
    content.append(section);
  }
  return content;
}

export function confirmMoodlePreview(host: HTMLElement, xml: string): Promise<boolean> {
  return new Promise((resolve) => {
    const dialog = h('dialog', { class: 'dialog', 'aria-labelledby': 'quiz-preview-title' });
    const finish = (accepted: boolean): void => {
      dialog.close();
      dialog.remove();
      resolve(accepted);
    };
    const preview = moodlePreview(xml);
    dialog.append(
      h('h2', { id: 'quiz-preview-title' }, t('quiz.previewTitle')),
      h('p', { class: 'hint' }, t('quiz.previewHint')),
      preview,
      h('div', { class: 'dialog-actions' }, button(t('common.cancel'), () => finish(false)), button(t('quiz.previewSave'), () => finish(true), { className: 'primary' })),
    );
    dialog.addEventListener('cancel', (event) => { event.preventDefault(); finish(false); });
    host.append(dialog);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  });
}
