// A craft by the mods a player does NOT want (src/simple/avoidMods.ts), made small enough to solve in seconds.
//
// The mods left okay are asked as one group a side, "any 3 of these 14", and the solver keeps track of every one of
// them: 14 bits, minutes. But the player does not care which okay mod lands, and the plan hardly does. So before the
// solve the okay mods of a side are AVERAGED: replaced in the pool by stand-ins that all carry the same share of their
// weight, tier level by tier level. Mods no roll can tell apart are what the solver merges by itself
// (markovSymmetry.ts), so what is left to track is HOW MANY okay mods the item holds. Nothing in the solver changes.
//
// What is given up: the plan can't play an item differently for WHICH okay mod it holds, a rare one leaves the pool as
// a common one does, and an okay mod's roll below its tier is plain junk instead of a taken family. The cost is
// therefore an estimate, and the page says "about". How far off: docs/validation.md, 2026-12-26.
//
// Everything that reads a solved plan again (the check, the finishes, the drawn route) reads it on the same stand-ins,
// so all of them go through `averaged`.
import type { ItemBase, ItemState, Mod, PatchData, PlacedMod, Pool, Tier } from '../../packages/engine/src/types.ts';
import { familiesOf } from '../../packages/engine/src/pool.ts';
import { CURRENCY_FLOOR } from '../../packages/engine/src/types.ts';
import { bossOmenAllowed, desecrationOmenForMod } from '../../packages/engine/src/probability.ts';
import { cheapestEssenceLevel, essenceLevelOf, pricesForBase, stepAvailable, stepCost, policyFor, type PricedStep } from '../../packages/optimizer/src/cost.ts';
import { FRACTURING_KEY } from '../../packages/optimizer/src/markovFracture.ts';
import type { Engine } from './engine.ts';
import type { ExistingItem, ItemModInput, TargetInput } from './engineTypes.ts';
import type { SolveRequest } from './solve.ts';

type Side = 'prefix' | 'suffix';
const SIDES = ['prefix', 'suffix'] as const;
const LISTS = { prefix: 'prefixes', suffix: 'suffixes' } as const;

/**
 * How many mods a solve keeps track of at most, less two: a must-have mod can bring one nobody asked for that blocks it
 * (markovSiblings.ts). The stand-ins share what the must-have mods leave of it. More of them are nearer the real pool:
 * a landed okay mod then takes its own share of the weight out of the next roll, not a bigger one.
 */
const ROOM = 18;
/**
 * …and with the Fracturing Orb weighed: a fracture names WHICH mod is locked, so the solver then tells the stand-ins apart
 * after all, and each one doubles the work.
 */
const ROOM_WITH_FRACTURE = 12;
/**
 * Most stand-ins for one kind of desecrated mod: a bone shows three mods, no two the same, and an item holds one. Fewer
 * where room is short (three bosses, both sides): a boss omen draws its mods evenly, so its okay ones then come up less
 * often in the plan than in the game, and the cost reads high rather than low.
 */
const CARVED = 3;

/** The highest Minimum Modifier Level an orb has (`CURRENCY_FLOOR`). */
const TOP_FLOOR = Math.max(...Object.values(CURRENCY_FLOOR).flatMap((f) => Object.values(f)));
/**
 * The level a stand-in carries a real roll at: its own, but for the best tier `mod` can roll on an item of `level`. No
 * orb's Minimum Modifier Level rules that one out (`floorFor`), so it counts as high enough for any of them.
 */
function levelOf(mod: Mod, tier: number, level: number): number {
  const { ilvl } = mod.tiers[tier]!;
  const best = !mod.tiers.some((t) => t.weight > 0 && t.ilvl > ilvl && t.ilvl <= level);
  return best && ilvl <= level ? Math.max(ilvl, Math.min(TOP_FLOOR, level)) : ilvl;
}

/** A stand-in's id, `Boots_dex_int/Okay_prefix_1`: never a real mod's (`dataIntegrity`: no shipped id starts so). */
const standInId = (base: string, side: Side, pool: string, k: number): string => `${base}/Okay_${pool}${side}_${k + 1}`;
/** An okay mod's rolls below its okay tier, as junk of their own. */
const restId = (id: string): string => `${id}__low`;

