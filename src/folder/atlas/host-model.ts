/**
 * EMBED-014: the model of the meaning of the notes, got by the host
 * application (it asks the user, downloads and checks it) and read from it,
 * rather than downloaded by PWO. The component checks every file again by its
 * SHA-256 before it keeps it.
 */
import type { StorageModelFile } from '../../fs';

/** The largest piece read at once (the host takes up to 64 MiB). */
export const HOST_MODEL_CHUNK = 16 * 1024 * 1024;

/** The model of Semantic Atlas the host knows, by the id of PWO's model. */
export const HOST_MODEL_IDS: Record<string, string> = { 'granite-r2-q8_0': 'granite-r2-q8_0-v1' };

export function hostModelSource(files: readonly StorageModelFile[], read: (sha256: string, start: number, end: number) => Promise<Uint8Array>, chunk = HOST_MODEL_CHUNK) {
  return {
    type: 'parts' as const,
    manifest: { files },
    read: async (name: string): Promise<Uint8Array> => {
      const file = files.find((f) => f.name === name);
      if (!file) throw new Error(`The application did not give ${name}.`);
      const out = new Uint8Array(file.size);
      for (let start = 0; start < file.size; start += chunk) {
        const end = Math.min(file.size, start + chunk);
        const piece = await read(file.sha256, start, end);
        if (piece.length !== end - start) throw new Error(`The application gave a wrong piece of ${name}.`);
        out.set(piece, start);
      }
      return out;
    },
  };
}
