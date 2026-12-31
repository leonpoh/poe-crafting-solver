// A plan solved with the okay mods averaged (src/lib/okayMods.ts), played out on REAL items: the dice are the game
// emulator's on the real pool, and the plan sees each item as its solve would.
import type { ItemState, Mod, PatchData, PlacedMod } from '../../packages/engine/src/types.ts';
import { GameEmulator, PROJECT_RULES } from '../../packages/optimizer/src/audit/gameEmulator.ts';
import type { ReplayEmulator } from '../../packages/optimizer/src/markovReplay.ts';
import type { Averaged } from '../lib/okayMods.ts';

/**
 * `essences`: the okay essence mods. The plan keeps the cheapest alone and sees an okay mod by its side only, so it may use an
 * Essence of Flames on an item whose okay mod is a rolled Fire Resistance, which the game refuses: a player then uses
 * another okay one, and the plan counts that as its own.
 */
export function onRealItems(data: PatchData, a: Averaged, start: ItemState, essences: readonly string[] = []): { readonly emulator: ReplayEmulator; readonly realOf: (seen: ItemState) => ItemState } {
  const emu = new GameEmulator(data, PROJECT_RULES);
  const real = new WeakMap<ItemState, ItemState>();
  const seen = (x: ItemState): ItemState => { const y = a.seenAs(x); real.set(y, x); return y; };
  const realOf = (x: ItemState): ItemState => real.get(x) ?? start;
  const familyOn = (item: ItemState, mod: Mod): boolean => [...item.prefixes, ...item.suffixes].some((p) => data.mods.get(p.modId)!.family === mod.family);
  /** The averaged item, a stand-in essence's mod under the name the plan knows. */
  const seenBy = (x: ItemState): ItemState => {
    const y = seen(x), mine = a.req.targets.find((t) => essences.includes(t.modId));
    if (!mine) return y;
    const named = (p: PlacedMod): PlacedMod => (essences.includes(p.modId) ? { ...p, modId: mine.modId } : p);
    const z = { ...y, prefixes: y.prefixes.map(named), suffixes: y.suffixes.map(named) };
    real.set(z, x);
    return z;
  };
  return {
    realOf,
    emulator: (act, item, env) => {
      const on = realOf(item);
      const taken = act.currency === 'essence' && essences.includes(act.target) && familyOn(on, data.mods.get(act.target)!);
      const other = taken ? essences.find((id) => !familyOn(on, data.mods.get(id)!)) : undefined;
      const m = emu.emulate(other ? { ...act, target: other } as typeof act : act, on, { ...env, start, worth: (x) => env.worth(seenBy(x)), ...(env.secondHalf ? { secondHalf: (x) => env.secondHalf!(seenBy(x)) } : {}) });
      return 'illegal' in m ? m : { ...m, item: seenBy(m.item) };
    },
  };
}