/** What a stand-in is called wherever a plan names it. */
export const OKAY_TEXT = { prefix: 'Any okay prefix', suffix: 'Any okay suffix' } as const;

/** The side of an okay stand-in, or undefined for any real mod. */
export const okaySide = (modId: string): Side | undefined =>
  (/\/Okay_\w*prefix_\d+$/.test(modId) ? 'prefix' : /\/Okay_\w*suffix_\d+$/.test(modId) ? 'suffix' : undefined);

/** A real mod at a real tier (an index, worst first) that a stand-in's tier stands for, and its weight. */
export interface Behind { readonly mod: Mod; readonly tier: number; readonly weight: number }

export interface Averaged {
  readonly eng: Engine;
  readonly req: SolveRequest;
  /** By stand-in id and tier name: the real rolls it stands for. */
  readonly behind: ReadonlyMap<string, readonly Behind[]>;
  /** A real item as the averaged craft reads it: each okay mod as one of its stand-ins. */
  readonly seenAs: (item: ItemState) => ItemState;
}

const isOkay = (t: TargetInput): boolean => t.okay === true;
export const asksOkay = (req: SolveRequest): boolean => req.targets.some(isOkay);

/** What a craft's averaging comes to: one per base, level and wish, whatever item it starts from. */
interface Made extends Omit<Averaged, 'req'> {
  readonly targets: readonly TargetInput[];
  readonly swap: (item: ExistingItem) => ExistingItem;
}
const memo = new WeakMap<PatchData, Map<string, Made>>();
const MOST_KEPT = 20;

/** `req` with its okay mods averaged, and the data it is then solved on. A request naming none comes back as it is. */
export function averaged(eng: Engine, req: SolveRequest): Averaged {
  const asIs = { eng, req, behind: new Map(), seenAs: (item: ItemState): ItemState => item };
  if (!asksOkay(req)) return asIs;
  const from = req.kind === 'item' ? req.item : 'item' in req.from ? req.from.item : req.from;
  const base = eng.data.bases.get(from.baseId);
  if (!base) return asIs;
  const key = JSON.stringify([from.baseId, from.level, req.targets, req.runes, req.excluded, req.effort?.fractureOrb]);
  const at = memo.get(eng.data) ?? new Map<string, Made>();
  memo.set(eng.data, at);
  let made = at.get(key);
  if (made?.eng.prices !== eng.prices) {
    made = build(eng, req, base, from.level);
    if (at.size >= MOST_KEPT) at.clear();
    at.set(key, made);
  }
  const { swap, targets } = made;
  const next: SolveRequest = req.kind === 'item' ? { ...req, targets, item: swap(req.item) } : {
    ...req, targets, ...('item' in req.from ? { from: { item: swap(req.from.item) } } : {}),
    ...(req.replayFrom ? { replayFrom: swap(req.replayFrom) } : {}),
  };
  return { eng: made.eng, req: next, behind: made.behind, seenAs: made.seenAs };
}

