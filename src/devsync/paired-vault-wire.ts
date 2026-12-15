/** DEVSYNC-014: one explicitly approved backup over a private ephemeral room. */
export interface WireRoom {
  makeAction(name: string): [(data: string, peer: string) => Promise<unknown>, (callback: (data: string, peer: string) => void) => void];
}
export interface VaultOffer {
  name: string;
  filename: string;
  kind: 'clear' | 'encrypted';
  size: number;
}
export interface VaultPayload extends Omit<VaultOffer, 'size'> { bytes: Uint8Array }
interface Frame { type: string; id: string; [key: string]: unknown }

const MAX_BYTES = 16 * 1024 * 1024;
const CHUNK = 6000;
const WAIT_MS = 60_000;
const encoder = new TextEncoder();
const text = new TextDecoder();
const encode = (bytes: Uint8Array): string => {
  let value = '';
  for (let i = 0; i < bytes.length; i += 0x8000) value += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(value);
};
const decode = (value: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
const hash = async (data: Uint8Array): Promise<string> => encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(data))));
/** Bind the one-use code to the existing device pairing without persisting a key. */
export async function vaultSessionSecret(pairingSecret: string, codeSecret: string, localDevice: string, remoteDevice: string): Promise<string> {
  if (!/^[\w-]{24,128}$/.test(pairingSecret) || !/^[\w-]{40,128}$/.test(codeSecret) ||
      !/^[\w-]{1,64}$/.test(localDevice) || !/^[\w-]{1,64}$/.test(remoteDevice) || localDevice === remoteDevice) throw Error('invalid session');
  const key = await crypto.subtle.importKey('raw', encoder.encode(pairingSecret), 'HKDF', false, ['deriveBits']);
  const devices = [localDevice, remoteDevice].sort().join('|');
  const bits = await crypto.subtle.deriveBits({ name:'HKDF', hash:'SHA-256', salt:encoder.encode(codeSecret), info:encoder.encode(`ardoisix paired vault v1|${devices}`) }, key, 256);
  return encode(new Uint8Array(bits)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const validOffer = (value: Frame): value is Frame & VaultOffer =>
  typeof value.name === 'string' && value.name.length > 0 && value.name.length <= 100 &&
  typeof value.filename === 'string' && value.filename.length > 0 && value.filename.length <= 255 &&
  (value.kind === 'clear' || value.kind === 'encrypted') &&
  (value.kind === 'encrypted' ? value.filename.toLowerCase().endsWith('.kdbx') : value.filename.toLowerCase().endsWith('.ardoisix.json')) &&
  Number.isSafeInteger(value.size) && (value.size as number) >= 0 && (value.size as number) <= MAX_BYTES &&
  typeof value.digest === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(value.digest);

/** Messages carry their own authenticated encryption, including on relay fallback. */
export async function pairedVaultWire(room: WireRoom, secret: string, peer: string): Promise<{
  send(payload: VaultPayload): Promise<void>;
  receive(approve: (offer: VaultOffer) => Promise<boolean>, onVerified?: () => void): Promise<VaultPayload>;
  close(): void;
}> {
  if (!/^[\w-]{40,128}$/.test(secret) || !peer) throw Error('invalid session');
  const raw = await crypto.subtle.digest('SHA-256', encoder.encode(`ardoisix-vault-session:${secret}`));
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  const [sendAction, onAction] = room.makeAction('pv-wire');
  let closed = false;
  let queue: Frame[] = [];
  let wake: (() => void) | undefined;
  const seen = new Set<string>();
  const aborters = new Set<() => void>();
  let decrypting = 0;
  const whileOpen = <T>(pending: Promise<T>): Promise<T> => new Promise((resolve, reject) => {
    const abort = (): void => { aborters.delete(abort); reject(Error('cancelled')); };
    if (closed) { abort(); return; }
    aborters.add(abort);
    pending.then((value) => { aborters.delete(abort); resolve(value); }, (error: unknown) => { aborters.delete(abort); reject(error); });
  });
  const send = async (frame: Frame): Promise<void> => {
    if (closed) throw Error('cancelled');
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = await crypto.subtle.encrypt({ name:'AES-GCM', iv }, key, encoder.encode(JSON.stringify(frame)));
    if (closed) throw Error('cancelled');
    await whileOpen(sendAction(`${encode(iv)}.${encode(new Uint8Array(cipher))}`, peer));
    if (closed) throw Error('cancelled');
  };
  onAction((message, from) => {
    if (closed || from !== peer || typeof message !== 'string' || message.length > 15_000 || decrypting >= 4) return;
    const [iv, cipher, extra] = message.split('.');
    if (!iv || !cipher || extra || !/^[A-Za-z0-9+/]{16}$/.test(iv) || seen.has(iv)) return;
    decrypting++;
    void (async () => {
      try {
        const nonce = decode(iv);
        if (nonce.length !== 12) return;
        const plain = await crypto.subtle.decrypt({ name:'AES-GCM', iv:nonce }, key, decode(cipher));
        if (closed || seen.has(iv)) return;
        seen.add(iv);
        if (seen.size > 8192) seen.delete(seen.values().next().value!);
        const frame = JSON.parse(text.decode(plain)) as Frame;
        if (closed || !frame || typeof frame.type !== 'string' || typeof frame.id !== 'string' || frame.id.length > 64 || queue.length >= 32) return;
        queue.push(frame);
        wake?.();
      } catch { /* malformed, unauthenticated or from another session */ }
      finally { decrypting--; }
    })();
  });
  const next = async (matches: (frame: Frame) => boolean): Promise<Frame> => {
    const deadline = Date.now() + WAIT_MS;
    while (!closed) {
      const index = queue.findIndex(matches);
      if (index >= 0) return queue.splice(index, 1)[0]!;
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw Error('timeout');
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => { wake = undefined; resolve(); }, remaining);
        wake = () => { clearTimeout(timer); wake = undefined; resolve(); };
      });
    }
    throw Error('cancelled');
  };
  const of = (id: string, ...types: string[]) => (frame: Frame): boolean => frame.id === id && types.includes(frame.type);
  return {
    async send(payload) {
      if (!(payload.bytes instanceof Uint8Array) || payload.bytes.length > MAX_BYTES) throw Error('too large');
      const bytes = new Uint8Array(payload.bytes);
      const id = crypto.randomUUID();
      const offer: Frame = { type:'offer', id, name:payload.name, filename:payload.filename, kind:payload.kind, size:bytes.length, digest:await hash(bytes) };
      if (!validOffer(offer)) throw Error('invalid offer');
      await next((frame) => frame.type === 'ready');
      await send(offer);
      if ((await next(of(id, 'accept', 'refuse'))).type !== 'accept') throw Error('refused');
      for (let offset = 0, index = 0; offset < bytes.length; offset += CHUNK, index++) {
        await send({ type:'chunk', id, index, data:encode(bytes.subarray(offset, offset + CHUNK)) });
        const ack = await next(of(id, 'ack', 'refuse'));
        if (ack.type !== 'ack' || ack.index !== index) throw Error('bad acknowledgement');
      }
      await send({ type:'end', id });
      if ((await next(of(id, 'done', 'refuse'))).type !== 'done') throw Error('refused');
    },
    async receive(approve, onVerified) {
      const announce = (): void => { void send({ type:'ready', id:'ready' }).catch(() => undefined); };
      announce();
      const timer = setInterval(announce, 2000);
      let offer: Frame;
      try { offer = await next((frame) => frame.type === 'offer'); }
      finally { clearInterval(timer); }
      if (!validOffer(offer)) throw Error('invalid offer');
      const { id, name, filename, kind, size } = offer;
      if (!await approve({ name, filename, kind, size })) {
        await send({ type:'refuse', id });
        throw Error('refused');
      }
      if (closed) throw Error('cancelled');
      await send({ type:'accept', id });
      const bytes = new Uint8Array(size);
      let offset = 0, index = 0;
      while (offset < size) {
        const chunk = await next(of(id, 'chunk'));
        if (chunk.index !== index || typeof chunk.data !== 'string' || chunk.data.length > 8000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(chunk.data)) throw Error('invalid chunk');
        const decoded = decode(chunk.data);
        const expected = Math.min(CHUNK, size - offset);
        if (decoded.length !== expected) throw Error('invalid chunk');
        bytes.set(decoded, offset); offset += decoded.length;
        await send({ type:'ack', id, index }); index++;
      }
      await next(of(id, 'end'));
      if (await hash(bytes) !== offer.digest || closed) throw Error('invalid digest');
      onVerified?.();
      // The receiver may still store verified bytes if the connection ends here.
      void send({ type:'done', id }).catch(() => undefined);
      return { name, filename, kind, bytes };
    },
    close() { closed = true; queue = []; wake?.(); for (const abort of [...aborters]) abort(); },
  };
}
