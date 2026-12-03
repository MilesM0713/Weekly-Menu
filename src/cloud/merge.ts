import { tables } from "../lib/backup";
import type { Manifest } from "./sync";
function canonical(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(canonical);
  if (x && typeof x === "object")
    return Object.fromEntries(
      Object.entries(x)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, canonical(v)]),
    );
  return x;
}
export function mergeSnapshots(
  base: Manifest,
  mine: Manifest,
  theirs: Manifest,
): Manifest {
  const result = { ...theirs };
  const same = (a: unknown, b: unknown) =>
    JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
  for (const table of tables) {
    const map = (doc: Manifest) =>
      new Map<string, { id: string }>(
        (doc[table] ?? []).map((row) => [row.id, row]),
      );
    const a = map(base),
      b = map(mine),
      c = map(theirs),
      rows = [];
    for (const id of new Set([...a.keys(), ...b.keys(), ...c.keys()])) {
      const before = a.get(id),
        left = b.get(id),
        right = c.get(id);
      let chosen;
      if (same(before, left) || same(left, right)) chosen = right;
      else if (same(before, right)) chosen = left;
      else throw Error("两台设备修改了同一条数据，请先备份，再解决同步冲突");
      if (chosen) rows.push(chosen);
    }
    Object.assign(result, { [table]: rows });
  }
  return result;
}