function build(eng: Engine, req: SolveRequest, base: ItemBase, level: number): Made {
  const { data } = eng;
  const mods = new Map(data.mods);
  const behind = new Map<string, readonly Behind[]>();
  const runePools = (req.runes ?? []).flatMap((r) => (base.pools.rune?.[r] ? [base.pools.rune[r]] : []));
  const okay = req.targets.filter(isOkay);
  const targets: TargetInput[] = req.targets.filter((t) => !isOkay(t));

  const normal = { prefixes: [...base.pools.normal.prefixes], suffixes: [...base.pools.normal.suffixes] };
  const carved = { prefixes: [...base.pools.desecrated.prefixes], suffixes: [...base.pools.desecrated.suffixes] };
  const gone = new Set<string>();
  /** Real id → the stand-ins that take its place, for the item's own mods. */
  const standFor = new Map<string, { readonly ids: readonly string[]; readonly min: number }>();

  const bosses = bossOmenAllowed(base.category);
  const kindOf = (mod: Mod): string =>
    // The boss omens draw their own carved mods evenly, so each boss's are averaged apart where one can be used.
    (mod.source === 'desecrated' ? `carved_${(bosses ? desecrationOmenForMod(mod) : undefined) ?? 'any'}_` : mod.source === 'normal' ? '' : mod.source);
  const familyCount = (list: readonly Mod[]): number => new Set(list.map((m) => [...familiesOf(m)].sort().join('+') || m.id)).size;
  // What the must-have mods, one essence a grade a side and the carved stand-ins leave for the rolled mods' stand-ins.
  const rolled = { prefix: 0, suffix: 0 };
  /** One more than the side has slots to fill, at the least. */
  const fewest = { prefix: 0, suffix: 0 };
  const carvedKinds: number[] = [];
  let essences = 0;
  for (const side of SIDES) {
    const kinds = new Map<string, Mod[]>();
    for (const t of okay) {
      const mod = data.mods.get(t.modId);
      if (mod?.type !== side) continue;
      (kinds.get(kindOf(mod)) ?? kinds.set(kindOf(mod), []).get(kindOf(mod))!).push(mod);
      fewest[side] = (t.need ?? 1) + 1;
    }
    for (const [kind, list] of kinds) {
      if (kind === '') rolled[side] = familyCount(list);
      else if (kind.startsWith('carved')) carvedKinds.push(familyCount(list));
      else essences++;
    }
  }
  const room = (req.effort?.fractureOrb && !req.excluded?.includes(FRACTURING_KEY) ? ROOM_WITH_FRACTURE : ROOM) - targets.length;
  const least = Math.min(fewest.prefix, rolled.prefix) + Math.min(fewest.suffix, rolled.suffix);
  let mostCarved = CARVED;
  const carvedRoom = (): number => carvedKinds.reduce((a, n) => a + Math.min(mostCarved, n), 0);
  while (mostCarved > 1 && carvedRoom() + least + essences > room) mostCarved--;
  // An okay essence is one more way to fill a slot, never the only one: the first to go where room is short.
  const useEssences = carvedRoom() + least + essences <= ROOM - targets.length;
  const left = room - carvedRoom() - (useEssences ? essences : 0);
  while (rolled.prefix + rolled.suffix > left) {
    const side = rolled.prefix - fewest.prefix > rolled.suffix - fewest.suffix ? 'prefix' : 'suffix';
    if (rolled[side] <= fewest[side]) break;
    rolled[side]--;
  }

  for (const side of SIDES) {
    const mine = okay.filter((t) => data.mods.get(t.modId)?.type === side);
    if (mine.length === 0) continue;
    const slot = { slot: mine[0]!.slot!, need: mine[0]!.need ?? 1 };
    const kinds = new Map<string, { readonly mod: Mod; readonly min: number }[]>();
    for (const t of mine) {
      const mod = data.mods.get(t.modId)!;
      const kind = kindOf(mod);
      (kinds.get(kind) ?? kinds.set(kind, []).get(kind)!).push({ mod, min: Math.max(0, mod.tiers.length - t.tierDisplay) });
    }
    for (const [kind, list] of kinds) {
      if (kind === 'essence' || kind === 'perfect_essence') {
        if (!useEssences) continue;
        // An essence is chosen, not rolled, and any okay mod will do: only the cheapest is worth a place.
        const best = cheapestEssence(eng, req, base, level, list);
        if (best) targets.push({ modId: best.mod.id, tierDisplay: best.mod.tiers.length - best.min, ...slot });
        continue;
      }
      const pool = kind === '' ? normal : carved;
      // One a family at most: two okay mods of one family never sit together.
      const n = kind === '' ? rolled[side] : Math.min(mostCarved, familyCount(list.map((x) => x.mod)));
      const rolls = new Map<number, Behind[]>();
      for (const { mod, min } of list) {
        gone.add(mod.id);
        mod.tiers.forEach((t, i) => {
          if (i < min || t.weight <= 0) return;
          const at = levelOf(mod, i, level);
          (rolls.get(at) ?? rolls.set(at, []).get(at)!).push({ mod, tier: i, weight: t.weight });
        });
        if (min > 0) {
          const okayRolls = mod.tiers.some((t, i) => i >= min && t.weight > 0 && t.ilvl <= level);
          const low: Mod = { ...mod, id: restId(mod.id), ...(okayRolls ? { lowPart: true as const } : {}), tiers: mod.tiers.slice(0, min) };
          mods.set(low.id, low);
          pool[LISTS[side]].push(low.id);
        }
      }
      const levels = [...rolls.keys()].sort((a, b) => a - b);
      const ids = Array.from({ length: n }, (_, k) => standInId(base.id, side, kind, k));
      const tiers: Tier[] = levels.map((ilvl, i) => ({
        name: `Okay ${i + 1}`, ilvl, weight: rolls.get(ilvl)!.reduce((s, r) => s + r.weight, 0) / n, ranges: [],
      }));
      if (tiers.length === 0) continue;
      ids.forEach((id) => {
        const { families: _f, bone: _b, rune: _r, ...like } = list[0]!.mod;
        mods.set(id, { ...like, id, standIn: true, family: id, tags: kind === '' ? [] : list[0]!.mod.tags, text: OKAY_TEXT[side], tiers });
        pool[LISTS[side]].push(id);
        tiers.forEach((t) => behind.set(`${id}|${t.name}`, rolls.get(t.ilvl)!));
        targets.push({ modId: id, tierDisplay: tiers.length, ...slot });
      });
      for (const { mod, min } of list) standFor.set(mod.id, { ids, min });
    }
  }
  const kept = (ids: readonly string[]): string[] => ids.filter((id) => !gone.has(id));
  // The runes' own mods left in their pools are the ones not averaged above (`withRunes` puts them in the draw).
  const rune = base.pools.rune && runePools.length > 0
    ? { rune: Object.fromEntries(Object.entries(base.pools.rune).map(([r, p]): [string, Pool] => [r, { prefixes: kept(p.prefixes), suffixes: kept(p.suffixes) }])) } : {};
  const made: ItemBase = {
    ...base,
    pools: {
      ...base.pools, ...rune,
      normal: { prefixes: kept(normal.prefixes), suffixes: kept(normal.suffixes) },
      desecrated: { prefixes: kept(carved.prefixes), suffixes: kept(carved.suffixes) },
    },
  };
  const data2: PatchData = { ...data, mods, bases: new Map([...data.bases, [base.id, made]]) };
  /** A mod on the item (its tier by index, worst first) as the averaged data names it; `used`: the stand-ins it already holds. */
  const one = (modId: string, at: number, used: Set<string>): { readonly id: string; readonly at: number } => {
    const to = standFor.get(modId);
    if (!to) return { id: modId, at };
    if (at < to.min) return { id: restId(modId), at };
    const id = to.ids.find((x) => !used.has(x));
    if (!id) return { id: modId, at };
    used.add(id);
    const real = data.mods.get(modId)!;
    const ilvl = real.tiers[at] ? levelOf(real, at, level) : undefined;
    return { id, at: Math.max(0, mods.get(id)!.tiers.findIndex((t) => t.ilvl === ilvl)) };
  };
  const swap = (item: ExistingItem): ExistingItem => {
    const used = new Set<string>();
    const named = (m: ItemModInput): ItemModInput => {
      const mod = data.mods.get(m.modId);
      if (!mod) return m;
      const to = one(m.modId, mod.tiers.length - m.tierDisplay, used);
      return to.id === m.modId ? m : { ...m, modId: to.id, tierDisplay: mods.get(to.id)!.tiers.length - to.at };
    };
    return { ...item, prefixes: item.prefixes.map(named), suffixes: item.suffixes.map(named) };
  };
  const seenAs = (item: ItemState): ItemState => {
    const used = new Set<string>();
    const named = (p: PlacedMod): PlacedMod => {
      const mod = data.mods.get(p.modId);
      const to = mod ? one(p.modId, mod.tiers.findIndex((t) => t.name === p.tierName), used) : undefined;
      return !to || to.id === p.modId ? p : { ...p, modId: to.id, tierName: mods.get(to.id)!.tiers[to.at]!.name };
    };
    return { ...item, base: made, prefixes: item.prefixes.map(named), suffixes: item.suffixes.map(named) };
  };
  return { eng: { ...eng, data: data2 }, targets, swap, behind, seenAs };
}

