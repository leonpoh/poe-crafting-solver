// An emulator of the game's crafting rules, written apart from the solver — the audit's referee.
//
// The solver prices a craft on an ABSTRACTION of the item (markovState.ts) with odds built in
// markovActions.ts. Its own play-out (markovReplay.ts) shares helpers with it, so a rule both read wrong
// would agree with itself. This file reads ONLY the data (mods, tiers, pools, limits) and states each rule
// once, from the game text the project has adopted (docs/engineering-notes.md, "Game mechanics"). It
// imports no engine helper: not `modTierWeight`, not `familiesOf`, not `CURRENCY_FLOOR`, not
// `lowestLevelMods`. Where the project's reading of a rule is contested (audit/crafting-items-catalogue),
// the rule is a named switch in `GameRules`, the project's reading the default, so the audit can measure
// what each open question is worth without changing what the app does.
//
// It plays one move on a CONCRETE item, as the game does, and refuses a move the game refuses — a refusal
// is the "wrong step" class of bug: a plan that prints a move a player cannot make.

import type { AffixType, ItemBase, ItemState, Mod, PatchData, PlacedMod } from '../../../engine/src/types.ts';
import type { McAction } from '../markovActions.ts';
import type { EmulatedMove, EmulatorEnv, ReplayEmulator } from '../markovReplay.ts';
import QUALITY from '../../../../data/quality/quality.json' with { type: 'json' };
import REFORGE from '../../../../data/reforge/forgemarks.json' with { type: 'json' };

/** A catalyst's modifier tag, read straight from the data file (no engine helper). */
const catalystTag = (id: string): string | undefined => QUALITY.catalysts.list.find((c) => c.id === id)?.tag;
/** The Omen of Catalysing Exaltation's weight multiplier at a quality: the data file's points, joined by straight lines. */
function catalysingMultiplier(quality: number): number {
  const pts = QUALITY.omen.points;
  let out = pts[0]![1]!;
  for (let i = 1; i < pts.length; i++) {
    const [q0, m0] = [pts[i - 1]![0]!, pts[i - 1]![1]!];
    const [q1, m1] = [pts[i]![0]!, pts[i]![1]!];
    if (quality >= q1) out = m1;
    else if (quality > q0) return m0 + ((m1 - m0) * (quality - q0)) / (q1 - q0);
  }
  return out;
}

/** The rules the emulator plays. Defaults are the project's adopted readings; each switch is an open question. */
export interface GameRules {
  /** Minimum modifier level per currency and strength (item text). Greater Transmute/Augment: 44 (poe2db, checked 2026-12-18; was 55, catalogue gap #2). */
  readonly floors: Readonly<Record<'transmute' | 'augment' | 'regal' | 'exalt' | 'chaos', Readonly<Record<'base' | 'greater' | 'perfect', number>>>>;
  /** An Ancient bone's minimum modifier level ("Minimum Modifier Level: 40"). */
  readonly ancientFloor: number;
  /** A Desecration replacing a Mark of the Abyssal Lord: "of a higher tier", read as no modifier under this percent of the item level (wiki, player tests; an estimate). */
  readonly markPercent: number;
  /** A Gnawed bone's maximum item level ("Maximum Item Level: 64"). */
  readonly gnawedMaxLevel: number;
  /** Mods a Desecration offers (you keep one, and cannot decline). */
  readonly offerCount: number;
  /** Mods an Orb of Alchemy rolls. */
  readonly alchemyMods: number;
  /**
   * When every tier of a mod sits under the orb's floor, the mod keeps its best tier the item level allows
   * (the game's glossary, "Minimum Modifier Level", client 1.0.1). Off: the mod leaves the pool, as the project modelled
   * it until 2026-12-30.
   */
  readonly floorKeepsBestTier: boolean;
  /**
   * How often each of a bone's other two offers is a desecrated mod, beside the one that is for certain (200 bones counted
   * by Krakenbul, Prohibited Library Discord, 2026-12-26: 170 with one, 30 with two). An estimate on other kinds of bone.
   */
  readonly moreCarved: number;
  /**
   * A Fracturing Orb cannot lock a desecrated mod, and needs four mods it CAN lock (patch notes 1.0.0:
   * "at least 4 Fracturable Modifiers"; "Desecrated Modifiers now state that they cannot be Fractured").
   */
  readonly fractureSkipsDesecrated: boolean;
}

export const PROJECT_RULES: GameRules = {
  floors: {
    transmute: { base: 0, greater: 44, perfect: 70 },
    augment: { base: 0, greater: 44, perfect: 70 },
    regal: { base: 0, greater: 35, perfect: 50 },
    exalt: { base: 0, greater: 35, perfect: 50 },
    chaos: { base: 0, greater: 35, perfect: 50 },
  },
  ancientFloor: 40,
  markPercent: 40,
  gnawedMaxLevel: 64,
  offerCount: 3,
  alchemyMods: 4,
  floorKeepsBestTier: true,
  moreCarved: 0.08,
  fractureSkipsDesecrated: true,
};

