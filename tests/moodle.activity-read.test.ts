import { describe, expect, it } from 'vitest';
import { readActivityPackage } from '../src/moodle/activity-read';

describe('TEACH-009 experimental Moodle activity read', () => {
  it('requests only context and read with same-origin credentials, preserving bytes and revision', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const request = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      calls.push({ url: String(input), init: init! });
      const body = JSON.parse(String(init!.body));
      return Response.json(body.action === 'context'
        ? { sesskey: 'fake-key', canPublish: true }
        : { revision: 'a'.repeat(32), content: btoa('\x00\xffPK') });
    };
    const result = await readActivityPackage(123, request);
    expect(result.revision).toBe('a'.repeat(32));
    expect(result.bytes).toEqual(Uint8Array.from([0, 255, 80, 75]));
    expect(calls.map((c) => JSON.parse(String(c.init.body)))).toEqual([
      { action: 'context', cmid: 123 },
      { action: 'read', cmid: 123, sesskey: 'fake-key' },
    ]);
    expect(calls.every((c) => c.url === '/mod/pwolive/api.php' && c.init.credentials === 'same-origin' && c.init.redirect === 'error')).toBe(true);
  });

  it('rejects invalid session, bad content and unsafe redirects without exposing secrets', async () => {
    await expect(readActivityPackage(0, async () => { throw new Error('must not fetch'); })).rejects.toThrow();
    await expect(readActivityPackage(1, async () => Response.json({ error: 'secret' }, { status: 403 }))).rejects.toThrow('403');
    let step = 0;
    await expect(readActivityPackage(1, async () => Response.json(++step === 1
      ? { sesskey: 'fake-key', canPublish: false }
      : { revision: 'a'.repeat(32), content: 'not base64!' }))).rejects.toThrow();
  });

  it('accepts 8 MiB but rejects one more decoded byte even with the same base64 length', async () => {
    // Both encodings have the same number of quartets. Only the padding differs.
    const prefix = 'AAAA'.repeat(Math.floor(8_388_608 / 3));
    const read = (suffix: string) => readActivityPackage(1, async (_, init) =>
      Response.json(JSON.parse(String(init?.body)).action === 'context'
        ? { sesskey: 'fake-key', canPublish: false }
        : { revision: 'a'.repeat(32), content: prefix + suffix }));
    const { bytes } = await read('AP8=');
    expect(bytes.length).toBe(8_388_608);
    expect(bytes.at(-1)).toBe(255);
    await expect(read('AP8A')).rejects.toThrow(/size limit/i);
  });

  it('rejects incomplete quartets, misplaced padding and whitespace', async () => {
    for (const content of ['AA', 'A===', 'AA=A', 'AA\nA']) {
      let step = 0;
      await expect(readActivityPackage(1, async () => Response.json(++step === 1
        ? { sesskey: 'fake-key', canPublish: false }
        : { revision: 'a'.repeat(32), content }))).rejects.toThrow(/invalid/i);
    }
  });

  it('rejects a response exceeding the JSON size limit', async () => {
    const huge = new Response('', { headers: { 'content-length': '12000001' } });
    await expect(readActivityPackage(1, async () => huge)).rejects.toThrow(/size/i);
  });
});
