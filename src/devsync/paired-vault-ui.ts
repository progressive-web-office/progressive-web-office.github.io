/** DEVSYNC-014: exchange one browser vault through a separately authorised room. */
import type { BrowserVault } from '@progressive-web-office/ardoisix-web/catalogue';
import { askChoice, askConfirm, askText, tell } from '../app/dialogs';
import { connectRoom, type Transport } from '../collab/ui';
import { relayFallback } from './live';
import { loadSyncState, randomId } from './state';
import { preserveAndReplace, type PairedVaultManager } from './paired-vault-preserve';
import { vaultMessages } from './paired-vault-strings';
import { pairedVaultWire, vaultSessionSecret, type WireRoom } from './paired-vault-wire';

type BrowserVaultManager = PairedVaultManager;
let running = false;

function passwordDialog(label: string, cancel: string): Promise<string | null> {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'dialog ask-dialog';
    const form = document.createElement('form');
    const title = document.createElement('label');
    const input = document.createElement('input');
    const actions = document.createElement('div');
    const stop = document.createElement('button');
    const ok = document.createElement('button');
    title.textContent = label; input.type = 'password'; input.autocomplete = 'current-password';
    title.append(input); actions.className = 'dialog-actions';
    stop.type = 'button'; stop.textContent = cancel; ok.type = 'submit'; ok.textContent = 'OK';
    actions.append(stop, ok); form.append(title, actions); dialog.append(form);
    const finish = (value: string | null): void => { input.value = ''; dialog.close(); dialog.remove(); resolve(value); };
    stop.onclick = () => finish(null);
    form.onsubmit = (event) => { event.preventDefault(); finish(input.value); };
    dialog.oncancel = (event) => { event.preventDefault(); finish(null); };
    document.body.append(dialog); dialog.showModal(); input.focus();
  });
}

/**
 * One explicit transfer, in an ephemeral code-protected room. The caller retains
 * the vault manager and must not close it until this promise resolves.
 */