/** Bosses an omen targets, by the tag on every desecrated mod (poe2db). */
/** The family of the Mark of the Abyssal Lord in the data. */
const MARK_FAMILY = 'EssenceAbyss';
const BOSS_TAG: Record<string, string> = { blackblooded: 'kurgal_mod', liege: 'amanamu_mod', sovereign: 'ulaman_mod' };
/** Base categories a boss omen works on: "your next Weapon or Jewellery Desecration" (weapons, quivers, amulets, rings, belts). */
const WEAPON_OR_JEWELLERY = new Set([
  'Bows', 'Crossbows', 'OneHand_Maces', 'Quarterstaves', 'Talismans', 'Sceptres', 'Spears', 'Staves', 'TwoHand_Maces',
  'Wands', 'Quivers', 'Amulets', 'Rings', 'Belts', 'OneHand_Swords', 'TwoHand_Swords', 'Daggers', 'Traps',
]);
/** Categories no bone desecrates: Precursor Tablets take nothing from the Abyss. */
const NO_BONE = new Set(['Tablets']);

const CRAFTED = new Set<Mod['source']>(['essence', 'perfect_essence']);

/** A mod's exclusion groups. A crafted (essence) mod "otherwise behaves identically to other Modifiers" (the game's glossary). */
function groupsOf(mod: Mod): string[] {
  return mod.families && mod.families.length > 0 ? [...mod.families] : mod.family ? [mod.family] : [];
}

const sideOf = (item: ItemState, side: AffixType): readonly PlacedMod[] => (side === 'prefix' ? item.prefixes : item.suffixes);

export class GameEmulator {
  constructor(private readonly data: PatchData, private readonly rules: GameRules = PROJECT_RULES) {}

  private mod(id: string): Mod {
    const m = this.data.mods.get(id);
    if (!m) throw new Error(`emulator: unknown mod ${id}`);
    return m;
  }

  /** How many mods a side holds at a rarity: none white, one Magic, the base's own cap Rare. */
  cap(base: ItemBase, rarity: ItemState['rarity'], side: AffixType): number {
    if (rarity === 'normal') return 0;
    // A base that changes the number of modifiers allowed changes the Magic limit with it (glossary, client 1.0.1).
    if (rarity === 'magic') return base.limits?.magic?.[side === 'prefix' ? 'prefixes' : 'suffixes'] ?? 1;
    const lim = base.limits ?? { prefixes: 3, suffixes: 3, crafted: 1 };
    return side === 'prefix' ? lim.prefixes : lim.suffixes;
  }

  private craftedCap(base: ItemBase): number {
    return base.limits?.crafted ?? 1;
  }

  private crafted(item: ItemState): number {
    return [...item.prefixes, ...item.suffixes].filter((p) => !p.throwaway && (p.crafted === true || CRAFTED.has(this.mod(p.modId).source))).length;
  }

  private occupied(item: ItemState): Set<string> {
    const s = new Set<string>();
    for (const p of [...item.prefixes, ...item.suffixes]) for (const g of groupsOf(this.mod(p.modId))) s.add(g);
    return s;
  }

  /** The level a placed mod sits at: its tier's item level. */
  levelOf(p: PlacedMod): number {
    const m = this.mod(p.modId);
    const t = m.tiers.find((x) => x.name === p.tierName);
    if (!t) throw new Error(`emulator: ${p.modId} has no tier ${p.tierName}`);
    return t.ilvl;
  }

  /** The tiers of `mod` that can roll at this floor on an item of this level, with their weights. */
  tiersAt(mod: Mod, floor: number, level: number): { name: string; weight: number }[] {
    if (floor > level) return []; // "cannot be used on items with an item level below the Minimum Modifier Level"
    const fit = mod.tiers.filter((t) => t.ilvl <= level && t.weight > 0);
    const above = fit.filter((t) => t.ilvl >= floor);
    if (above.length > 0 || !this.rules.floorKeepsBestTier || floor === 0) return above.map((t) => ({ name: t.name, weight: t.weight }));
    const best = fit.reduce<typeof fit[number] | undefined>((b, t) => (!b || t.ilvl > b.ilvl ? t : b), undefined);
    return best ? [{ name: best.name, weight: best.weight }] : [];
  }

  private pick<T extends { weight: number }>(rng: () => number, xs: readonly T[]): T | undefined {
    let total = 0;
    for (const x of xs) total += x.weight;
    if (!(total > 0)) return undefined;
    let r = rng() * total;
    for (const x of xs) { r -= x.weight; if (r < 0) return x; }
    return xs.filter((x) => x.weight > 0).at(-1);
  }

