// What an item gets besides its mods: the first item's runes (each new base's own are in its step's start over, newBase.ts); a Perfect Flux on a base that grants a skill
// (the Absent Amulet, data/bases/granted_skills.json), once, after the mods; and quality, on the base before its mods and
// again on every new white base the plan starts over on (qualityPlan.ts). Pure, with the data passed in: the page's total
// and the server's library and shared-plan costs price it the same way.

import grantedSkills from '../../data/bases/granted_skills.json' with { type: 'json' };
import { catalystPriceKey, DEFAULT_MAX_QUALITY, maxQualityOf, qualityBonusOf } from '../../packages/engine/src/quality.ts';
import { runePriceKey } from '../../packages/engine/src/runes.ts';
import { newBases, qualityPlan, qualitySource, omenRaise, topQuality, usualQuality, type PlayedStep } from './qualityPlan.ts';

export interface FinishItem {
  /** The price key on the sheet (`perfect_flux`, `catalyst:xophs`, `whetstone`). */
  readonly key: string;
  /** How many: 1 Flux or infuser, or the expected catalysts for the quality. */
  readonly n: number;
}

export interface FinishLookups {
  /** The base's category ("Rings"); undefined for one the data does not know. */
  readonly category: (baseId: string) => string | undefined;
  /** A modifier's tags; undefined for one the data does not know. */
  readonly tags: (modId: string) => readonly string[] | undefined;
}

/** A quality the player typed that is not what the item gets anyway (`askedQuality`). */
export interface AskedQuality {
  /** In percent, held to what the item can reach. */
  readonly want: number;
  /** The base's own limit by its name: a Warbow's 40% is in no step's request. */
  readonly baseLimit: number;
}

export interface FinishCraft {
  readonly baseId: string;
  readonly level: number;
  /** The base's own cap with what the held item adds (the request's `maxQuality`); absent: the default 20%. */
  readonly maxQuality?: number | undefined;
  readonly targets: readonly string[];
  /** The runes the plan sockets (since 2026-12-07): each once for the first item, Kolr's Hunt for its Marksman mods and the rest.
   *  None on a held item, whose runes the player already has. */
  readonly runes?: readonly string[] | undefined;
  /** The plan's solved steps, for the white bases it starts over on; absent: none. `locked`: the first is fracture first's step 0. */
  readonly steps?: readonly PlayedStep[] | undefined;
  readonly locked?: boolean | undefined;
  /** What each start over in the steps already paid for its new base's quality (the requests' `perBase`); absent: nothing. */
  readonly perBase?: { readonly key: string; readonly n: number } | undefined;
  /** The quality the player typed; absent: the usual one. */
  readonly quality?: AskedQuality | undefined;
}

/**
 * A craft link's typed quality ("Quality you want") as the page reads it, or undefined where it changes nothing: the
 * usual quality typed out, or an item nothing raises. `typed` is a link's word, so any value may come.
 */
export function askedQuality(c: { readonly baseId: string; readonly baseName?: string | undefined; readonly targets: readonly string[]; readonly typed: unknown },
  look: FinishLookups): AskedQuality | undefined {
  if (typeof c.typed !== 'number' || !Number.isFinite(c.typed)) return undefined;
  const source = qualitySource(look.category(c.baseId) ?? '', c.targets.map((id) => look.tags(id) ?? []), {});
  if (!source) return undefined;
  const named = maxQualityOf(c.baseName);
  // A link's base name may be a word every object has ("toString").
  const baseLimit = typeof named === 'number' ? named : DEFAULT_MAX_QUALITY;
  const limit = limitOf(baseLimit, c.targets);
  const want = Math.min(Math.max(0, Math.round(c.typed)), topQuality(limit));
  return want === usualQuality(source, limit) ? undefined : { want, baseLimit };
}

/** The finished item's quality limit: the base's own, and what its wanted mods add to it. */
const limitOf = (baseLimit: number, ids: readonly string[]): number => baseLimit + [...new Set(ids)].reduce((a, id) => a + qualityBonusOf(id), 0);

/** What a craft gets besides its mods, at the quality typed or the usual one; empty where it needs none. */
export function finishItems(c: FinishCraft, look: FinishLookups, prices: Readonly<Record<string, number | undefined>>): FinishItem[] {
  const out: FinishItem[] = [...new Set(c.runes ?? [])].map((id) => ({ key: runePriceKey(id), n: 1 }));
  if ((grantedSkills.bases as Record<string, unknown>)[c.baseId] !== undefined) out.push({ key: grantedSkills.perfectFlux.key, n: 1 });
  const ids = [...new Set(c.targets)];
  const source = qualitySource(look.category(c.baseId) ?? '', ids.map((id) => look.tags(id) ?? []), prices);
  if (!source) return out;
  const baseLimit = c.quality?.baseLimit ?? c.maxQuality ?? DEFAULT_MAX_QUALITY;
  const limit = limitOf(baseLimit, ids);
  const steps = c.steps ?? [];
  const plan = qualityPlan(source, { want: c.quality?.want ?? usualQuality(source, limit), baseLimit, limit, level: c.level,
    again: newBases(steps, c.locked), omen: omenRaise(steps, c.locked) }, prices);
  if (plan) out.push({ key: source.priceKey, n: plan.uses });
  if (plan?.omen && plan.omen.extra > 0) out.push({ key: catalystPriceKey(plan.omen.catalyst.id), n: plan.omen.extra });
  if (plan?.infuser) out.push({ key: source.infuser.key, n: 1 });
  // What the steps' own costs hold already comes off, so each new base's quality is counted once.
  const paid = c.perBase ? newBases(steps, c.locked) * c.perBase.n : 0;
  if (c.perBase && paid > 0) out.push({ key: c.perBase.key, n: -paid });
  return out;
}

/** What it costs at these prices: an unpriced item adds nothing (its card says it has no price yet). */
export function finishPrice(items: readonly FinishItem[], prices: Readonly<Record<string, number | undefined>>): number {
  return items.reduce((a, x) => a + x.n * (prices[x.key] ?? 0), 0);
}
