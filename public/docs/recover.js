// This page lives under docs/, outside the navigation fallback of older PWO workers.
const copy = {
  en: ['Recover the installed app', 'Connect to the internet and save any open work. Repair updates the offline application files. Your documents, drafts and settings stay on this device.', 'Repair the offline application', 'Looking for the latest version…', 'Installing and verifying the offline application files…', 'The offline application is ready.', 'Recovery could not finish. Check your connection and try again.', 'Open PWO'],
  fr: ['Rétablir l’application installée', 'Connectez-vous à Internet et enregistrez le travail ouvert. La réparation met à jour les fichiers de l’application hors ligne. Vos documents, brouillons et réglages restent sur cet appareil.', 'Réparer l’application hors ligne', 'Recherche de la dernière version…', 'Installation et vérification des fichiers de l’application hors ligne…', 'L’application hors ligne est prête.', 'La réparation a échoué. Vérifiez votre connexion, puis réessayez.', 'Ouvrir PWO'],
  zh: ['恢复已安装的应用', '请连接网络并保存正在编辑的内容。修复将更新离线应用文件。文档、草稿和设置会保留在此设备。', '修复离线应用', '正在检查更新…', '正在安装并验证离线应用文件…', '离线应用已就绪。', '未能完成修复。请检查网络连接并重试。', '打开 PWO'],
};
const lang = navigator.language.split('-')[0];
document.documentElement.lang = Object.hasOwn(copy, lang) ? lang : 'en';
const [title, instructions, label, checking, installing, ready, failure, open] = copy[document.documentElement.lang];
const button = document.querySelector('button');
const link = document.querySelector('a');
const status = document.getElementById('status');
const error = document.getElementById('error');
document.querySelector('h1').textContent = title;
document.getElementById('instructions').textContent = instructions;
button.textContent = label;
link.textContent = open;
button.disabled = false;
const root = new URL('../', location.href);
const workerURL = new URL('sw.js', root);

function activate(worker) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => finish(false), 300000);
    function finish(ok) {
      clearTimeout(timeout);
      worker.removeEventListener('statechange', changed);
      if (ok) resolve(); else reject(new Error('Worker installation failed'));
    }
    function changed() {
      if (worker.state === 'installed') worker.postMessage({ type: 'SKIP_WAITING' });
      if (worker.state === 'activated') finish(true);
      if (worker.state === 'redundant') finish(false);
    }
    worker.addEventListener('statechange', changed);
    changed();
  });
}

function verify(worker) {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const timeout = setTimeout(() => finish(false), 120000);
    function finish(ok) {
      clearTimeout(timeout);
      channel.port1.close();
      if (ok) resolve(); else reject(new Error('Shell verification failed'));
    }
    channel.port1.onmessage = event => finish(event.data?.ok === true);
    worker.postMessage({ type: 'PWO_REPAIR_SHELL' }, [channel.port2]);
  });
}

button.addEventListener('click', async () => {
  button.disabled = true;
  link.hidden = error.hidden = true;
  status.textContent = checking;
  try {
    let reg = await navigator.serviceWorker.getRegistration(root);
    let worker;
    if (reg) {
      const current = reg.installing ?? reg.waiting ?? reg.active;
      if (reg.scope !== root.href || current?.scriptURL !== workerURL.href) throw new Error('Unexpected registration');
      worker = reg.installing;
      const found = () => { worker = reg.installing; };
      reg.addEventListener('updatefound', found);
      try { await reg.update(); } finally { reg.removeEventListener('updatefound', found); }
    } else {
      reg = await navigator.serviceWorker.register(workerURL, { scope: root.href, updateViaCache: 'none' });
    }
    worker = reg.installing ?? worker ?? reg.waiting ?? reg.active;
    if (!worker || worker.scriptURL !== workerURL.href) throw new Error('Missing worker');
    status.textContent = installing;
    await activate(worker);
    await verify(worker);
    status.textContent = ready;
    link.hidden = false;
    link.focus();
  } catch {
    status.textContent = '';
    error.textContent = failure;
    error.hidden = false;
  } finally { button.disabled = false; }
});
