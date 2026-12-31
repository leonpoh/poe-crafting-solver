// Which items can have the modifier a search means, for the note under a search that finds nothing on this base
// (NothingFound.tsx) and for the owner's list of failed searches (failedText.ts). Read from every pool of every
// base: what an orb rolls, desecration, essences, the Altered Collarbone, Bloodvials and what a socketed rune adds.
import { TABLET_CATEGORY, type ItemBase, type PatchData, type Pool } from '../../packages/engine/src/types.ts';
import { searchAnyLanguage } from './searchLang.ts';

export interface Where {
  /** The plainest modifier found: the shortest wording, as "movement speed" is the boots' own. */
  readonly text: string;
  /** The kinds of item that can have it (`ItemBase.category`), sorted; gear before tablets when both match. */
  readonly kinds: readonly string[];
}

const idsOf = (p: Pool | undefined): readonly string[] => (p ? [...p.prefixes, ...p.suffixes] : []);

/** Text → the categories whose bases can have it, once per loaded data. */
const kept = new WeakMap<PatchData, ReadonlyMap<string, ReadonlySet<string>>>();
function kindsByText(data: PatchData): ReadonlyMap<string, ReadonlySet<string>> {
  const known = kept.get(data);
  if (known) return known;
  const out = new Map<string, Set<string>>();
  for (const b of data.bases.values()) {
    const { normal, desecrated, essence, altered, bloodforged, rune } = b.pools;
    const pools = [normal, desecrated, essence, altered, ...Object.values(bloodforged ?? {}), ...Object.values(rune ?? {})];
    for (const id of pools.flatMap(idsOf)) {
      const text = data.mods.get(id)?.text;
      if (text) out.set(text, (out.get(text) ?? new Set()).add(b.category));
    }
  }
  kept.set(data, out);
  return out;
}

const shortest = (texts: readonly string[]): string | undefined => [...texts].sort((a, b) => a.length - b.length)[0];

/** Where the modifier `search` means can go, or undefined when no item has one like it. `also`: a line's wording in the page's language. */
export function whereMods(data: PatchData, search: string, also?: (text: string) => string | undefined): Where | undefined {
  const by = kindsByText(data);
  const found = [...searchAnyLanguage([...by.keys()], search, also)];
  const onGear = found.filter((t) => [...by.get(t)!].some((k) => k !== TABLET_CATEGORY));
  const text = shortest(onGear.length > 0 ? onGear : found);
  return text === undefined ? undefined : { text, kinds: [...by.get(text)!].sort() };
}

/** The rune that lets this base have the modifier `text`, by id, when only a socketed rune does. */
export function runeFor(base: ItemBase | undefined, data: PatchData, text: string): string | undefined {
  return Object.entries(base?.pools.rune ?? {}).find(([, p]) => idsOf(p).some((id) => data.mods.get(id)?.text === text))?.[0];
}