  private place(item: ItemState, side: AffixType, p: PlacedMod, rarity: ItemState['rarity'] = item.rarity): ItemState {
    return {
      ...item, rarity,
      prefixes: side === 'prefix' ? [...item.prefixes, p] : item.prefixes,
      suffixes: side === 'suffix' ? [...item.suffixes, p] : item.suffixes,
    };
  }

  private without(item: ItemState, side: AffixType, at: number): ItemState {
    return side === 'prefix'
      ? { ...item, prefixes: item.prefixes.filter((_, i) => i !== at) }
      : { ...item, suffixes: item.suffixes.filter((_, i) => i !== at) };
  }

  /**
   * One random mod of the base's normal pool, by weight, onto the item as it would be at `into`: every
   * exclusion group on the item is out, a full side is out, a side omen keeps one side. Undefined when
   * nothing can roll.
   */
  addRandom(
    rng: () => number, item: ItemState, floor: number, into: ItemState['rarity'], only?: AffixType,
    boost?: { readonly tag: string; readonly mult: number },
  ): ItemState | undefined {
    const taken = this.occupied(item);
    const cands: { mod: Mod; side: AffixType; weight: number }[] = [];
    for (const side of ['prefix', 'suffix'] as const) {
      if (only && only !== side) continue;
      if (sideOf(item, side).length >= this.cap(item.base, into, side)) continue;
      const pool = side === 'prefix' ? item.base.pools.normal.prefixes : item.base.pools.normal.suffixes;
      for (const id of pool) {
        const mod = this.mod(id);
        if (mod.type !== side) throw new Error(`emulator: ${id} is a ${mod.type} in the ${side} pool`);
        if (groupsOf(mod).some((g) => taken.has(g))) continue;
        // An Omen of Catalysing Exaltation: every tier of a modifier of the quality's type weighs `mult` times more.
        const k = boost && mod.tags.includes(boost.tag) ? boost.mult : 1;
        const w = this.tiersAt(mod, floor, item.level).reduce((a, t) => a + t.weight, 0) * k;
        if (w > 0) cands.push({ mod, side, weight: w });
      }
    }
    const c = this.pick(rng, cands);
    if (!c) return undefined;
    const tier = this.pick(rng, this.tiersAt(c.mod, floor, item.level))!;
    return this.place(item, c.side, { modId: c.mod.id, tierName: tier.name }, into);
  }

  /** The non-fractured mods a removal can take, on one side or both. */
  private removable(item: ItemState, only?: AffixType): [AffixType, number][] {
    const out: [AffixType, number][] = [];
    for (const side of ['prefix', 'suffix'] as const) {
      if (only && only !== side) continue;
      sideOf(item, side).forEach((p, i) => { if (!p.fractured) out.push([side, i]); });
    }
    return out;
  }

  private removeRandom(rng: () => number, item: ItemState, only?: AffixType): ItemState | undefined {
    const slots = this.removable(item, only);
    if (slots.length === 0) return undefined;
    const [side, at] = slots[Math.floor(rng() * slots.length)]!;
    return this.without(item, side, at);
  }

  private isBoneMod(p: PlacedMod): boolean {
    return p.desecrated === true || this.mod(p.modId).source === 'desecrated';
  }

  /** The emulator as the replay's hook. */
  readonly emulate: ReplayEmulator = (action, item, env) => this.play(action, item, env);

