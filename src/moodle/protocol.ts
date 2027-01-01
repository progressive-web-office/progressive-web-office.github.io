/** Experimental protocol adapter: the request function is supplied by the caller.
 * No endpoint, credentials, retry, or network transport is provided here.
 */
import type { MoodleDocumentAdapter, MoodleReference, MoodleSnapshot } from './document';

export type MoodleAction = 'context' | 'create' | 'read' | 'update';
export type MoodleRequest = (action: MoodleAction, body: Record<string, string>) => Promise<{ status: number; body: Record<string, unknown> }>;

export class MoodleProtocolError extends Error {
  constructor(readonly status: number) {
    super(`Moodle request failed (${status})`);
    this.name = 'MoodleProtocolError';
  }
}

export class MoodleProtocolAdapter implements MoodleDocumentAdapter {
  constructor(private readonly request: MoodleRequest) {}

  private async call(action: MoodleAction, body: Record<string, string>): Promise<Record<string, unknown>> {
    let response: Awaited<ReturnType<MoodleRequest>>;
    try { response = await this.request(action, body); }
    catch { throw new Error('Moodle transport failed; the remote state may be unknown'); }
    if (response.status < 200 || response.status >= 300) throw new MoodleProtocolError(response.status);
    return response.body;
  }

  private async perform(action: Exclude<MoodleAction, 'context'>, body: Record<string, string>): Promise<Record<string, unknown>> {
    const context = await this.call('context', {});
    if (typeof context.sesskey !== 'string' || !context.sesskey) throw new Error('Invalid Moodle context');
    return this.call(action, { ...body, sesskey: context.sesskey });
  }

  private reference(body: Record<string, unknown>): MoodleReference {
    if (typeof body.id !== 'string' || !/^[0-9a-f]{32}$/i.test(body.id) ||
        typeof body.revision !== 'string' || !/^[0-9a-f]{32}$/i.test(body.revision) ||
        typeof body.name !== 'string') throw new Error('Invalid Moodle document response');
    return { id: body.id, revision: body.revision, name: body.name };
  }

  async create(name: string, content: string): Promise<MoodleReference> {
    return this.reference(await this.perform('create', { name, content }));
  }

  async read(id: string): Promise<MoodleSnapshot> {
    const body = await this.perform('read', { id });
    const ref = this.reference(body);
    if (ref.id !== id || typeof body.content !== 'string') throw new Error('Invalid Moodle document response');
    return { ...ref, content: body.content };
  }

  async update(id: string, revision: string, content: string): Promise<MoodleReference> {
    return this.reference(await this.perform('update', { id, revision, content }));
  }
}