export async function syncPairedVault(vault: BrowserVault, manager: BrowserVaultManager): Promise<void> {
  if (running) return;
  running = true;
  const m = vaultMessages();
  let transport: Transport | undefined;
  let wire: Awaited<ReturnType<typeof pairedVaultWire>> | undefined;
  let dialog: HTMLDialogElement | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let stopFallback: (() => void) | undefined;
  let alive = true;
  let localPhase = false;
  let selectedDevice = '';
  const initial = loadSyncState();
  const pairing = initial.pairing;
  const revoked = JSON.stringify(initial.revoked ?? []);
  const active = (): boolean => {
    if (!alive || !pairing) return false;
    const current = loadSyncState();
    return current.pairing?.room === pairing.room && current.pairing.secret === pairing.secret && JSON.stringify(current.revoked ?? []) === revoked &&
      (!selectedDevice || (!!current.peers[selectedDevice] && !(current.revoked ?? []).includes(selectedDevice)));
  };
  const stop = (): void => { if (!alive) return; alive = false; wire?.close(); transport?.leave(); };
  try {
    if (!pairing || !initial.understood) { await tell(m.noPair); return; }
    const role = await askChoice(m.role, [m.send, m.receive]);
    if (role === null) return;
    const peers = Object.entries(initial.peers).filter(([id]) => id !== initial.device && !(initial.revoked ?? []).includes(id) && /^[\w-]{1,64}$/.test(id));
    if (!peers.length) { await tell(m.noPeers); return; }
    const selected = await askChoice(m.peer, peers.map(([id, peer]) => `${peer.name} (${id.slice(-6)})`));
    if (selected === null || !peers[selected]) return;
    selectedDevice = peers[selected]![0];
    if (!active()) return;
    const mode = await askChoice(m.codeMode, [m.create, m.enter]);
    if (mode === null) return;
    let code: string | null;
    if (mode === 0) {
      const generated = `pv1.${randomId(9)}.${randomId(32)}`;
      code = await askText(m.showCode, generated);
      if (code !== generated) return;
    } else code = await askText(m.enterCode);
    if (!code) return;
    const match = /^pv1\.([\w-]{12})\.([\w-]{43})$/.exec(code.trim());
    if (!match) { await tell(m.invalid); return; }
    if (!active()) return;
    const secret = await vaultSessionSecret(pairing.secret, match[2]!, initial.device, selectedDevice);
    if (!active()) return;
    transport = await connectRoom(match[1]!, secret);
    if (!active()) { stop(); return; }
    dialog = document.createElement('dialog');
    dialog.className = 'dialog';
    const status = document.createElement('p'); status.textContent = m.waiting; status.setAttribute('role', 'status');
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = m.cancel;
    dialog.append(status, cancel); document.body.append(dialog); dialog.showModal(); cancel.focus();
    cancel.onclick = stop;
    dialog.oncancel = (event) => { event.preventDefault(); stop(); };
    stopFallback = relayFallback(transport);
    const peer = await new Promise<string>((resolve, reject) => {
      let selected = '';
      const timeout = setTimeout(() => { stop(); reject(Error('timeout')); }, 120_000);
      const poll = setInterval(() => { if (!active()) { clearInterval(poll); clearTimeout(timeout); stop(); reject(Error('cancelled')); } }, 500);
      transport!.room.onPeerJoin((id) => {
        if (!active()) return;
        if (localPhase) return;
        if (selected && selected !== id) { stop(); return; }
        if (!selected) { selected = id; clearInterval(poll); clearTimeout(timeout); resolve(id); }
      });
      transport!.room.onPeerLeave((id) => { if (id === selected && !localPhase) stop(); });
    });
    timer = setInterval(() => { if (!active()) stop(); }, 500);
    if (!active()) return;
    status.textContent = m.connected;
    wire = await pairedVaultWire(transport.room as unknown as WireRoom, secret, peer);
    if (!active()) return;
    if (role === 0) {
      if (!await askConfirm(m.senderConfirm, m.send, { focusCancel:true }) || !active()) return;
      const backup = await manager.backup(vault.id);
      if (!active()) return;
      status.textContent = m.transfer;
      await wire.send({ name:vault.name, filename:backup.filename, kind:vault.kind, bytes:new Uint8Array(await backup.blob.arrayBuffer()) });
      if (active()) await tell(m.sent);
    } else {
      let confirmedGeneration = '';
      const incoming = await wire.receive(async (offer) => {
        if (!active() || offer.kind !== vault.kind) return false;
        const selected = await manager.backup(vault.id);
        if (!active()) return false;
        const accepted = await askConfirm(`${m.receiverConfirm}\n${offer.name} → ${vault.name}`, m.receive, { focusCancel:true });
        if (!accepted || !active()) return false;
        confirmedGeneration = selected.generation;
        status.textContent = m.transfer;
        return true;
      }, () => { localPhase = true; });
      if (!active() || !confirmedGeneration) return;
      const choice = await askChoice(m.choose, [m.copy, m.replace]);
      if (choice === null || !active()) return;
      const password = vault.kind === 'encrypted' ? await passwordDialog(m.password, m.cancel) : '';
      if (password === null || !active()) return;
      if (choice === 0) {
        const name = await askText(m.copyName, `${incoming.name} copy`);
        if (!name || !active()) return;
        await manager.restore(new File([new Uint8Array(incoming.bytes)], incoming.filename), name, password);
        if (active()) await tell(m.copied);
      } else {
        const name = await askText(m.oldName, `${vault.name} copy`);
        if (!name || !active()) return;
        const result = await preserveAndReplace(vault, manager, confirmedGeneration, new Blob([new Uint8Array(incoming.bytes)]), password, name, active);
        if (active() && result !== 'cancelled') await tell(result === 'saved' ? m.saved : m.conflict);
      }
    }
  } catch {
    if (active()) await tell(m.failed);
  } finally {
    if (timer) clearInterval(timer);
    stopFallback?.(); stop();
    if (dialog?.open) dialog.close();
    dialog?.remove(); running = false;
  }
}