  play(action: McAction, item: ItemState, env: EmulatorEnv): EmulatedMove {
    const { rng } = env;
    const total = item.prefixes.length + item.suffixes.length;
    const R = this.rules;
    switch (action.currency) {
      case 'restart':
        return { item: env.start };
      case 'transmute': {
        if (item.rarity !== 'normal') return { illegal: `Transmutation needs a Normal item (it is ${item.rarity})` };
        const next = this.addRandom(rng, item, R.floors.transmute[action.strength], 'magic');
        return next ? { item: next } : { illegal: 'no modifier can roll' };
      }
      case 'augment': {
        if (item.rarity !== 'magic') return { illegal: `Augmentation needs a Magic item (it is ${item.rarity})` };
        if (total >= this.cap(item.base, 'magic', 'prefix') + this.cap(item.base, 'magic', 'suffix')) return { illegal: 'the Magic item is full' };
        const next = this.addRandom(rng, item, R.floors.augment[action.strength], 'magic');
        return next ? { item: next } : { illegal: 'no modifier can roll' };
      }
      case 'regal': {
        if (item.rarity !== 'magic') return { illegal: `a Regal Orb needs a Magic item (it is ${item.rarity})` };
        const next = this.addRandom(rng, item, R.floors.regal[action.strength], 'rare');
        return next ? { item: next } : { illegal: 'no modifier can roll' };
      }
      case 'exalt': {
        if (item.rarity !== 'rare') return { illegal: `an Exalted Orb needs a Rare item (it is ${item.rarity})` };
        const floor = R.floors.exalt[action.strength];
        let boost: { tag: string; mult: number } | undefined;
        if (action.catalyst) {
          // Catalysts take quality on rings and amulets only (data/quality/quality.json, `categories`).
          if (!QUALITY.categories.list.includes(item.base.category)) return { illegal: `catalysts do not work on ${item.base.category}` };
          const tag = catalystTag(action.catalyst.id);
          if (tag === undefined) return { illegal: `no catalyst ${action.catalyst.id}` };
          boost = { tag, mult: catalysingMultiplier(action.catalyst.quality) };
        }
        const once = this.addRandom(rng, item, floor, 'rare', action.side, boost);
        if (!once) return { illegal: `no modifier can roll${action.side ? ` as a ${action.side}` : ''}` };
        if (!action.double) return { item: once };
        // Omen of Greater Exaltation: a second mod onto what the first left (the catalysing omen weighs both).
        const twice = this.addRandom(rng, once, floor, 'rare', action.side, boost);
        return { item: twice ?? once };
      }
      case 'alchemy': {
        // "Upgrades a Normal or Magic item to a Rare item with 4 random modifiers"; "Current modifiers are not retained".
        if (item.rarity === 'rare') return { illegal: 'an Orb of Alchemy needs a Normal or Magic item (it is rare)' };
        let at: ItemState = { ...item, prefixes: [], suffixes: [] };
        for (let k = 0; k < R.alchemyMods; k++) at = this.addRandom(rng, at, 0, 'rare') ?? at;
        return at.prefixes.length + at.suffixes.length > 0 ? { item: { ...at, rarity: 'rare' } } : { illegal: 'no modifier can roll' };
      }
      case 'annul': {
        if (item.rarity === 'normal') return { illegal: 'an Annulment needs a Magic or Rare item' };
        if (action.light) {
          // Omen of Light: the next Annulment removes only a Desecrated modifier.
          for (const side of ['prefix', 'suffix'] as const) {
            const at = sideOf(item, side).findIndex((p) => this.isBoneMod(p) && !p.fractured);
            if (at >= 0) return { item: this.without(item, side, at) };
          }
          return { illegal: 'an Omen of Light needs a desecrated modifier to remove' };
        }
        const next = this.removeRandom(rng, item, action.side);
        return next ? { item: next } : { illegal: 'nothing removable' };
      }
      case 'chaos': {
        if (item.rarity !== 'rare') return { illegal: `a Chaos Orb needs a Rare item (it is ${item.rarity})` };
        const floor = R.floors.chaos[action.strength ?? 'base'];
        // The game's glossary, "Minimum Modifier Level": such an orb can't be used on an item below that level.
        if (floor > item.level) return { illegal: `this Chaos Orb needs item level ${floor} (the item is ${item.level})` };
        let mid: ItemState | undefined;
        if (action.whittle) {
          // Omen of Whittling: the lowest-level modifier goes; ties at random; a fractured mod never.
          const slots = this.removable(item);
          if (slots.length === 0) return { illegal: 'nothing removable' };
          const lvl = slots.map(([sd, i]) => this.levelOf(sideOf(item, sd)[i]!));
          const low = Math.min(...lvl);
          const tied = slots.filter((_, k) => lvl[k] === low);
          const [sd, i] = tied[Math.floor(rng() * tied.length)]!;
          mid = this.without(item, sd, i);
        } else {
          if (action.strength) return { illegal: 'a Greater or Perfect Chaos is played only with Whittling' };
          mid = this.removeRandom(rng, item, action.side);
        }
        if (!mid) return { illegal: 'nothing removable' };
        const next = this.addRandom(rng, mid, floor, 'rare');
        return { item: next ?? mid };
      }
      case 'fracture': {
        if (item.rarity !== 'rare') return { illegal: 'a Fracturing Orb needs a Rare item' };
        if (total < 4) return { illegal: `a Fracturing Orb needs at least 4 modifiers (it has ${total})` };
        if ([...item.prefixes, ...item.suffixes].some((p) => p.fractured)) return { illegal: 'a Fracturing Orb cannot be used on a fractured item' };
        const slots: [AffixType, number][] = [];
        for (const side of ['prefix', 'suffix'] as const) sideOf(item, side).forEach((p, i) => {
          if (!(R.fractureSkipsDesecrated && this.isBoneMod(p))) slots.push([side, i]);
        });
        if (slots.length < 4) return { illegal: `a Fracturing Orb needs at least 4 fracturable modifiers (it has ${slots.length})` };
        const [sd, at] = slots[Math.floor(rng() * slots.length)]!;
        const lock = (arr: readonly PlacedMod[]): PlacedMod[] => arr.map((p, i) => (i === at ? { ...p, fractured: true } : p));
        return { item: sd === 'prefix' ? { ...item, prefixes: lock(item.prefixes) } : { ...item, suffixes: lock(item.suffixes) } };
      }
      case 'forgemark': {
        // The Reforging Bench (1.0): the mark goes on one mod of a Rare; reforging swaps that mod for a random mod
        // of the base's normal pool at or above the mark's minimum modifier level, on whichever side has room,
        // fractured. Never on an item already holding a fractured mod, and never beside a crafted or desecrated
        // one (the maintainer's rulings, 2026-12-12). Read from the data file, not the engine's helpers.
        if (item.rarity !== 'rare') return { illegal: 'a Forgemark needs a Rare item' };
        const held = [...item.prefixes, ...item.suffixes];
        if (held.some((p) => p.fractured)) return { illegal: 'a Forgemark cannot be used on an item with a fractured modifier' };
        if (held.some((p) => this.isBoneMod(p))) return { illegal: 'the plan does not mark an item holding a desecrated modifier' };
        if (this.crafted(item) > 0 || held.some((p) => p.crafted)) return { illegal: 'the plan does not mark an item holding a crafted modifier' };
        const mark = REFORGE.forgemarks.find((m) => m.name === action.name);
        if (!mark) return { illegal: `no Forgemark named ${action.name}` };
        if (mark.strength !== action.strength) return { illegal: `${action.name} is not a ${action.strength} Forgemark` };
        if (!mark.categories.includes(item.base.category)) return { illegal: `${action.name} does not go on ${item.base.category}` };
        const cap = 'maxItemLevel' in mark ? mark.maxItemLevel : undefined;
        if (cap !== undefined && item.level > cap) return { illegal: `${action.name} works up to item level ${cap} (the item is ${item.level})` };
        // Several marks reforge at once (the game's text): each goes on its own mod, then each turns into its own new
        // mod, no family twice, every one fractured. One Forgemark per marked mod.
        let mid: ItemState = item;
        for (const on of [action.on, ...(action.alsoOn ?? [])]) {
          const spot = env.forgemarkSpot?.(mid, on);
          if (!spot) return { illegal: 'no modifier for the mark to go on' };
          mid = this.without(mid, spot.side, spot.index);
        }
        const lockLast = (arr: readonly PlacedMod[]): PlacedMod[] => arr.map((p, i) => (i === arr.length - 1 ? { ...p, fractured: true } : p));
        let landed: ItemState = mid;
        for (let k = 0; k < 1 + (action.alsoOn?.length ?? 0); k++) {
          const next = this.addRandom(rng, landed, mark.minModLevel, 'rare');
          if (!next) return { illegal: 'nothing can roll in its place' };
          const grew: AffixType = next.prefixes.length > landed.prefixes.length ? 'prefix' : 'suffix';
          landed = grew === 'prefix' ? { ...next, prefixes: lockLast(next.prefixes) } : { ...next, suffixes: lockLast(next.suffixes) };
        }
        return { item: landed };
      }
      case 'bloodmark': {
        // A Bloodvial at the Reforging Bench (1.0): put on a suffix of a Rare, reforged into one of its faction's
        // Bloodforged suffixes (the mods carrying the vial's tag, read from the base's pool), each as likely as the
        // next (assumed), fractured. Item level 65 at least; never on a fractured item; one per item.
        if (item.rarity !== 'rare') return { illegal: 'a Bloodvial needs a Rare item' };
        const held = [...item.prefixes, ...item.suffixes];
        if (held.some((p) => p.fractured)) return { illegal: 'a Bloodvial cannot be used on an item with a fractured modifier' };
        if (held.some((p) => this.isBoneMod(p))) return { illegal: 'the plan does not mark an item holding a desecrated modifier' };
        if (this.crafted(item) > 0 || held.some((p) => p.crafted)) return { illegal: 'the plan does not mark an item holding a crafted modifier' };
        const vial = REFORGE.bloodmarks.find((m) => m.name === action.name);
        if (!vial || vial.faction !== action.faction) return { illegal: `no Bloodvial named ${action.name} of ${action.faction}` };
        if (!vial.categories.includes(item.base.category)) return { illegal: `${action.name} does not go on ${item.base.category}` };
        if (item.level < vial.minModLevel) return { illegal: `Bloodforged mods need item level ${vial.minModLevel} (the item is ${item.level})` };
        const spot = env.forgemarkSpot?.(item, action.on);
        if (!spot || spot.side !== 'suffix') return { illegal: 'a Bloodvial goes on a suffix' };
        const mid = this.without(item, spot.side, spot.index);
        const taken = this.occupied(mid);
        const open = (item.base.pools.bloodforged?.[vial.faction]?.suffixes ?? []).map((id) => this.mod(id))
          .filter((m) => m.source === 'bloodforged')
          .filter((m) => !groupsOf(m).some((g) => taken.has(g)));
        if (open.length === 0) return { illegal: 'no Bloodforged mod can roll' };
        const pick = open[Math.floor(rng() * open.length)]!;
        return { item: { ...mid, suffixes: [...mid.suffixes, { modId: pick.id, tierName: pick.tiers[0]!.name, fractured: true }] } };
      }
      case 'essence': {
        // A regular Essence: Magic → Rare, its mod forced at the level bought, nothing removed.
        if (item.rarity !== 'magic') return { illegal: `a regular Essence needs a Magic item (it is ${item.rarity})` };
        const mod = this.mod(action.target);
        if (mod.source !== 'essence') return { illegal: `${mod.id} is not an essence modifier` };
        if (!this.offersEssence(item.base, mod.id)) return { illegal: `${mod.id} is not in this base's essence pool` };
        const tier = mod.tiers[action.tierIndex];
        if (!tier) return { illegal: 'no such essence level' };
        if (tier.ilvl > item.level) return { illegal: `the essence's level ${tier.ilvl} is above the item level ${item.level}` };
        if (sideOf(item, mod.type).length >= this.cap(item.base, 'rare', mod.type)) return { illegal: `no room for a ${mod.type}` };
        if (this.crafted(item) >= this.craftedCap(item.base)) return { illegal: 'the item already holds its crafted modifier' };
        if (groupsOf(mod).some((g) => this.occupied(item).has(g))) return { illegal: 'its group is on the item' };
        const got = this.attribute(rng, item, mod);
        return { item: this.place(item, got.type, { modId: got.id, tierName: got.tiers[action.tierIndex]!.name }, 'rare') };
      }
      case 'perfect-essence': {
        // A liquid emotion on a jewel is played as this move: a random modifier goes, its own comes on, Crafted (poe2db).
        // Not Potent Liquid Contempt nor Ferocity, which pick one of two.
        const via = action.via;
        if (via !== undefined && (item.base.emotions?.[action.target] !== via || item.base.pairedEmotions?.includes(via) === true)) return { illegal: `${via} is not emulated` };
        if (via !== undefined && action.side) return { illegal: 'no omen aims a liquid emotion' };
        if (item.rarity !== 'rare') return { illegal: `a Perfect Essence needs a Rare item (it is ${item.rarity})` };
        const mod = this.mod(action.target);
        if (via === undefined && mod.source !== 'perfect_essence') return { illegal: `${mod.id} is not a perfect essence modifier` };
        if (via === undefined && !this.offersEssence(item.base, mod.id)) return { illegal: `${mod.id} is not in this base's essence pool` };
        const tier = mod.tiers[0];
        if (!tier) return { illegal: 'the essence has no tier' };
        if (tier.ilvl > item.level) return { illegal: `the essence's level ${tier.ilvl} is above the item level ${item.level}` };
        const isMark = env.abyssMark !== undefined && mod.id === env.abyssMark;
        // Refused beside a desecrated modifier, even one it would take off (the maintainer, 2026-12-31).
        if (mod.family === MARK_FAMILY && [...item.prefixes, ...item.suffixes].some((p) => this.isBoneMod(p))) return { illegal: 'no Essence of the Abyss on an item holding a desecrated modifier' };
        // Refused beside a crafted modifier too, even one it would take off (the maintainer, 2026-12-31).
        if (this.crafted(item) >= this.craftedCap(item.base)) return { illegal: 'the item already holds its crafted modifier' };
        // Removes a random modifier (one side under a Crystallisation omen, and its own side where that is full: tried in
        // game 2026-12-31), then adds its own.
        const ownFull = !isMark && sideOf(item, mod.type).length >= this.cap(item.base, 'rare', mod.type);
        const mid = total === 0 ? item : this.removeRandom(rng, item, action.side ?? (ownFull ? mod.type : undefined));
        if (!mid) return { illegal: 'nothing removable' };
        // The Mark takes the removed mod's slot; any other essence goes on its own side.
        const side: AffixType = isMark
          ? (mid.suffixes.length < item.suffixes.length ? 'suffix' : mid.prefixes.length < item.prefixes.length ? 'prefix' : mod.type)
          : mod.type;
        if (!isMark && sideOf(mid, side).length >= this.cap(item.base, 'rare', side)) return { illegal: `no room for a ${side} after the removal` };
        if (!isMark && groupsOf(mod).some((g) => this.occupied(mid).has(g))) return { illegal: 'its group is on the item' };
        // The Essence of the Breach's mod comes fractured ("a new guaranteed Fractured Crafted modifier", 1.0).
        const locks = tier.name === 'Perfect Essence of the Breach';
        const got = isMark || via !== undefined ? mod : this.attribute(rng, mid, mod);
        return { item: this.place(mid, side, { modId: got.id, tierName: got.tiers[0]!.name, ...(locks ? { fractured: true } : {}), ...(via !== undefined ? { crafted: true } : {}) }, 'rare') };
      }
      case 'desecrate':
        if (action.over !== undefined) {
          // The game: "If modifiers are full then a random modifier is also removed." With a Necromancy omen its side
          // being full is enough, and the mod comes off that side (the maintainer, 2026-12-26).
          const sides: readonly AffixType[] = action.side ? [action.side] : ['prefix', 'suffix'];
          if (sides.some((sd) => sideOf(item, sd).length < this.cap(item.base, 'rare', sd))) return { illegal: 'a slot is free, so the bone removes nothing' };
          if ([...item.prefixes, ...item.suffixes].some((p) => this.isBoneMod(p))) return { illegal: 'the item already holds a desecrated modifier' };
          if ([...item.prefixes, ...item.suffixes].some((p) => this.isMark(p))) return { illegal: 'the bone replaces the Mark, so it removes nothing else' };
          const left = this.removeRandom(rng, item, action.side);
          if (!left) return { illegal: 'nothing removable' };
          const half = env.secondHalf?.(left);
          if (!half) return { illegal: 'the plan has no second half for this bone' };
          return this.desecrate(half.action, left, { ...env, ...(half.rerollAbove !== undefined ? { rerollAbove: half.rerollAbove } : {}) });
        }
        if (action.pend !== undefined) return { illegal: 'half a bone is not a move' };
        return this.desecrate(action, item, env);
      case 'lock':
        return this.lock(action, item, env);
      default:
        return { illegal: `move not emulated: ${(action as McAction).currency}` };
    }
  }

