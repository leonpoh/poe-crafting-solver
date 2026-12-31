// The rules a request solves under, apart from the solve itself: whatever walks a solved plan again reads them here.
import type { Engine } from './engine.ts';
import type { SolveRequest } from './solve.ts';
import type { MarkovOptions } from '../../packages/optimizer/src/markovFromItem.ts';
import { heldFluxCopies } from '../../packages/optimizer/src/flux.ts';
import { policyFor } from '../../packages/optimizer/src/cost.ts';

/**
 * The rules a request solves under, for the model, read as the solve reads them (`runSolve`), Perfect Essences widened
 * to each one's own key: the currencies left out, the free slots, the Fracturing Orb, several Forgemarks at once, a step
 * that must end without a desecrated mod, and the quality catalysts reach on this base. Everything that walks a solved
 * plan again takes them from here (the check below, finishes.ts). A field missing makes the check call a right plan
 * wrong, and the page then drops it from the server for everyone: the last two were, until 2026-12-23.
 */
export function rulesOf(eng: Engine, req: SolveRequest): MarkovOptions {
  // A held item's Essence copy of a wanted resistance: the new base's plan it was read in keeps a place for it (solve.ts).
  const held = req.kind === 'lab' && req.orFresh && 'item' in req.from ? req.from.item : undefined;
  const keeps = held ? heldFluxCopies(eng.data, held.baseId, [...held.prefixes, ...held.suffixes].map((m) => m.modId), req.targets) : [];
  return {
    ...(keeps.length ? { fluxKeeps: keeps } : {}),
    ...(req.excluded?.length ? { policy: policyFor(eng.data.mods, req.excluded)! } : {}),
    ...(req.spare && (req.spare.prefixes > 0 || req.spare.suffixes > 0) ? { spare: req.spare } : {}),
    ...(req.effort?.fractureOrb ? { fractureOrb: true } : {}),
    ...(req.effort?.severalForgemarks ? { severalForgemarks: true } : {}),
    ...(req.boneFreeEnd ? { boneFreeEnd: true } : {}),
    ...(req.maxQuality !== undefined ? { catalysts: { maxQuality: req.maxQuality } } : {}),
  };
}
