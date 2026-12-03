/** ATLAS-013, ATLAS-014: members of each group and their latest modification years. */
type Role = 'core' | 'connector' | 'peripheral';
interface Member {
  id: string;
  centrality: number;
  role: Role;
}

export function groupOverview(
  groups: readonly { id: number; name: string; members: readonly string[] }[],
  notes: ReadonlyMap<string, Pick<Member, 'centrality' | 'role'>>,
  dates: ReadonlyMap<string, number | undefined>
) {
  return groups.map(({ id, name, members: ids }) => {
    const counts = new Map<number, number>();
    const members: Member[] = [];
    let undated = 0;
    for (const path of ids) {
      const note = notes.get(path);
      if (!note) continue;
      members.push({ id: path, centrality: note.centrality, role: note.role });
      const year = new Date(dates.get(path) ?? NaN).getUTCFullYear();
      if (Number.isFinite(year)) counts.set(year, (counts.get(year) ?? 0) + 1);
      else undated++;
    }
    members.sort((a, b) => b.centrality - a.centrality);
    const years = [...counts].sort(([a], [b]) => a - b);
    return { id, name, members, years, undated };
  });
}
