// The numbers the game prints at the top of an item — Physical Damage, Critical Hit Chance, Attacks per Second,
// Armour, Evasion Rating, Energy Shield, Block chance — worked out from the base's own numbers and the item's LOCAL
// modifiers, plus the damage per second a trade listing shows. Pure: the data (each base's numbers, which rolled
// value of which modifier goes where) comes from `data/simple/item_stats.json` (tools/simple/item_stats.mjs).
//
// The formula, checked against real items the game copied (itemStats.test.ts):
//   damage     = round((base + added) × (1 + increased% / 100) × (1 + quality / 100))  — quality on Physical only;
//                Elemental and Chaos damage is the base's plus the added, as no local modifier increases it here;
//   attacks/s  = round2(1000 / attack time ms × (1 + increased attack speed% / 100));
//   crit       = round2((base % + the flat "+#% to Critical Hit Chance") × (1 + increased% / 100)) — 1.0's weapon crit
//                suffix is "#% increased Critical Hit Chance" (local); the flat one survives only on items rolled before;
//   defences   = round((base + flat) × (1 + increased% / 100) × (1 + quality / 100)), a hybrid "increased Armour
//                and Evasion" counting toward both;
//   block      = floor(base × (1 + increased% / 100));
//   DPS        = (min + max) / 2 × attacks per second, from the printed (rounded) numbers, as trade sites do.
// Quality multiplies rather than adds: a Warmonger Bow at +30% quality with 294% increased Physical Damage prints
// 471-763, and only (56+36) × 3.94 × 1.30 gives it. Path of Building computes items the same way (Item.lua).

export type StatKey =
  | 'physMin' | 'physMax' | 'fireMin' | 'fireMax' | 'coldMin' | 'coldMax' | 'lightningMin' | 'lightningMax'
  | 'chaosMin' | 'chaosMax' | 'physInc' | 'speedInc' | 'crit' | 'critInc'
  | 'armour' | 'evasion' | 'es' | 'ward' | 'armourInc' | 'evasionInc' | 'esInc' | 'wardInc' | 'blockInc';

export type DamageType = 'phys' | 'fire' | 'cold' | 'lightning' | 'chaos';
export const DAMAGE_TYPES: readonly DamageType[] = ['phys', 'fire', 'cold', 'lightning', 'chaos'];

/** A base's own numbers, as `item_stats.json` records them. */
export interface BaseStats {
  readonly phys?: readonly [number, number];
  readonly fire?: readonly [number, number];
  readonly cold?: readonly [number, number];
  readonly lightning?: readonly [number, number];
  readonly chaos?: readonly [number, number];
  /** Milliseconds per attack; present on every weapon that attacks. */
  readonly attackTime?: number;
  /** Critical Hit Chance in percent (10 = 10.00%). */
  readonly crit?: number;
  readonly armour?: number;
  readonly evasion?: number;
  readonly es?: number;
  readonly ward?: number;
  /** Block chance in percent. */
  readonly block?: number;
}

/** Where each rolled value of one modifier goes: one entry per value, `null` for a value the box does not show
 *  ("+# to Accuracy Rating" beside "#% increased Physical Damage"). */
export type StatSlots = readonly (readonly StatKey[] | null)[];

/** One modifier on the item: where its values go, and its rolled values (or, for a range, the roll to use). */
export interface StatRoll {
  readonly slots: StatSlots;
  readonly values: readonly number[];
}

export interface ItemStats {
  /** Per damage type the item deals, its printed min and max. */
  readonly damage: Partial<Record<DamageType, readonly [number, number]>>;
  readonly attacksPerSecond?: number;
  readonly crit?: number;
  readonly physDps?: number;
  /** Fire + Cold + Lightning. */
  readonly eleDps?: number;
  readonly chaosDps?: number;
  readonly totalDps?: number;
  readonly armour?: number;
  readonly evasion?: number;
  readonly es?: number;
  readonly ward?: number;
  readonly block?: number;
}