  /** "…of the Infinite" gives Strength, Dexterity or Intelligence: one the base's essences list and the item lacks, at random. */
  private attribute(rng: () => number, item: ItemState, mod: Mod): Mod {
    if (!mod.tiers[0]!.name.endsWith('Essence of the Infinite')) return mod;
    const taken = this.occupied(item);
    const all = [...item.base.pools.essence.prefixes, ...item.base.pools.essence.suffixes].map((id) => this.mod(id))
      .filter((m) => m.source === mod.source && m.tiers[0]!.name === mod.tiers[0]!.name && !groupsOf(m).some((g) => taken.has(g)));
    return all[Math.floor(rng() * all.length)]!;
  }

  private offersEssence(base: ItemBase, id: string): boolean {
    return base.pools.essence.prefixes.includes(id) || base.pools.essence.suffixes.includes(id);
  }

  /**
   * Hinekora's Lock: "Allows an item to foresee the result of the next Currency item used on it. Modifying the item
   * in any way removes the ability to foresee" (poe2db). The Lock goes on the item and is spent; the orb's own
   * result is shown, and the orb is used, and spent, only when that result is worth at most the plan's line
   * (`env.lockBar`). Otherwise it stays in the stash and the plan's fallback is played on the item as it is,
   * by its own dice (each currency foresees its own result, the wiki's reading). The preview does not cover the
   * Well of Souls reveal, so a Desecration is never previewed.
   */
  private lock(a: Extract<McAction, { currency: 'lock' }>, item: ItemState, env: EmulatorEnv): EmulatedMove {
    if (a.orb.currency === 'desecrate' as string) return { illegal: "Hinekora's Lock does not foresee the Well of Souls reveal" };
    if (env.lockBar === undefined || a.else === undefined) return { illegal: "a Lock played with no rule for its preview" };
    const seen = this.play(a.orb, item, env);
    if ('illegal' in seen) return seen;
    if (env.worth(seen.item) <= env.lockBar) return { ...seen, used: a.orb };
    const fb = this.play(a.else, item, env);
    return 'illegal' in fb ? fb : { ...fb, used: a.else };
  }

