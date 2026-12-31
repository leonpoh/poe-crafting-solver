// A plan solved with the okay mods averaged (src/lib/okayMods.ts), played out on REAL items: the dice are the game
// emulator's on the real pool, and the plan sees each item as its solve would.
import type { ItemState, PatchData } from '../../packages/engine/src/types.ts';
import { GameEmulator, PROJECT_RULES } from '../../packages/optimizer/src/audit/gameEmulator.ts';
import type { ReplayEmulator } from '../../packages/optimizer/src/markovReplay.ts';
import type { Averaged } from '../lib/okayMods.ts';

export function onRealItems(data: PatchData, a: Averaged, start: ItemState): { readonly emulator: ReplayEmulator; readonly realOf: (seen: ItemState) => ItemState } {
  const emu = new GameEmulator(data, PROJECT_RULES);
  const real = new WeakMap<ItemState, ItemState>();
  const seen = (x: ItemState): ItemState => { const y = a.seenAs(x); real.set(y, x); return y; };
  const realOf = (x: ItemState): ItemState => real.get(x) ?? start;
  return {
    realOf,
    emulator: (act, item, env) => {
      const m = emu.emulate(act, realOf(item), { ...env, start, worth: (x) => env.worth(seen(x)), ...(env.secondHalf ? { secondHalf: (x) => env.secondHalf!(seen(x)) } : {}) });
      return 'illegal' in m ? m : { ...m, item: seen(m.item) };
    },
  };
}
