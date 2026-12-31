// The action space's Rust port (packages/optimizer-rs/src/space.rs), checked move family by move family against
// the TypeScript it ports (markovActions.ts `createActionSpace`).
//
// The Rust works out a move's outcomes from the state; every number that comes from the game's data (a position's
// tier weights, a pool's weight with some families taken, the level shares of junk) it asks of the very function the
// TypeScript move building calls, handed over as a `SpaceHost`. While the port is incomplete it runs as a SHADOW:
// with `rustShadow` on, each ported move is worked out both ways and any difference in a single outcome, its order or
// the last bit of its probability throws.

import { Arena, hostRef, kernelExports, spaceHosts, type SpaceHost } from './rustKernel.ts';
import type { Dist, McRarity, McState, McTarget, StateEncoder } from './markovState.ts';
import type { ItemBase, Mod, PatchData } from '../../engine/src/types.ts';
import type { DesecrationBossOmen } from '../../engine/src/probability.ts';
import { rollsAtItemLevel } from '../../engine/src/probability.ts';
import { familiesOf, familyKey, modTierWeight } from '../../engine/src/pool.ts';
import type { OfferMods } from './markovActions.ts';
import { bitsOf } from './markovMovesTap.ts';
import { kernel } from './linearKernel.ts';

/** The facts an action space's moves read that do not change from state to state. */
export interface RustSpaceSpec {
  readonly n: number;
  /** Each position's side. */
  readonly side: readonly ('prefix' | 'suffix')[];
  /** `rollable(list[i])`. */
  readonly rollable: readonly boolean[];
  /** Per position, the positions sharing a family with it, as a mask. */
  readonly conflict: readonly number[];
  /** `list[i].fractured`. */
  readonly fractured: readonly boolean[];
  readonly capPrefix: number;
  /** What each side holds while Magic (`magicLimits`). */
  readonly magicPrefix: number;
  readonly magicSuffix: number;
  readonly capSuffix: number;
  readonly junkFamilies: boolean;
  /** The Whittling lines' count (`K`). */
  readonly lines: number;
  readonly flagK: number;
  readonly blockedK: number;
  readonly afterFracture: boolean;
  /** The canonicalising encoder's classes and lines (`encoderShapes`). */
  readonly classes: readonly (readonly number[])[];
  readonly canonLines: number;
  /** The Whittling level lines (`lines`), and each position's accepted level (`whittle.levels`; none: infinite). */
  readonly lineLevels: readonly number[];
  readonly levels: readonly number[];
  readonly alchemyMods: number;
  /** Per position: its members' desecrated-pool kind (0 none, 1 all, 2 some). */
  readonly desecrated: readonly number[];
  /** Per position: whether its Perfect Essence's tier, and its regular Essence's chosen level, roll at the item's level. */
  readonly perfectOk: readonly boolean[];
  readonly essenceOk: readonly boolean[];
  /** Per position, the other attributes its essence can give (`essenceLands`), as a mask. */
  readonly essenceRivals: readonly number[];
  /** The positions an essence places, as a mask. */
  readonly essenceMask: number;
  readonly craftedCap: number | undefined;
  readonly fracture: boolean;
  /** The desecration tables, as space_new reads them (lib.rs `read_bones`). */
  readonly bones: readonly number[];
}

/**
 * The classes and lines each `encoderFor` (markovSymmetry.ts) encoder was made from, so the Rust can build the same
 * one. An encoder not in here (`encodeState` itself) rearranges nothing.
 */
export const encoderShapes = new WeakMap<StateEncoder, { readonly classes: readonly (readonly number[])[]; readonly lines: number }>();

const BOSSES = ['blackblooded', 'liege', 'sovereign'] as const;

