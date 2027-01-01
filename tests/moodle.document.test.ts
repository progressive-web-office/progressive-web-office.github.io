import { describe, expect, it } from 'vitest';
import { MoodleDocument, type MoodleDocumentAdapter, type MoodleReference, type MoodleSnapshot } from '../src/moodle/document';
import { readMarkdown } from '../src/document/markdown-reader';
import { writeMarkdown } from '../src/document/markdown-writer';
import { MoodleProtocolAdapter, MoodleProtocolError, type MoodleRequest } from '../src/moodle/protocol';

/** Fake private store, with opaque revisions and atomic conditional updates. */
class FakeStore implements MoodleDocumentAdapter {
  private readonly files = new Map<string, MoodleSnapshot>();
  private serial = 0;
  async create(name: string, content: string): Promise<MoodleReference> {
    const snapshot = { id: `id-${++this.serial}`, revision: `revision-${this.serial}`, name, content };
    this.files.set(snapshot.id, { ...snapshot });
    return { id: snapshot.id, name: snapshot.name, revision: snapshot.revision };
  }
  async read(id: string): Promise<MoodleSnapshot> {
    const snapshot = this.files.get(id);
    if (!snapshot) throw new Error('not found');
    return { ...snapshot };
  }
  async update(id: string, revision: string, content: string): Promise<MoodleReference> {
    const current = this.files.get(id);
    if (!current) throw new Error('not found');
    if (revision !== current.revision) throw new Error('conflict');
    const snapshot = { id, name: current.name, revision: `revision-${++this.serial}`, content };
    this.files.set(id, { ...snapshot });
    return { id: snapshot.id, name: snapshot.name, revision: snapshot.revision };
  }
}

describe('TEACH-008 private Moodle Markdown adapter contract', () => {
  it('creates, reopens and conditionally updates UTF-8 content', async () => {
    const store = new FakeStore();
    const first = await MoodleDocument.create(store, 'energie.md', '# Énergie\n\nValeur : 2,5.\n');
    const reopened = await MoodleDocument.open(store, first.id);
    expect(reopened.content).toBe(first.content);
    const originalRevision = reopened.revision;
    reopened.edit('# Énergie\n\nValeur : 3,5.\n');
    expect(reopened.dirty).toBe(true);
    await reopened.save();
    expect(reopened.revision).not.toBe(originalRevision);
    expect(reopened.dirty).toBe(false);
    expect((await store.read(first.id)).content).toBe(reopened.content);
  });

  it('rejects a snapshot for a different document even with a custom adapter', async () => {
    const store = new FakeStore();
    const other = await store.create('other.md', 'Another document');
    const read = store.read.bind(store);
    store.read = () => read(other.id);
    await expect(MoodleDocument.open(store, 'requested-id')).rejects.toThrow(/invalid/i);
  });

  it('keeps the previous revision and edits if an update returns a stale acknowledgement', async () => {
    const store = new FakeStore();
    const doc = await MoodleDocument.create(store, 'test.md', 'First version');
    const before = doc.revision;
    store.update = async (id, revision) => ({ id, revision, name: doc.name });
    doc.edit('Next version');
    await expect(doc.save()).rejects.toThrow(/invalid/i);
    expect(doc.revision).toBe(before);
    expect(doc.dirty).toBe(true);
    expect(doc.content).toBe('Next version');
  });

  it('keeps unsaved local edits and the last known revision on conflict', async () => {
    const store = new FakeStore();
    const a = await MoodleDocument.create(store, 'test.md', 'Original');
    const b = await MoodleDocument.open(store, a.id);
    a.edit('Version A');
    await a.save();
    const oldRevision = b.revision;
    b.edit('Version B');
    await expect(b.save()).rejects.toThrow('conflict');
    expect(b.content).toBe('Version B');
    expect(b.revision).toBe(oldRevision);
    expect(b.dirty).toBe(true);
    expect((await store.read(a.id)).content).toBe('Version A');
  });

  it('keeps edits made while an update is in flight', async () => {
    const store = new FakeStore();
    const document = await MoodleDocument.create(store, 'test.md', 'Original');
    document.edit('First edit');
    const saving = document.save();
    document.edit('Later edit');
    await saving;
    expect(document.content).toBe('Later edit');
    expect(document.dirty).toBe(true);
    expect((await store.read(document.id)).content).toBe('First edit');
  });

  it('prevents overlapping saves and retains changes when a write fails', async () => {
    const store = new FakeStore();
    const document = await MoodleDocument.create(store, 'test.md', 'Original');
    document.edit('Changed');
    const save = document.save();
    await expect(document.save()).rejects.toThrow('already in progress');
    await save;
    document.edit('Offline edit');
    store.update = async () => { throw new Error('network'); };
    const revision = document.revision;
    await expect(document.save()).rejects.toThrow('network');
    expect(document.content).toBe('Offline edit');
    expect(document.revision).toBe(revision);
    expect(document.dirty).toBe(true);
  });

  it('keeps Markdown text and structure despite serialisation normalisation', () => {
    const original = 'Énergie\n=======\n\n* Soleil\n* Vent\n';
    const first = readMarkdown(original);
    const serialised = writeMarkdown(first);
    const reopened = readMarkdown(serialised);
    expect(reopened.blocks).toEqual(first.blocks);
    expect(serialised).toContain('Énergie');
    expect(serialised).toBe('# Énergie\n\n- Soleil\n- Vent\n');
    expect(serialised).not.toBe(original);
  });
});

