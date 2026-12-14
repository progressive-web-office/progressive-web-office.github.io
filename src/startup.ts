// PLT-010: keep recovery independent of the application bundle, including its locale module.
const messages = {
  en: ['Opening Progressive Web Office…', 'Progressive Web Office could not start.', 'Retry', 'Technical details', 'Repair the offline application'],
  fr: ['Ouverture de Progressive Web Office…', 'Progressive Web Office n’a pas pu démarrer.', 'Réessayer', 'Détails techniques', 'Réparer l’application hors ligne'],
  zh: ['正在打开 Progressive Web Office…', 'Progressive Web Office 无法启动。', '重试', '技术详情', '修复离线应用'],
} as const;
const language = navigator.language.split('-')[0];
const [opening, failed, retry, technicalDetails, repairLabel] = messages[language === 'fr' || language === 'zh' ? language : 'en'];
const startup = document.getElementById('startup');
if (startup) {
  const message = document.createElement('p');
  message.textContent = opening;
  const repair = startup.querySelector('a');
  if (repair) {
    repair.textContent = repairLabel;
    startup.replaceChildren(message, repair);
  } else startup.replaceChildren(message);
}

function showRetry(error?: unknown): void {
  if (!startup?.isConnected) return;
  const message = document.createElement('p');
  message.textContent = failed;
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = retry;
  button.addEventListener('click', () => location.reload());
  const repair = document.createElement('a');
  repair.href = './docs/recover.html';
  repair.textContent = repairLabel;
  const help = document.createElement('p');
  help.append(repair);
  startup.replaceChildren(message, button, help);
  if (error instanceof Error) {
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = technicalDetails;
    details.append(summary, document.createTextNode(error.message));
    startup.append(details);
  }
}

// A zero-byte module can resolve successfully without mounting the app.
void import('./main').then(showRetry, (error: unknown) => {
  console.error('PWO startup failed', error);
  showRetry(error);
});
