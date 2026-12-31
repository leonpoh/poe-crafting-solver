// Finding a base the way a player names it: by the game's own base name ("Bladed Shoes"), or by the kind
// of item ("boots", "evasion"). The planner works per base family (Boots_dex_int); each family lists the
// game bases it covers, so a name can lead to its family.
import type { PatchData } from '../../packages/engine/src/types.ts';
import { currentText } from '../lib/gameText.ts';
import { plainBase } from '../lib/plainBase.ts';

export interface BaseHit {
  /** The family the planner uses. */
  readonly id: string;
  /** The game base the player picked, shown on the item cards. */
  readonly name: string;
  /** What kind of item it is, said in words ("Boots · Evasion + Energy Shield"). */
  readonly kind: string;
}

/**
 * Every game base whose name contains the query, then families whose description does, at most `limit`.
 * A name that starts with the query comes first. A game base two families share (a wand under its plain
 * and its spell-element row) is listed once per family, with each family's description beside it.
 */
export function searchBases(
  data: PatchData, families: readonly { id: string }[], kindOf: (id: string) => string, query: string, limit = 12,
): BaseHit[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, ' ');
  if (q.length < 2) return [];
  const starts: BaseHit[] = [];
  const within: BaseHit[] = [];
  const byKind: BaseHit[] = [];
  for (const { id } of families) {
    const kind = kindOf(id);
    const names = data.bases.get(id)?.bases ?? [];
    let named = false;
    for (const name of names) {
      const n = name.toLowerCase();
      // The game's name in the page's language matches too (gameText), beside the English one.
      const l = currentText().name(name)?.toLowerCase();
      if (n.startsWith(q) || l?.startsWith(q)) { starts.push({ id, name, kind }); named = true; }
      else if (n.includes(q) || l?.includes(q)) { within.push({ id, name, kind }); named = true; }
    }
    if (!named && kind.toLowerCase().includes(q)) {
      const plain = plainBase(names) ?? names[0];
      if (plain) byKind.push({ id, name: plain, kind });
    }
  }
  const byName = (a: BaseHit, b: BaseHit): number => a.name.localeCompare(b.name) || a.kind.localeCompare(b.kind);
  return [...starts.sort(byName), ...within.sort(byName), ...byKind.sort(byName)].slice(0, limit);
}