/** Move families, as space.rs numbers them in `space_dist`. */
export const OP_ADD = 0;
export const OP_REMOVE = 1;
export const OP_LIGHT = 2;
export const OP_CHAOS = 3;
export const OP_TWO_ADDS = 4;
export const OP_ALCHEMY = 5;
export const OP_WHITTLED_CHAOS = 6;
export const OP_FRACTURE = 7;
export const OP_PERFECT_ESSENCE = 8;
export const OP_ESSENCE = 9;
export const OP_CONTEMPT = 10;
export const OP_PAIR = 11;
export const OP_MARK = 12;
export const OP_BOSS = 13;
export const OP_BONE = 14;
export const OP_FORGEMARK = 15;
export const OP_BLOODMARK = 16;
/** Several Forgemarks reforged at once (`multiForgemarkOutcomes`): `a` the spots (rustProgram.ts `marksCode`), `b` the floor. */
export const OP_MULTI_FORGEMARK = 20;
/** `McState.mark` and `pend` as one number, as the module reads them (state.rs): 0 none, 1 a Mark, 2 + `pend`. */
export const markWord = (s: McState): number => (s.pend !== undefined ? 2 + s.pend : s.mark ? 1 : 0);
export const bossCode = (b: DesecrationBossOmen): number => BOSSES.indexOf(b);

const SIDE_CODE = { prefix: 0, suffix: 1 } as const;
const RARITY_CODE: Record<McRarity, number> = { normal: 0, magic: 1, rare: 2 };
/** A side omen's side, or none (space.rs `ANY_SIDE`). */
export const sideCode = (sd: 'prefix' | 'suffix' | undefined): number => (sd === undefined ? 2 : SIDE_CODE[sd]);
export const rarityCode = (r: McRarity): number => RARITY_CODE[r];

/**
 * Whether ported moves are checked against the Rust as they are built: set by the checker and tests, or by
 * RUST_SHADOW=1 in Node's environment (which reaches the solve's worker threads too).
 */
export function rustShadow(): boolean {
  const g = globalThis as { __poeRustShadow?: boolean; process?: { env?: Record<string, string | undefined> } };
  return g.__poeRustShadow === true || g.process?.env?.RUST_SHADOW === '1';
}
export function setRustShadow(on: boolean): void {
  (globalThis as { __poeRustShadow?: boolean }).__poeRustShadow = on;
}
/**
 * Whether the solve's moves are built by the Rust (rustProgram.ts `RustMoves.build`) rather than the TypeScript. They
 * follow the linear solves' choice (linearKernel.ts: `?solver=ts|rust` on the page, the Rust by default), so one switch
 * picks the whole solver; `setRustMoves` (tests, the checker) or RUST_MOVES=1 / 0 in Node's environment overrides it.
 */
export function rustMovesOn(): boolean {
  const g = globalThis as { __poeRustMoves?: boolean | undefined; process?: { env?: Record<string, string | undefined> } };
  if (g.__poeRustMoves !== undefined) return g.__poeRustMoves;
  const env = g.process?.env?.RUST_MOVES;
  if (env === '1' || env === '0') return env === '1';
  return kernel().name === 'rust';
}
/** On, off, or (undefined) following the linear solves' choice again. */
export function setRustMoves(on: boolean | undefined): void {
  (globalThis as { __poeRustMoves?: boolean | undefined }).__poeRustMoves = on;
}
/** How many moves the shadow has checked, by family: the checker reports it, so a family never reached is seen. */
export const shadowChecks = new Map<string, number>();
/**
 * Every difference or failure the shadow met. It throws at each one too, but a solve can catch an error (a gate that
 * falls back to a smaller solve) and carry on, so the checker and the tests read this as well.
 */
export const shadowFailures: string[] = [];

/** A `Dist` as `space_dist` writes one. */
export function distText(d: Dist): string {
  let t = '';
  for (const [k, p] of d) t += `${k}@${bitsOf(p)}\n`;
  return t;
}

/** Lets a space go in the module once its RustSpace is collected, where nothing called `free` (a solve that failed). */
interface Reaped { readonly id: number; readonly life: { freed: boolean } }
// (Typed here: the package's library predates FinalizationRegistry.)
const Registry = (globalThis as { FinalizationRegistry?: new (cb: (held: Reaped) => void) => { register(target: object, held: Reaped): void } })
  .FinalizationRegistry;
const spaceReaper = Registry === undefined ? undefined
  : new Registry(({ id, life }) => {
    if (life.freed) return;
    life.freed = true;
    kernelExports().space_free(id);
    spaceHosts.delete(id);
  });