  /** A Mark of the Abyssal Lord a bone would replace. */
  private isMark(p: PlacedMod): boolean {
    return p.fractured !== true && this.mod(p.modId).family === MARK_FAMILY;
  }

  /** A Desecration: three different offers, the best kept (`worth`), one reroll with Abyssal Echoes. */
  private desecrate(a: Extract<McAction, { currency: 'desecrate' }>, held: ItemState, env: EmulatorEnv): EmulatedMove {
    const R = this.rules;
    if (held.rarity !== 'rare') return { illegal: 'a Desecration needs a Rare item' };
    if (a.gnawed && held.level > R.gnawedMaxLevel) return { illegal: `a Gnawed bone works up to item level ${R.gnawedMaxLevel}` };
    if (NO_BONE.has(held.base.category)) return { illegal: `no bone desecrates ${held.base.category}` };
    if (a.boss && !WEAPON_OR_JEWELLERY.has(held.base.category)) return { illegal: 'boss omens are Weapon or Jewellery only' };
    // "Desecrates a Rare Amulet, Ring or Belt with a chance for otherworldly modifiers" (poe2db, Altered Collarbone).
    if (a.altered && !['Amulets', 'Rings', 'Belts'].includes(held.base.category)) return { illegal: 'an Altered Collarbone desecrates an Amulet, Ring or Belt' };
    if (a.altered && (a.boss || a.ancient || a.gnawed)) return { illegal: 'an Altered Collarbone is its own bone: no grade, and no boss omen modelled' };
    // Told by its own family, not by what the solver says is a Mark: an item can come with one the plan never put on.
    const isMark = (p: PlacedMod): boolean => this.isMark(p);
    const marked = [...held.prefixes, ...held.suffixes].some(isMark);
    // The game refuses a Necromancy omen naming the side the Mark is not on (the maintainer, 2026-12-23); two crafting
    // tools say a marked item takes neither (docs/engineering-notes.md, essences), so none is accepted here.
    if (marked && a.side) return { illegal: 'no Necromancy omen on an item with the Mark of the Abyssal Lord' };
    if (a.mark && !marked) return { illegal: 'played as replacing a Mark, but the item holds none' };
    if ([...held.prefixes, ...held.suffixes].some((p) => this.isBoneMod(p))) return { illegal: 'the item already holds a desecrated modifier' };
    // The Mark of the Abyssal Lord is replaced by the bone's modifier.
    const item: ItemState = marked
      ? { ...held, prefixes: held.prefixes.filter((p) => !isMark(p)), suffixes: held.suffixes.filter((p) => !isMark(p)) }
      : held;
    const floor = Math.max(a.ancient ? R.ancientFloor : 0, marked ? Math.ceil((item.level * R.markPercent) / 100) : 0);
    const taken = this.occupied(item);
    const cands: { mod: Mod; side: AffixType; weight: number }[] = [];
    const openSides = (['prefix', 'suffix'] as const).filter((sd) => (!a.side || a.side === sd) && sideOf(item, sd).length < this.cap(item.base, 'rare', sd));
    for (const side of openSides) {
      const des = side === 'prefix' ? item.base.pools.desecrated.prefixes : item.base.pools.desecrated.suffixes;
      // An Altered Collarbone's draw holds the base's otherworldly mods too, at their own (assumed) weight.
      const otherworldly = a.altered ? (side === 'prefix' ? item.base.pools.altered?.prefixes : item.base.pools.altered?.suffixes) ?? [] : [];
      const ids = a.boss ? des : [...(side === 'prefix' ? item.base.pools.normal.prefixes : item.base.pools.normal.suffixes), ...des, ...otherworldly];
      for (const id of ids) {
        const mod = this.mod(id);
        if (a.boss && (mod.source !== 'desecrated' || !mod.tags.includes(BOSS_TAG[a.boss]!))) continue;
        // A tier rolls only at or under the item level, a boss's draw included.
        if (a.boss && !mod.tiers.some((t) => t.ilvl <= item.level)) continue;
        if (groupsOf(mod).some((g) => taken.has(g))) continue;
        const w = a.boss ? 1 : this.tiersAt(mod, floor, item.level).reduce((s, t) => s + t.weight, 0);
        if (w > 0) cands.push({ mod, side, weight: w });
      }
    }
    if (cands.length === 0) return { illegal: 'nothing can be desecrated onto this item' };
    // The side is settled when the bone is used; what is shown is of that side, a reroll included.
    const sides = [...new Set(cands.map((c) => c.side))];
    const settled = sides[Math.floor(env.rng() * sides.length)]!;
    const draw = (): ItemState[] => {
      let left = cands.filter((c) => c.side === settled);
      const shown: ItemState[] = [];
      for (let k = 0; k < R.offerCount && left.length > 0; k++) {
        const carved = left.filter((c) => c.mod.source === 'desecrated');
        const plain = left.filter((c) => c.mod.source !== 'desecrated');
        // The first is a desecrated one where the side has any, each other one is by `R.moreCarved`.
        const fromCarved = carved.length > 0 && (plain.length === 0 || k === 0 || env.rng() < R.moreCarved);
        const c = fromCarved ? carved[Math.floor(env.rng() * carved.length)]! : this.pick(env.rng, plain.length > 0 ? plain : carved)!;
        left = left.filter((x) => x !== c);
        const tier = a.boss ? c.mod.tiers.filter((t) => t.ilvl <= item.level).at(-1)! : this.pick(env.rng, this.tiersAt(c.mod, floor, item.level))!;
        shown.push(this.place(item, c.side, { modId: c.mod.id, tierName: tier.name, desecrated: true }, 'rare'));
      }
      return shown;
    };
    const best = (shown: ItemState[]): { item: ItemState; v: number } => {
      let kept = { item: shown[0]!, v: env.worth(shown[0]!) };
      for (const s of shown.slice(1)) { const v = env.worth(s); if (v < kept.v) kept = { item: s, v }; }
      return kept;
    };
    const first = best(draw());
    if (a.echoes && env.rerollAbove !== undefined && first.v > env.rerollAbove[settled]) {
      return { item: best(draw()).item, extra: env.rerollCost ?? 0 };
    }
    return { item: first.item };
  }
}
