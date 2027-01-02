// The craft form's two "Extra crafting options" (card 3): whether the plan weighs the Fracturing Orb with the
// Forgemarks, and the Omen of Whittling. Both are off for a new craft (the maintainer's call, 2026-12-16): weighing
// them can make a big craft's solve take many minutes, and leaving one out can only keep a plan's cost the same or
// raise it (a plan with fewer moves to choose from is never cheaper). A craft from a link or this device's memory
// saved before the options existed was solved with both weighed, so it opens with both on (share.ts).
//
// An option left out travels as currencies EXCLUDED from every step's request, never as an effort setting: the
// answers this browser and the server keep are keyed by the request without its effort (sharePlan.ts `stageKey`,
// server/cacheKey.mjs), so a plan solved without the orb is never served for a craft that weighs it, and the
// server's check of a plan runs under the same rules.
//
// Bloodvials stay offered whatever the first option says: a wanted Bloodforged mod comes from nothing else.
import { WHITTLING_OMEN } from '../../packages/optimizer/src/cost.ts';
import { FRACTURING_KEY } from '../../packages/optimizer/src/markovFracture.ts';
import type { SolveRequest } from '../lib/solve.ts';

export interface OrbOptions {
  /** Weigh the Fracturing Orb and every Forgemark. */
  readonly fracture: boolean;
  /** False: every Forgemark is weighed and the Fracturing Orb is not. A plan that starts from a white base never uses the orb (the
   *  maintainer's call, 2027-01-01: an item with the mod drops or is bought, so a white base is never the one to fracture). */
  readonly orb?: false;
  /** Weigh the Omen of Whittling. */
  readonly whittle: boolean;
}

/** A new craft's options: both left out. */
export const NEW_CRAFT_OPTIONS: OrbOptions = { fracture: false, whittle: false };
/** A craft saved before the options existed: it was solved with both weighed. */
export const LEGACY_OPTIONS: OrbOptions = { fracture: true, whittle: true };

/** Every grade of bone a Desecration can consume (`currencyKey`, cost.ts): excluded, no step desecrates. */
export const DESECRATIONS = ['desecrate', 'desecrate_ancient', 'desecrate_gnawed', 'desecrate_altered'] as const;

/** The price keys the Fracturing Orb and the Forgemarks are charged at (cost.ts `currencyKey`). */
export const FRACTURE_KEYS = [FRACTURING_KEY, 'forgemark', 'forgemark_greater', 'forgemark_perfect'] as const;

/** The currencies a craft's options leave out. */
export function optionExclusions(o: OrbOptions): string[] {
  return [...(o.fracture ? (o.orb === false ? [FRACTURING_KEY] : []) : FRACTURE_KEYS), ...(o.whittle ? [] : [WHITTLING_OMEN])];
}

/** `req` with the options' exclusions added to its own, each once. The same request back when there are none. */
export function withOrbOptions(req: SolveRequest, o: OrbOptions): SolveRequest {
  const extra = optionExclusions(o).filter((k) => !(req.excluded ?? []).includes(k));
  return extra.length ? { ...req, excluded: [...(req.excluded ?? []), ...extra] } : req;
}

/** Which of the options a step's request was solved with, read off its exclusions (`withOrbOptions`). */
export function optionsOf(req: Pick<SolveRequest, 'excluded'>): OrbOptions {
  const out = req.excluded ?? [];
  const fracture = !out.includes(FRACTURE_KEYS[0]);
  // The orb alone left out (`orb`): the Forgemarks are still weighed.
  return { fracture, whittle: !out.includes(WHITTLING_OMEN), ...(!fracture && !out.includes(FRACTURE_KEYS[1]) ? { orb: false as const } : {}) };
}

/**
 * The words for a step whose costly moves are still weighed, naming only the ones the craft weighs: an option left
 * off is never said to be weighed (before 2026-12-16 the words named both orbs whatever the options said).
 * Hinekora's Lock is weighed on every craft, so with both options off it is the one named. `key` is
 * `run.weighing` (by the bar) or `res.preview` (under the plan shown meanwhile).
 */
export function weighingKey(key: 'run.weighing' | 'res.preview', o: OrbOptions): string {
  return o.fracture && o.whittle ? key : `${key}${o.fracture ? 'Fracture' : o.whittle ? 'Whittle' : o.orb === false ? 'Forge' : 'Lock'}`;
}

/**
 * The note for a step too big to weigh its costly moves in full (`gatedSearch`: searched near the plan without
 * them; else none used), naming only the orbs the craft weighs. With both off only the Lock could be weighed, and
 * the Lock adds nothing to the craft's size, so the both-orbs words stand for that case.
 */
export function gatedKey(search: boolean, o: OrbOptions): string {
  const key = search ? 'res.gatedSearch' : 'res.gatedNone';
  if (!o.fracture && !o.whittle && o.orb === false) return `${key}Forge`;
  return o.fracture === o.whittle ? key : `${key}${o.fracture ? 'Fracture' : 'Whittle'}`;
}
