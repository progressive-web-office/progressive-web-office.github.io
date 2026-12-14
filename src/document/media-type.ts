const AUDIO: Record<string, string> = { mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', flac: 'audio/flac' };
const VIDEO: Record<string, string> = { webm: 'video/webm', mp4: 'video/mp4', mov: 'video/quicktime' };

/** Supported playback types, by the file part of a wiki reference. */
export function mediaType(ref: string): string | undefined {
  const ext = /\.([a-z0-9]+)$/i.exec(ref.split('#', 1)[0]!)?.[1]?.toLowerCase();
  if (!ext) return undefined;
  if (Object.hasOwn(AUDIO, ext)) return AUDIO[ext];
  if (Object.hasOwn(VIDEO, ext)) return VIDEO[ext];
  return undefined;
}

export function isMediaInclusion(href?: string): boolean {
  return !!href?.startsWith('wiki:!') && !!mediaType(href.slice(6));
}