describe('TEACH-008 simulated Moodle protocol', () => {
  it('uses context then sends create, read and conditional update to the injected transport', async () => {
    const calls: Array<{ action: string; body: Record<string, string> }> = [];
    const id = 'a'.repeat(32);
    let revision = '1'.repeat(32);
    let content = '';
    const request: MoodleRequest = async (action, body) => {
      calls.push({ action, body });
      if (action === 'context') return { status: 200, body: { sesskey: 'synthetic-key' } };
      if (body.sesskey !== 'synthetic-key') return { status: 403, body: {} };
      if (action === 'create') { content = body.content!; return { status: 200, body: { id, revision, name: body.name } }; }
      if (action === 'read') return { status: 200, body: { id, revision, name: 'test.md', content } };
      if (body.revision !== revision) return { status: 409, body: {} };
      content = body.content!;
      revision = '2'.repeat(32);
      return { status: 200, body: { id, revision, name: 'test.md' } };
    };
    const adapter = new MoodleProtocolAdapter(request);
    const document = await MoodleDocument.create(adapter, 'test.md', 'Énergie\r\n');
    expect((await MoodleDocument.open(adapter, id)).content).toBe('Énergie\r\n');
    document.edit('Vent\r\n');
    await document.save();
    expect(document.revision).toBe('2'.repeat(32));
    expect(content).toBe('Vent\r\n');
    expect(calls.map((call) => call.action)).toEqual(['context', 'create', 'context', 'read', 'context', 'update']);
    expect(calls[5]!.body).toEqual({ sesskey: 'synthetic-key', id, revision: '1'.repeat(32), content: 'Vent\r\n' });
  });

  it('reports server status without leaking the session key or altering local edits', async () => {
    const id = 'a'.repeat(32);
    const request: MoodleRequest = async (action) => action === 'context'
      ? { status: 200, body: { sesskey: 'synthetic-secret' } }
      : action === 'read'
        ? { status: 200, body: { id, name: 'test.md', revision: '1'.repeat(32), content: 'Original' } }
        : { status: 409, body: { message: 'synthetic-secret' } };
    const document = await MoodleDocument.open(new MoodleProtocolAdapter(request), id);
    document.edit('Local edit');
    const error = await document.save().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MoodleProtocolError);
    expect((error as MoodleProtocolError).status).toBe(409);
    expect(String(error)).not.toContain('synthetic-secret');
    expect(document.content).toBe('Local edit');
    expect(document.dirty).toBe(true);
  });

  it('does not retry a create when its response is lost', async () => {
    let creates = 0;
    const adapter = new MoodleProtocolAdapter(async (action) => {
      if (action === 'context') return { status: 200, body: { sesskey: 'synthetic-key' } };
      creates++;
      throw new Error('response lost');
    });
    await expect(MoodleDocument.create(adapter, 'test.md', 'Text')).rejects.toThrow('remote state may be unknown');
    expect(creates).toBe(1);
  });

  it('does not retry a lost update and keeps the local document dirty', async () => {
    const id = 'a'.repeat(32);
    let updates = 0;
    const adapter = new MoodleProtocolAdapter(async (action) => {
      if (action === 'context') return { status: 200, body: { sesskey: 'synthetic-key' } };
      if (action === 'read') return { status: 200, body: { id, revision: '1'.repeat(32), name: 'test.md', content: 'Old' } };
      updates++;
      throw new Error('response lost');
    });
    const document = await MoodleDocument.open(adapter, id);
    document.edit('Local edit');
    await expect(document.save()).rejects.toThrow('remote state may be unknown');
    expect(updates).toBe(1);
    expect(document.content).toBe('Local edit');
    expect(document.revision).toBe('1'.repeat(32));
    expect(document.dirty).toBe(true);
  });
});