export class RustSpace {
  readonly id: number;
  /** Its host, held here (the module's table holds it weakly): the two are collected together. */
  readonly host: SpaceHost;
  private readonly life = { freed: false };
  /** Let go (`free`): its number may already name another space. */
  get freed(): boolean { return this.life.freed; }
  constructor(spec: RustSpaceSpec, host: SpaceHost) {
    const words: number[] = [
      spec.n, spec.capPrefix, spec.capSuffix, spec.junkFamilies ? 1 : 0, spec.lines, spec.flagK, spec.blockedK,
      spec.afterFracture ? 1 : 0, spec.canonLines, spec.classes.length, spec.magicPrefix, spec.magicSuffix,
    ];
    for (const c of spec.classes) words.push(c.length, ...c);
    for (let i = 0; i < spec.n; i++) words.push(SIDE_CODE[spec.side[i]!], spec.rollable[i] ? 1 : 0, spec.conflict[i]! >>> 0, spec.fractured[i] ? 1 : 0);
    const level = (x: number | undefined): number => {
      if (x === undefined || !Number.isFinite(x)) return 0xffffffff;
      if (!Number.isInteger(x) || x < 0 || x >= 0xffffffff) throw new Error(`level ${x} is not a whole item level`);
      return x;
    };
    for (let b = 0; b < spec.lines; b++) words.push(level(spec.lineLevels[b]));
    for (let i = 0; i < spec.n; i++) words.push(level(spec.levels[i]));
    words.push(spec.alchemyMods);
    for (let i = 0; i < spec.n; i++) words.push(spec.desecrated[i]!, spec.perfectOk[i] ? 1 : 0, spec.essenceOk[i] ? 1 : 0, spec.essenceRivals[i]! >>> 0);
    words.push(spec.essenceMask >>> 0, spec.craftedCap ?? 0xffffffff, spec.fracture ? 1 : 0);
    words.push(...spec.bones);
    const k = kernelExports();
    const a = new Arena(k);
    try {
      this.id = k.space_new(a.putU32(words.length, Uint32Array.from(words)), words.length);
    } finally {
      a.free();
    }
    this.host = host;
    spaceHosts.set(this.id, hostRef(host));
    spaceReaper?.register(this, { id: this.id, life: this.life });
  }

  /** One move's outcomes from `s`, as `distText` spells them. `cur`: the expanding state's fracture and unknown mark. */
  dist(op: number, s: McState, cur: { readonly frac: number; readonly unknown: boolean }, x: number, y: number, z: number): string {
    const k = kernelExports();
    const a = new Arena(k);
    try {
      const f = new BigUint64Array(13);
      const g = [s.present, s.blocked, s.jp, s.js, s.flagged, RARITY_CODE[s.rarity], s.extra ?? 0, s.lo ?? 0, s.frac ?? 0,
        s.unknown ? 1 : 0, markWord(s), cur.frac, cur.unknown ? 1 : 0];
      g.forEach((v, j) => { f[j] = BigInt.asUintN(64, BigInt(v)); });
      const sp = a.putU64(f);
      for (let cap = 4096; ; cap *= 4) {
        const out = a.putU32(Math.ceil(cap / 4));
        const len = k.space_dist(this.id, sp, op, x, y, z, out, cap);
        if (len <= cap) return new TextDecoder().decode(a.bytes(out, len).slice());
      }
    } catch (e) {
      // A trap in the module (a Rust panic) is logged as well as thrown, for the same reason as a difference.
      const message = `Rust move family ${op} failed at ${JSON.stringify(s)}: ${String(e)}`;
      console.error(message);
      shadowFailures.push(message);
      throw e;
    } finally {
      a.free();
    }
  }

  /** Hands the module the space's moves (rustProgram.ts `programWords`) and its restart's outcome keys. */
  program(words: Float64Array, restartKeys: readonly string[]): void {
    const k = kernelExports();
    const a = new Arena(k);
    try {
      const text = new TextEncoder().encode(restartKeys.join('\n'));
      const w = a.putF64(words.length, words);
      const t = a.putU32(Math.ceil(text.length / 4));
      a.bytes(t, text.length).set(text);
      k.space_program(this.id, w, words.length, t, text.length, restartKeys.length);
    } finally {
      a.free();
    }
  }

