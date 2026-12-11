import { describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { CollabSession } from '@scelles/collab';
import { askUntilReady, CollabBinding } from '../src/collab/binding';
import { applyDocumentParts, documentParts, parse, partsWorkbook, stringify, workbookParts, type CollabAdapter, type CollabParts } from '../src/collab/parts';
import { setCell, type Workbook } from '../src/sheet/model';
import { emptyDocument, type Block } from '../src/document/model';

const para = (text: string): Block => ({ type: 'paragraph', style: 'normal', runs: [{ text }] });

/** Two Yjs documents wired together, like two peers; `hold()` delays delivery until `flush()`. */
function linked(): [Y.Doc, Y.Doc, { hold(): void; flush(): void }] {
  const a = new Y.Doc();
  const b = new Y.Doc();
  let held: (() => void)[] | null = null;
  const send = (to: Y.Doc) => (u: Uint8Array, origin: unknown) => {
    if (origin === 'net') return;
    const deliver = () => Y.applyUpdate(to, u, 'net');
    if (held) held.push(deliver);
    else deliver();
  };
  a.on('update', send(b));
  b.on('update', send(a));
  return [a, b, { hold: () => (held = []), flush: () => { const q = held ?? []; held = null; q.forEach((f) => f()); } }];
}

class Fake implements CollabAdapter {
  writes = 0;
  constructor(public parts: CollabParts) {}
  read(): CollabParts {
    return structuredClone(this.parts);
  }
  write(parts: CollabParts): void {
    this.writes++;
    this.parts = structuredClone(parts);
  }
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('COLLAB-002 parts', () => {
  it('serialises bytes and maps with stable key order', () => {
    const value = { b: new Uint8Array([1, 2, 255]), a: new Map([[3, 40]]), u: undefined };
    expect(stringify(value)).toBe('{"a":{"$map":[[3,40]]},"b":{"$b64":"AQL/"}}');
    expect(parse(stringify(value))).toEqual({ a: new Map([[3, 40]]), b: new Uint8Array([1, 2, 255]) });
  });

  it('splits a workbook into sheets and cells, and back', () => {
    const wb: Workbook = { sheets: [{ name: 'A', cells: new Map(), colWidths: new Map([[0, 120]]) }, { name: 'B', cells: new Map() }] };
    setCell(wb.sheets[0]!, 'B2', { value: 3, formula: '1+2' });
    setCell(wb.sheets[1]!, 'A1', { value: 'x' });
    const parts = workbookParts(wb);
    expect(Object.keys(parts.keys).sort()).toEqual(['c:0:1,1', 'c:1:0,0', 's:0', 's:1']);
    expect(partsWorkbook(parts)).toEqual(wb);
  });

  it('splits a document into properties, images and blocks', () => {
    const doc = emptyDocument();
    doc.meta = { title: 'Notes' };
    doc.resources.set('img1', { data: new Uint8Array([9]), mediaType: 'image/png' });
    const parts = documentParts(doc, [para('one'), para('two')]);
    expect(parts.list).toHaveLength(2);
    const other = emptyDocument();
    expect(applyDocumentParts(other, parts)).toEqual([para('one'), para('two')]);
    expect(other.meta).toEqual({ title: 'Notes' });
    expect(other.resources.get('img1')!.data).toEqual(new Uint8Array([9]));
  });
});

describe('COLLAB-002 binding', () => {
  it('gives a joiner the shared content and never sends its empty document first', async () => {
    const [a, b] = linked();
    const owner = new Fake({ keys: { 'c:0:0,0': '1', 's:0': '{}' }, list: ['p1'] });
    new CollabBinding(a, owner, { initiator: true });
    const joiner = new Fake({ keys: { 's:0': '{"empty":true}' }, list: [] });
    const bound = new CollabBinding(b, joiner, { initiator: false });
    expect(bound.isReady).toBe(true);
    expect(joiner.parts).toEqual(owner.parts);
  });

  it('merges concurrent edits of different cells and paragraphs', async () => {
    const [a, b, net] = linked();
    const fa = new Fake({ keys: { x: '1', y: '1' }, list: ['p1', 'p2', 'p3'] });
    const ba = new CollabBinding(a, fa, { initiator: true });
    const fb = new Fake({ keys: {}, list: [] });
    const bb = new CollabBinding(b, fb, { initiator: false });
    await tick();
    // Two people edit at the same time, each before seeing the other's edit.
    fa.parts = { keys: { x: '2', y: '1' }, list: ['p1 edited', 'p2', 'p3'] };
    fb.parts = { keys: { x: '1', y: '3', z: 'new' }, list: ['p1', 'p2', 'p3', 'p4'] };
    net.hold();
    ba.push();
    bb.push();
    net.flush();
    await tick();
    const expected = { keys: { x: '2', y: '3', z: 'new' }, list: ['p1 edited', 'p2', 'p3', 'p4'] };
    expect(ba.shared()).toEqual(expected);
    expect(bb.shared()).toEqual(expected);
    expect(fa.parts).toEqual(expected);
    expect(fb.parts).toEqual(expected);
  });

  it('never reverts a remote edit that has not reached the editor yet', async () => {
    const [a, b] = linked();
    const fa = new Fake({ keys: { x: '1' }, list: ['p1', 'p2'] });
    const ba = new CollabBinding(a, fa, { initiator: true });
    const fb = new Fake({ keys: {}, list: [] });
    const bb = new CollabBinding(b, fb, { initiator: false });
    fa.parts = { keys: { x: '2' }, list: ['p0', 'p1', 'p2'] };
    ba.push(); // delivered at once; B's editor is refreshed only at the next microtask
    fb.parts = { keys: { x: '1', y: 'b' }, list: ['p1', 'p2', 'p3'] };
    bb.push();
    await tick();
    const expected = { keys: { x: '2', y: 'b' }, list: ['p0', 'p1', 'p2', 'p3'] };
    expect(ba.shared()).toEqual(expected);
    expect(fb.parts).toEqual(expected);
  });

  it('removes deleted parts and does not echo its own edits back to the editor', async () => {
    const [a] = linked();
    const fa = new Fake({ keys: { x: '1', y: '2' }, list: ['a', 'b', 'c'] });
    const ba = new CollabBinding(a, fa, { initiator: true });
    fa.parts = { keys: { x: '1' }, list: ['a', 'c'] };
    ba.push();
    await tick();
    expect(ba.shared()).toEqual({ keys: { x: '1' }, list: ['a', 'c'] });
    expect(fa.writes).toBe(0);
  });
});

describe('COLLAB-001 invitation links', async () => {
  const { collabUrl, decodeCollabLink, newCollabLink } = await import('../src/collab/link');
  it('round-trips the kind, room and secret, and rejects damaged links', () => {
    const link = newCollabLink('spreadsheet');
    const url = collabUrl('https://example.org/pwo/#old', link);
    expect(url).toMatch(/^https:\/\/example\.org\/pwo\/#collab=s\.[\w-]{12}\.[\w-]{24}$/);
    expect(decodeCollabLink(new URL(url).hash)).toEqual(link);
    expect(decodeCollabLink('#collab=x.abc.def')).toBeNull();
    expect(decodeCollabLink('#doc=v1')).toBeNull();
    expect(newCollabLink('document').secret).not.toBe(link.secret);
  });
});

describe('COLLAB-002 a joiner keeps asking for the document', () => {
  /** Two rooms joined together; `drop(ns)` loses the next message of that action, as a relay may. */
  function rooms() {
    type Fn = (data: never, peer: string) => void;
    interface Side {
      self: string;
      receivers: Map<string, Fn[]>;
      joins: ((id: string) => void)[];
      other: Side;
    }
    const make = (self: string): Side => ({ self, receivers: new Map(), joins: [], other: undefined as unknown as Side });
    const a = make('a');
    const b = make('b');
    a.other = b;
    b.other = a;
    const lost = new Set<string>();
    let met = false;
    const room = (r: Side) => ({
      makeAction: (ns: string) => [
        async (data: unknown) => {
          if (!met || lost.delete(ns)) return;
          queueMicrotask(() => r.other.receivers.get(ns)?.forEach((fn) => fn(data as never, r.self)));
        },
        (fn: Fn) => void r.receivers.set(ns, [...(r.receivers.get(ns) ?? []), fn]),
      ],
      onPeerJoin: (fn: (id: string) => void) => void r.joins.push(fn),
      onPeerLeave: () => undefined,
    });
    return {
      a: room(a) as never,
      b: room(b) as never,
      drop: (ns: string) => lost.add(ns),
      /** Bob sees Alice first, so his request is the first message. */
      meet: () => {
        met = true;
        b.joins.forEach((fn) => fn('a'));
        a.joins.forEach((fn) => fn('b'));
      },
    };
  }

  it('asks again while the document has not come, and stops once it has', async () => {
    vi.useFakeTimers();
    try {
      const net = rooms();
      const alice = new CollabSession(net.a, { siteId: 'a', identity: { name: 'A', color: '#000' } });
      const bob = new CollabSession(net.b, { siteId: 'b', identity: { name: 'B', color: '#000' } });
      const owner = new Fake({ keys: { 's:0': '{}', 'c:0:0,0': 'Pens' }, list: [] });
      new CollabBinding(alice.doc, owner, { initiator: true });
      const joiner = new Fake({ keys: {}, list: [] });
      const bound = new CollabBinding(bob.doc, joiner, { initiator: false });
      const asks = vi.spyOn(bob, 'handshake');
      const stop = askUntilReady(bound, bob, 2000);
      // Bob's request on meeting Alice is lost, and Alice's own request gets nothing from an empty Bob.
      net.drop('sync');
      net.meet();
      await vi.advanceTimersByTimeAsync(0);
      expect(bound.isReady).toBe(false);
      await vi.advanceTimersByTimeAsync(2000);
      expect(bound.isReady).toBe(true);
      expect(joiner.parts).toEqual(owner.parts);
      const count = asks.mock.calls.length;
      await vi.advanceTimersByTimeAsync(10_000);
      expect(asks.mock.calls.length).toBe(count);
      stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not ask while nobody is there', async () => {
    vi.useFakeTimers();
    try {
      const session = { peerCount: 0, handshake: vi.fn() };
      const bound = new CollabBinding(new Y.Doc(), new Fake({ keys: {}, list: [] }), { initiator: false });
      const stop = askUntilReady(bound, session, 2000);
      await vi.advanceTimersByTimeAsync(6000);
      expect(session.handshake).not.toHaveBeenCalled();
      session.peerCount = 1;
      await vi.advanceTimersByTimeAsync(2000);
      expect(session.handshake).toHaveBeenCalledTimes(1);
      stop();
      await vi.advanceTimersByTimeAsync(6000);
      expect(session.handshake).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