/** How often a mod an orb rolls on `side` is one of the okay ones, by the weights at the item's level. 0 where none is asked for. */
export function okayShare(eng: Engine, req: SolveRequest, side: Side): number {
  if (!asksOkay(req)) return 0;
  const from = req.kind === 'item' ? req.item : 'item' in req.from ? req.from.item : req.from;
  const { data } = averaged(eng, req).eng;
  let okay = 0;
  let all = 0;
  for (const id of data.bases.get(from.baseId)?.pools.normal[LISTS[side]] ?? []) {
    const w = data.mods.get(id)!.tiers.reduce((a, t) => a + (t.ilvl <= from.level ? t.weight : 0), 0);
    all += w;
    if (okaySide(id)) okay += w;
  }
  return all > 0 ? okay / all : 0;
}

/** The okay essence that costs least at its cheapest okay level, or undefined when none can be bought. */
function cheapestEssence(
  eng: Engine, req: SolveRequest, base: ItemBase, level: number, list: readonly { readonly mod: Mod; readonly min: number }[],
): { readonly mod: Mod; readonly min: number } | undefined {
  const prices = pricesForBase(eng.prices, base, level);
  const policy = policyFor(eng.data.mods, req.excluded);
  let best: { readonly mod: Mod; readonly min: number } | undefined;
  let least = Infinity;
  for (const x of list) {
    const at = x.mod.source === 'essence' ? cheapestEssenceLevel(prices, x.mod, x.min, level, policy) : x.min;
    const tier = x.mod.tiers[at];
    if (!tier || tier.ilvl > level) continue;
    const step: PricedStep = x.mod.source === 'essence' ? { currency: 'essence', add: x.mod.id, essenceLevel: essenceLevelOf(tier.name) } : { currency: 'perfect-essence', add: x.mod.id };
    if (!stepAvailable(prices, policy, step)) continue;
    const c = stepCost(prices, step);
    if (c < least) { least = c; best = x; }
  }
  return best;
}