  /** A state's moves (`withLock(actionsOf(s))`), as rustProgram.ts `describeDefs` spells them. */
  defs(s: McState): string {
    const k = kernelExports();
    const a = new Arena(k);
    try {
      const f = new BigUint64Array(11);
      const g = [s.present, s.blocked, s.jp, s.js, s.flagged, RARITY_CODE[s.rarity], s.extra ?? 0, s.lo ?? 0, s.frac ?? 0,
        s.unknown ? 1 : 0, markWord(s)];
      g.forEach((v, j) => { f[j] = BigInt.asUintN(64, BigInt(v)); });
      const sp = a.putU64(f);
      for (let cap = 1 << 16; ; cap *= 4) {
        const out = a.putU32(Math.ceil(cap / 4));
        const len = k.space_defs(this.id, sp, out, cap);
        if (len <= cap) return new TextDecoder().decode(a.bytes(out, len).slice());
      }
    } catch (e) {
      const message = `Rust moves failed at ${JSON.stringify(s)}: ${String(e)}`;
      console.error(message);
      shadowFailures.push(message);
      throw e;
    } finally {
      a.free();
    }
  }

  /**
   * A state's moves compiled for the solve (build.rs): the moves (10 numbers each, `MoveIn`'s fields with the action
   * by its program number), outcomes and odds, as views of the module's memory valid until its next call; undefined
   * where a move leads outside the lattice.
   */
  build(s: McState, restartable: boolean, own: number): { readonly moves: Float64Array; readonly to: Int32Array; readonly prob: Float64Array } | undefined {
    const k = kernelExports();
    const a = new Arena(k);
    try {
      const f = new BigUint64Array(11);
      const g = [s.present, s.blocked, s.jp, s.js, s.flagged, RARITY_CODE[s.rarity], s.extra ?? 0, s.lo ?? 0, s.frac ?? 0,
        s.unknown ? 1 : 0, markWord(s)];
      g.forEach((v, j) => { f[j] = BigInt.asUintN(64, BigInt(v)); });
      const count = k.space_build(this.id, a.putU64(f), restartable ? 1 : 0, own);
      if (count < 0) return undefined;
      const len = k.built_len();
      const buf = k.memory.buffer;
      return {
        moves: new Float64Array(buf, k.built_moves(), count * 10),
        to: new Int32Array(buf, k.built_to(), len),
        prob: new Float64Array(buf, k.built_prob(), len),
      };
    } finally {
      a.free();
    }
  }

  /** Forgets the lattice numbers it has met, for a new build. */
  resetLattice(): void {
    kernelExports().space_lattice_reset(this.id);
  }

  free(): void {
    if (this.life.freed) return;
    this.life.freed = true;
    kernelExports().space_free(this.id);
    spaceHosts.delete(this.id);
  }
}

/** Throws unless the Rust's outcomes are the TypeScript's, outcome for outcome and bit for bit (and `tail` with them). */
export function checkShadow(family: string, what: () => string, ts: Dist, rust: string, tail = ''): void {
  checkText(family, what, distText(ts) + tail, rust);
}

/** Throws unless the Rust's text is the TypeScript's (recorded as `checkShadow` records it). */
export function checkText(family: string, what: () => string, mine: string, rust: string): void {
  if (mine !== rust) {
    const e = new Error(`Rust ${family} differs at ${what()}\nTypeScript:\n${mine}Rust:\n${rust}`);
    // Logged as well as thrown: a caller that catches errors (a gate falling back to a smaller solve) must not hide it.
    console.error(e.message);
    shadowFailures.push(e.message);
    throw e;
  }
  shadowChecks.set(family, (shadowChecks.get(family) ?? 0) + 1);
}

