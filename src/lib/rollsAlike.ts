// Two mods the solver may keep as one ("Fire" for either: markovSymmetry.ts `permutationClasses`), as far as a mod shows it.
import { desecrationOmenForMod } from '../../packages/engine/src/probability.ts';
import type { Mod } from '../../packages/engine/src/types.ts';

/**
 * What is the same on two mods the solver folds: their side, what makes them and their weights; undefined for one it never does
 * (an essence's is read elsewhere, realFinish.ts `essencesOf`; a stand-in is many mods). A bone's mods fold where one boss's omen
 * draws both, a Bloodvial's where one vial does: read as never folded, "any 1 of" two desecrated mods named one of them, so the card
 * said to reroll the other away, and gave the chance of both as that one's (2026-12-30).
 */
export function rollsAlike(mod: Mod | undefined): string | undefined {
  if (!mod || mod.source === 'essence' || mod.standIn) return undefined;
  const maker = mod.source === 'desecrated' ? mod.bone ?? desecrationOmenForMod(mod) : mod.blood;
  return [mod.type, mod.source, maker ?? '', mod.tiers.map((x) => x.weight).join()].join('|');
}