/** Round half up, as the game prints its numbers. A hair of tolerance so 1.155 (stored as 1.15499…) prints 1.16. */
const round = (x: number, places = 0): number => {
  const f = 10 ** places;
  return Math.floor(x * f + 0.5 + 1e-9) / f;
};

/** The item's numbers at `quality` (0–20 for a normal item), from its base and its local modifiers' values. */
export function itemStats(base: BaseStats, rolls: readonly StatRoll[], quality = 0): ItemStats {
  const sum: Partial<Record<StatKey, number>> = {};
  for (const r of rolls) {
    r.slots.forEach((keys, i) => {
      const v = r.values[i];
      if (!keys || v === undefined) return;
      for (const k of keys) sum[k] = (sum[k] ?? 0) + v;
    });
  }
  const s = (k: StatKey): number => sum[k] ?? 0;
  const q = 1 + quality / 100;
  const out: { -readonly [K in keyof ItemStats]: ItemStats[K] } = { damage: {} };
  const damage: Partial<Record<DamageType, readonly [number, number]>> = {};

  if (base.attackTime !== undefined) {
    out.attacksPerSecond = round((1000 / base.attackTime) * (1 + s('speedInc') / 100), 2);
    out.crit = round(((base.crit ?? 0) + s('crit')) * (1 + s('critInc') / 100), 2);
    for (const t of DAMAGE_TYPES) {
      const own = base[t] ?? [0, 0];
      let lo = own[0] + s(`${t}Min`);
      let hi = own[1] + s(`${t}Max`);
      if (t === 'phys') {
        const m = (1 + s('physInc') / 100) * q;
        lo = round(lo * m);
        hi = round(hi * m);
      }
      if (hi > 0) damage[t] = [lo, hi];
    }
    out.damage = damage;
    const aps = out.attacksPerSecond;
    const dps = (t: DamageType): number => {
      const d = damage[t];
      return d ? ((d[0] + d[1]) / 2) * aps : 0;
    };
    out.physDps = dps('phys');
    out.eleDps = dps('fire') + dps('cold') + dps('lightning');
    out.chaosDps = dps('chaos');
    out.totalDps = out.physDps + out.eleDps + out.chaosDps;
  }

  const defence = (flat: number, inc: number): number => round(flat * (1 + inc / 100) * q);
  if (base.armour || s('armour')) out.armour = defence((base.armour ?? 0) + s('armour'), s('armourInc'));
  if (base.evasion || s('evasion')) out.evasion = defence((base.evasion ?? 0) + s('evasion'), s('evasionInc'));
  if (base.es || s('es')) out.es = defence((base.es ?? 0) + s('es'), s('esInc'));
  if (base.ward || s('ward')) out.ward = defence((base.ward ?? 0) + s('ward'), s('wardInc'));
  if (base.block) out.block = Math.floor(base.block * (1 + s('blockInc') / 100) + 1e-9);
  return out;
}

/** A modifier tier's rolled ranges ([low, high] per value) as the two extremes to compute: every value at its low
 *  end, then every value at its high end. */
export interface StatRange {
  readonly slots: StatSlots;
  readonly ranges: readonly (readonly [number, number])[];
}

/**
 * The item's numbers from its worst rolls to its best: `low` with every modifier at the bottom of its range, `high`
 * at the top. Every number the box shows only grows with a roll, so these bound every item the plan can make.
 * A modifier with a known roll passes it as a range of one value.
 */
export function itemStatsRange(base: BaseStats, mods: readonly StatRange[], quality = 0): { low: ItemStats; high: ItemStats } {
  const at = (end: 'low' | 'high'): StatRoll[] => mods.map((m) => ({
    slots: m.slots,
    values: m.ranges.map((r) => (end === 'low' ? Math.min(r[0], r[1]) : Math.max(r[0], r[1]))),
  }));
  return { low: itemStats(base, at('low'), quality), high: itemStats(base, at('high'), quality) };
}

/** True when a modifier moves any number the box shows. */
export const movesStats = (slots: StatSlots | undefined): boolean => !!slots && slots.some((k) => k !== null && k.length > 0);
