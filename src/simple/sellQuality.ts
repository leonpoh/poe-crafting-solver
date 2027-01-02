// A ring's or an amulet's quality in its trade search. Trade compares each mod as the item prints it, quality included
// (read on trade 2026-12-27: a search for +160 to maximum Life on a ring, whose best roll is 139, matched over 2,000, the
// first a 166 at 20% quality), so a craft that raises its quality is looked up by its raised numbers.
import type { Mod, PatchData } from '../../packages/engine/src/types.ts';
import { maxQualityOf, takesCatalysts } from '../../packages/engine/src/quality.ts';
import { qualitySource } from '../lib/qualityPlan.ts';
import { specOf, type SellSpec } from '../lib/sellPrice.ts';
import { raiseRange, raisedBy, type Raise } from './raised.ts';

type Prices = Readonly<Record<string, number | undefined>>;

const catalysed = (data: PatchData, base: string): string | undefined => {
  const b = data.bases.get(base);
  return b && takesCatalysts(b) ? b.category : undefined;
};

/**
 * The craft's spec on the shared price list, with its quality where that is not the item's usual one (its limit): a
 * ring at 60% is not the ring at 40% its price would be read for. At the usual one the spec is the one it always was.
 */
export function craftSpec(data: PatchData, base: string, league: string, targets: Parameters<typeof specOf>[2], name?: string, quality?: number, sockets?: number): SellSpec {
  const spec: SellSpec = { ...specOf(base, league, targets, name), ...(sockets !== undefined ? { sockets } : {}) };
  if (quality === undefined || catalysed(data, base) === undefined || quality === usualOf(spec)) return spec;
  return { ...spec, quality };
}

const usualOf = (spec: SellSpec): number => maxQualityOf(spec.name, spec.mods.map(([id]) => id));

/** What the quality of a spec's item raises; undefined where it raises nothing. */
export function raiseOf(data: PatchData, spec: SellSpec, prices: Prices = {}): Raise | undefined {
  const category = catalysed(data, spec.base);
  const quality = spec.quality ?? usualOf(spec);
  if (category === undefined || quality <= 0) return undefined;
  const k = qualitySource(category, spec.mods.map(([id]) => data.mods.get(id)?.tags ?? []), prices)?.catalyst;
  return k && { tag: k.tag, type: k.type, quality };
}

/** A mod's lowest roll as the item prints it. One we can't tell the type of keeps its plain roll, which still finds it. */
export const raisedLow = (raise: Raise) => (mod: Mod, low: number): number =>
  (low > 0 && raisedBy(mod, raise) ? Number(raiseRange(String(low), raise.quality)) : low);
