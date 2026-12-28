/** Experimental read-only Moodle activity transport (TEACH-009).
 * Returns untrusted bytes only; callers must validate the archive before opening it.
 */
const ENDPOINT = '/mod/pwolive/api.php';
const MAX_JSON = 12_000_000;
const MAX_PACKAGE = 8_388_608;
type Request = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

async function boundedJson(response: Response): Promise<unknown> {
  const declared = response.headers.get('content-length');
  if (declared !== null && Number(declared) > MAX_JSON) throw new Error('Moodle response exceeds size limit');
  if (!response.body) throw new Error('Missing Moodle response');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_JSON) { await reader.cancel(); throw new Error('Moodle response exceeds size limit'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { throw new Error('Invalid Moodle response'); }
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid Moodle response');
  return value as Record<string, unknown>;
}

export async function readActivityPackage(cmid: number, request: Request): Promise<{ revision: string; bytes: Uint8Array }> {
  if (!Number.isSafeInteger(cmid) || cmid < 1) throw new Error('Invalid Moodle activity');
  const post = async (body: Record<string, string | number>): Promise<Record<string, unknown>> => {
    let response: Response;
    try {
      response = await request(ENDPOINT, { method: 'POST', credentials: 'same-origin', redirect: 'error', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    } catch { throw new Error('Moodle request failed'); }
    if (!response.ok) throw new Error(`Moodle request failed (${response.status})`);
    return object(await boundedJson(response));
  };
  const context = await post({ action: 'context', cmid });
  if (typeof context.sesskey !== 'string' || !context.sesskey || typeof context.canPublish !== 'boolean') throw new Error('Invalid Moodle context');
  const result = await post({ action: 'read', cmid, sesskey: context.sesskey });
  if (typeof result.revision !== 'string' || !/^[0-9a-f]{32}$/.test(result.revision) ||
      typeof result.content !== 'string' || result.content.length > Math.ceil(MAX_PACKAGE / 3) * 4 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(result.content)) throw new Error('Invalid Moodle document response');
  let binary: string;
  try { binary = atob(result.content); } catch { throw new Error('Invalid Moodle document response'); }
  if (binary.length > MAX_PACKAGE) throw new Error('Moodle package exceeds size limit');
  return { revision: result.revision, bytes: Uint8Array.from(binary, (c) => c.charCodeAt(0)) };
}