/** What `shadowFor` needs from the action space it shadows: its facts, and the functions its moves call. */
export interface ShadowInputs {
  readonly data: PatchData;
  readonly level: number;
  readonly pools: ItemBase['pools'];
  readonly list: readonly McTarget[];
  readonly sameSide: readonly (readonly Mod[] | undefined)[];
  readonly blocks: ReadonlyMap<string, number>;
  readonly bossPool: Readonly<Record<DesecrationBossOmen, { readonly prefix: readonly string[]; readonly suffix: readonly string[] }>>;
  readonly desecratable: boolean;
  readonly capPrefix: number;
  /** What each side holds while Magic (`magicLimits`). */
  readonly magicPrefix: number;
  readonly magicSuffix: number;
  readonly capSuffix: number;
  readonly junkFamilies: boolean;
  readonly lines: number;
  readonly flagK: number;
  readonly blockedK: number;
  readonly afterFracture: boolean;
  readonly shape: { readonly classes: readonly (readonly number[])[]; readonly lines: number } | undefined;
  readonly lineLevels: readonly number[];
  readonly levels: readonly number[];
  readonly alchemyMods: number;
  readonly perfectOk: readonly boolean[];
  readonly essenceOk: readonly boolean[];
  /** Per position, the other attributes its essence can give (`essenceLands`), as a mask. */
  readonly essenceRivals: readonly number[];
  readonly essenceMask: number;
  readonly craftedCap: number | undefined;
  readonly fracture: boolean;
  /** Questions 0-2, 4 and shares 10, 11, 14 (space.rs `F_*`, `S_*`): the move building's own functions. */
  readonly host: SpaceHost;
  /** `poolMemo.poolWeight(ids, floor, mask, 0)`. */
  readonly poolWeight: (ids: readonly string[], floor: number, mask: number) => number;
  readonly boneShares: (sd: 'prefix' | 'suffix', floor: number, only: string | undefined, altered: boolean) => readonly number[];
  readonly modOffShares: (mod: Mod, from: number, to: number, floor: number) => readonly number[];
}

const NO_MOD = 0xffffffff;
const NO_IDS: readonly string[] = [];

