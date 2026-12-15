/** DEVSYNC-014: private, bounded exchange with explicit recipient consent. */
import { describe, expect, it } from 'vitest';
import { pairedVaultWire, vaultSessionSecret, type WireRoom } from '../src/devsync/paired-vault-wire';

function rooms(): [WireRoom, WireRoom, string[]] {
  const callbacks: (((message: string, peer: string) => void) | undefined)[] = [];
  const wire: string[] = [];
  const room = (id: number): WireRoom => ({
    makeAction: () => [
      async (message, target) => {
        expect(target).toBe(id === 0 ? 'receiver' : 'sender');
        wire.push(message);
        queueMicrotask(() => callbacks[1 - id]?.(message, id === 0 ? 'sender' : 'receiver'));
      },
      (callback) => { callbacks[id] = callback; },
    ],
  });
  return [room(0), room(1), wire];
}
const secret = 'a'.repeat(43);
describe('DEVSYNC-014: targeted vault transfer', () => {
  it('derives different session keys for different pairings with the same code', async () => {
    expect(await vaultSessionSecret('a'.repeat(32), secret, 'one', 'two')).not.toBe(await vaultSessionSecret('b'.repeat(32), secret, 'one', 'two'));
    expect(await vaultSessionSecret('a'.repeat(32), secret, 'one', 'two')).toBe(await vaultSessionSecret('a'.repeat(32), secret, 'two', 'one'));
    expect(await vaultSessionSecret('a'.repeat(32), secret, 'one', 'two')).not.toBe(await vaultSessionSecret('a'.repeat(32), secret, 'one', 'three'));
  });
  it('requires receiver approval, encrypts each bounded chunk, and reassembles bytes', async () => {
    const [a, b, messages] = rooms();
    const sender = await pairedVaultWire(a, secret, 'receiver');
    const receiver = await pairedVaultWire(b, secret, 'sender');
    const bytes = new Uint8Array(new TextEncoder().encode('private-marker-'.repeat(1200)));
    let approved = false;
    const receive = receiver.receive(async (offer) => {
      expect(offer.name).toBe('Example');
      approved = true;
      return true;
    });
    await sender.send({ name:'Example', filename:'Example.kdbx', kind:'encrypted', bytes });
    const result = await receive;
    expect(approved).toBe(true);
    expect(result.bytes).toEqual(bytes);
    expect(messages.join('')).not.toContain('private-marker');
    expect(messages.every(message => message.length < 16_000)).toBe(true);
    sender.close(); receiver.close();
  });
  it('does not send contents when the recipient refuses', async () => {
    const [a,b,messages] = rooms();
    const sender = await pairedVaultWire(a,secret,'receiver');
    const receiver = await pairedVaultWire(b,secret,'sender');
    const refused = expect(receiver.receive(async () => false)).rejects.toThrow();
    await expect(sender.send({name:'Example',filename:'a.kdbx',kind:'encrypted',bytes:new Uint8Array([1,2,3])})).rejects.toThrow();
    await refused;
    expect(messages.length).toBe(3);
    sender.close(); receiver.close();
  });
  it('rejects an oversized backup before sending anything', async () => {
    const [a,,messages] = rooms();
    const sender = await pairedVaultWire(a,secret,'receiver');
    await expect(sender.send({name:'x',filename:'x.kdbx',kind:'encrypted',bytes:new Uint8Array(16*1024*1024+1)})).rejects.toThrow();
    expect(messages).toEqual([]);
    sender.close();
  });
  it('sends no content when the session is revoked while consent is pending', async () => {
    const [a,b,messages] = rooms();
    const sender = await pairedVaultWire(a,secret,'receiver');
    const receiver = await pairedVaultWire(b,secret,'sender');
    let approve!: (value: boolean) => void;
    let reached!: () => void;
    const asked = new Promise<void>(resolve => { reached = resolve; });
    const receive = receiver.receive(async () => { reached(); return await new Promise<boolean>(resolve => { approve = resolve; }); });
    const send = sender.send({name:'x',filename:'x.kdbx',kind:'encrypted',bytes:new Uint8Array([1,2,3])});
    const sendRejected = expect(send).rejects.toThrow();
    const receiveRejected = expect(receive).rejects.toThrow();
    await asked;
    sender.close(); receiver.close(); approve(true);
    await Promise.all([sendRejected, receiveRejected]);
    expect(messages.length).toBe(2); // ready and offer, without a content frame
  });
  it('keeps verified bytes if the sender disconnects before the receipt acknowledgement', async () => {
    const [a,b] = rooms();
    let disconnected = false;
    const flaky: WireRoom = { makeAction: (name) => {
      const [send, on] = b.makeAction(name);
      return [async (message, target) => { if (disconnected) throw Error('offline'); await send(message, target); }, on];
    } };
    const sender = await pairedVaultWire(a,secret,'receiver');
    const receiver = await pairedVaultWire(flaky,secret,'sender');
    const receive = receiver.receive(async () => true, () => { disconnected = true; });
    const sent = expect(sender.send({name:'x',filename:'x.kdbx',kind:'encrypted',bytes:new Uint8Array([1,2,3])})).rejects.toThrow();
    expect((await receive).bytes).toEqual(new Uint8Array([1,2,3]));
    sender.close(); receiver.close();
    await sent;
  });
});
