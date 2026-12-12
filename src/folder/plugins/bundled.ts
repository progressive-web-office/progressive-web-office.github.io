/** The trusted bundled contribution uses PWO's folder adapter and model consent. */
import type { ReviewHost } from '../atlas/review';
import type { FolderAtlas } from '../atlas/service';
import type { notesGraphData } from '../graph';
import { ATLAS_ID, atlasEnabled } from './registry';

export const bundledAtlas = {
  id: ATLAS_ID,
  enabled: atlasEnabled,
  async open(
    host: HTMLElement,
    atlas: FolderAtlas,
    current: string | undefined,
    data: ReturnType<typeof notesGraphData>,
    links: readonly { from: string; to: string }[],
    review: ReviewHost,
    tags: (id: string) => readonly string[],
    /** EMBED-019: the graph with the inserted files too, when the user shows them. */
    withFiles?: () => Promise<ReturnType<typeof notesGraphData>>
  ) {
    if (!atlasEnabled()) return null;
    const { atlasWindow } = await import('../atlas/window');
    const degree = new Map<string, number>();
    for (const link of links) for (const id of [link.from, link.to]) degree.set(id, (degree.get(id) ?? 0) + 1);
    return atlasWindow(host, atlas, {
      ...(current ? { current } : {}),
      relations: data,
      review,
      tags,
      linkCount: (id) => degree.get(id) ?? 0,
      ...(withFiles ? { withFiles } : {}),
    });
  },
};