/** The Rust twin of one action space, made on its first use (so a space never asked costs nothing). */
export function shadowFor(inputs: () => ShadowInputs): () => RustSpace {
  let made: RustSpace | undefined;
  return () => {
    // Made again after `free`: a space let go may be asked again (another build over the same action space).
    if (made && !made.freed) return made;
    const x = inputs();
    const { list, data } = x;
    const n = list.length;
    const families = list.map((t) => familiesOf(t.mods[0]!.mod));
    /** The positions whose representative shares a family with `fams`, as a mask. */
    const conflictOf = (fams: readonly string[], not = -1): number => {
      let m = 0;
      for (let j = 0; j < n; j++) if (j !== not && families[j]!.some((f) => fams.includes(f))) m |= 1 << j;
      return m >>> 0;
    };
    // The mods the Rust names by number, in the order first met.
    const mods: Mod[] = [];
    const index = new Map<Mod, number>();
    const modIdx = (m: Mod): number => {
      let k = index.get(m);
      if (k === undefined) { k = mods.length; mods.push(m); index.set(m, k); }
      return k;
    };
    /** A desecrated mod: dealt by its own odds, not by weight (bone.ts). */
    const carved = (m: Mod): number => (m.source === 'desecrated' ? 1 : 0);
    const bones: number[] = [x.desecratable ? 1 : 0];
    list.forEach((t, i) => {
      const src = t.mods[0]!.mod.source;
      bones.push(src === 'normal' || src === 'desecrated' ? 1 : 0, t.mods.some((m) => m.mod.bone === 'altered') ? 1 : 0);
      bones.push(t.mods.length);
      for (const m of t.mods) bones.push(modIdx(m.mod), m.minIndex, carved(m.mod));
      const sibs = x.sameSide[i] ?? [];
      bones.push(sibs.length);
      for (const m of sibs) bones.push(modIdx(m), m.tiers.length, m.bone === 'altered' ? 1 : 0, carved(m));
    });
    const listIds = new Set(list.flatMap((t) => t.mods.map((m) => m.mod.id)));
    const wantedBy = (id: string): number => {
      let m = 0;
      list.forEach((t, i) => { if (t.mods.some((c) => c.mod.id === id) || (x.sameSide[i] ?? []).some((c) => c.id === id)) m |= 1 << i; });
      return m >>> 0;
    };
    const poolIds = (a: number): readonly string[] => {
      const sd = (a & 1) === 0 ? 'prefixes' : 'suffixes';
      const pool = a >> 1;
      return pool === 0 ? x.pools.normal[sd] : pool === 1 ? x.pools.desecrated[sd] : x.pools.altered?.[sd] ?? NO_IDS;
    };
    const keys = new Map<string, number>();
    const famsOf: ReadonlySet<string>[] = [];
    const familyIdx = (m: Mod): number => {
      const k = x.junkFamilies ? familyKey(m) : m.id;
      if (!keys.has(k)) { keys.set(k, keys.size); famsOf.push(new Set([k, ...(x.junkFamilies ? familiesOf(m) : [])])); }
      return keys.get(k)!;
    };
    for (let sd = 0; sd < 2; sd++) {
      const normal = new Set(poolIds(sd));
      for (let pool = 0; pool < 3; pool++) {
        const ids = poolIds(sd + 2 * pool);
        bones.push(ids.length);
        for (const id of ids) {
          const mod = data.mods.get(id);
          bones.push(mod ? modIdx(mod) : NO_MOD, mod ? conflictOf(familiesOf(mod)) : 0, listIds.has(id) ? 1 : 0, wantedBy(id), normal.has(id) ? 1 : 0, mod ? familyIdx(mod) : 0, mod ? carved(mod) : 0);
        }
      }
    }
    // By family number, every family it shares a group with, itself too: a junk mod held shuts them all out of an offer.
    bones.push(famsOf.length);
    for (const own of famsOf) {
      const shut = famsOf.flatMap((o, k) => ([...o].some((f) => own.has(f)) ? [k] : []));
      bones.push(shut.length, ...shut);
    }
    for (const boss of BOSSES) {
      for (const sd of ['prefix', 'suffix'] as const) {
        const ids = x.bossPool[boss][sd];
        bones.push(ids.length);
        for (const id of ids) {
          const mod = data.mods.get(id)!;
          const at = list.findIndex((t) => t.mods.some((m) => m.mod.id === id));
          bones.push(modIdx(mod), conflictOf(familiesOf(mod)), rollsAtItemLevel(mod, x.level) ? 1 : 0, at >>> 0, (x.blocks.get(id) ?? -1) >>> 0);
        }
      }
    }
    const host: { -readonly [K in keyof SpaceHost]: SpaceHost[K] } = {
      num: (f, a, b, c) => {
        if (f === 3) return x.poolWeight(poolIds(a), b, c);
        if (f === 5) return modTierWeight(mods[a]!, b, x.level, c);
        return x.host.num(f, a, b, c);
      },
      shares: (f, a, b, c) => {
        if (f === 12) return x.boneShares((a & 1) === 0 ? 'prefix' : 'suffix', b, c === NO_MOD ? undefined : mods[c]!.id, (a & 2) !== 0);
        if (f === 13) return x.modOffShares(mods[a]!, 0, b, c);
        return x.host.shares(f, a, b, c);
      },
      worth: (kind, key) => x.host.worth?.(kind, key) ?? NaN,
    };
    made = new RustSpace({
      n, side: list.map((t) => t.type), rollable: list.map((t) => t.mods[0]!.mod.source === 'normal'),
      conflict: families.map((fi, i) => conflictOf(fi, i)),
      fractured: list.map((t) => t.fractured),
      capPrefix: x.capPrefix, capSuffix: x.capSuffix, magicPrefix: x.magicPrefix, magicSuffix: x.magicSuffix, junkFamilies: x.junkFamilies, lines: x.lines, flagK: x.flagK,
      blockedK: x.blockedK, afterFracture: x.afterFracture, classes: x.shape?.classes ?? [], canonLines: x.shape?.lines ?? 0,
      lineLevels: x.lineLevels, levels: x.levels, alchemyMods: x.alchemyMods,
      desecrated: list.map((t) => {
        const des = t.mods.filter((m) => m.mod.source === 'desecrated').length;
        return des === 0 ? 0 : des < t.mods.length ? 2 : 1;
      }),
      perfectOk: x.perfectOk, essenceOk: x.essenceOk, essenceRivals: x.essenceRivals, essenceMask: x.essenceMask, craftedCap: x.craftedCap, fracture: x.fracture,
      bones,
    }, host);
    return made;
  };
}

/** A weighted offer's candidate mods as `space_dist` writes them after its outcomes (markovMovesTap.ts's spelling). */
export function offerText(o: OfferMods | undefined): string {
  if (!o) return '';
  const atoms = o.atoms.map((a) => `${bitsOf(a.m)}/${a.side + (a.carved ? 2 : 0)}[${a.outs.map(([k, p]) => `${k}@${bitsOf(p)}`).join(',')}]`).join(';');
  const scen = o.scenarios.map((sc) => `${bitsOf(sc.p)}/${sc.side}/${sc.drop.join('.')}`).join(';');
  return `#atoms=${atoms}\n#scen=${scen}\n`;
}