/**
 * `data` with a name for each stand-in a solved plan holds, so a route can be drawn from the plan alone, without the
 * request it answers. The same data back for any other plan.
 */
export function namingOkay(data: PatchData, positions: readonly (readonly string[])[]): PatchData {
  const ids = positions.flat().filter((id) => okaySide(id) !== undefined && !data.mods.has(id));
  if (ids.length === 0) return data;
  const mods = new Map(data.mods);
  for (const id of ids) {
    const side = okaySide(id)!;
    mods.set(id, { id, type: side, source: /Okay_carved/.test(id) ? 'desecrated' : 'normal', family: id, standIn: true, tags: [], text: OKAY_TEXT[side], tiers: [] });
  }
  return { ...data, mods };
}

/**
 * Finished items read back from the stand-ins: each okay mod a craft landed becomes one of the real rolls it stands for,
 * drawn by their weights and never two of one family, as the game would have rolled it. `rng`: 0 to 1.
 */
export function okayRolls(a: Averaged, rng: () => number): <L extends { readonly modId: string; readonly tier: number }>(landed: readonly L[]) => L[] {
  const { mods } = a.eng.data;
  return (landed) => {
    const held = new Set(landed.flatMap((l) => (okaySide(l.modId) ? [] : familiesOf(mods.get(l.modId)!))));
    return landed.map((l) => {
      if (!okaySide(l.modId)) return l;
      const tiers = mods.get(l.modId)?.tiers ?? [];
      const at = (name: string | undefined): readonly Behind[] => (a.behind.get(`${l.modId}|${name}`) ?? []).filter((r) => !familiesOf(r.mod).some((f) => held.has(f)));
      const same = at(tiers[tiers.length - l.tier]?.name);
      // Every mod with a tier at that level is on the item already: any other okay roll of the side.
      const from = same.length ? same : tiers.flatMap((t) => at(t.name));
      let r = rng() * from.reduce((x, b) => x + b.weight, 0);
      const pick = from.find((b) => (r -= b.weight) < 0) ?? from.at(-1);
      if (!pick) return l;
      for (const f of familiesOf(pick.mod)) held.add(f);
      return { ...l, modId: pick.mod.id, tier: pick.mod.tiers.length - pick.tier };
    });
  };
}
