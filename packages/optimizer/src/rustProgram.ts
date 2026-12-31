// The action space's moves, in the order `actionsOf` (markovActions.ts) pushes them, laid out for the Rust port
// (packages/optimizer-rs/src/actions.rs) to walk state by state: every move a state could be offered, with what it
// costs, whether the player may play it, and the test on the state that decides whether it is offered there.
//
// It mirrors `actionsOf`'s loops statement for statement, building each action exactly as they build it (the same
// fields in the same order, so the same JSON): everything here is fixed for the space; what depends on the state
// (the gates) is the Rust's. The move checker compares the two moves for moves (rustSpace.ts, `rustShadow`).

import type { McAction, ActionDef } from './markovActions.ts';
import type { Dist, McState } from './markovState.ts';
import { checkText, type RustSpace } from './rustSpace.ts';
import type { MoveIn } from './markovMoves.ts';
import { bitsOf } from './markovMovesTap.ts';

/** Which states an entry belongs to. */
export const PATH_MARK = 0;
export const PATH_NORMAL = 1;
export const PATH_MAGIC = 2;
export const PATH_RARE = 3;
/** Halfway through a bone on a full item (`McState.pend`). */
export const PATH_PEND = 4;

/** The state's test for an entry (actions.rs `G_*`). */
export const G_NONE = 0;
/** At least two slots open (`openSlots`). */
export const G_OPEN2 = 1;
/** A Whittled Chaos: offered where Whittling can read levels, and below what it is worth (`whittle.worth`). */
export const G_WHITTLE = 2;
/** An Essence of the Abyss asked for by its own Mark: no desecrated mod on the item. */
export const G_NO_BONE = 3;
/** A liquid emotion: no crafted mod on the item. */
export const G_NO_EXTRA = 4;
/** A Forgemark or Bloodvial on `on`: nothing fractured, and that mod on the item. */
export const G_MARK_ON = 5;
/** A Forgemark on `on`: as `G_MARK_ON`, and no wanted mod on the item yet (markovActions.ts, 2026-12-16). */
export const G_MARK_FIRST = 6;
/** A bone on a full item: no desecrated mod, and side `gateArg & 3` (0, 1) full, or both (2), and position `(gateArg >> 2) - 1`,
 *  the Mark the item came with, not on it (0: it came with none). */
export const G_FULL = 7;
/** The second half of bone number `gateArg` on a full item. */
export const G_PEND = 8;
/** A bone while the item bears no Mark it came with: position `gateArg` is not on the item. */
export const G_UNMARKED = 9;
/** A bone replacing that Mark: position `gateArg` is on the item and not locked. It is played on the item without it. */
export const G_MARKED = 10;

/** The move's outcomes (space_dist's ops, and three of the program's own). */
export const OP_RESTART = 17;
export const OP_EMOTION = 18;
export const OP_CATALYSTS = 19;
/** Several Forgemarks at once, one entry per strength: the Rust lists the state's sets of spots (`forgemarkSpots`). */
export const OP_MARKS = 21;
/** A bone on a full item: `removeOutcomes(s, side = a)`, each half-done for bone number `b` (`withPend`). */
export const OP_OVER = 22;

/** How a move's pool is read (`push`'s `asked`). */
export const POOL_NONE = 0;
export const POOL_WEIGHTED = 1;
export const POOL_BOSS = 2;

export interface ProgramEntry {
  readonly path: number;
  readonly gate: number;
  readonly gateArg: number;
  readonly op: number;
  readonly a: number;
  readonly b: number;
  readonly c: number;
  /** Index into the program's actions. */
  readonly action: number;
  /** The action it is played as: a catalyst's Exalt played with the catalyst; else `action`. */
  readonly alias: number;
  readonly offer?: number;
  readonly reroll?: number;
  readonly pool: number;
}

/** One action of the space: what the player plays, and how `push` and `withLock` read it. */
export interface ProgramAction {
  readonly action: McAction;
  readonly cost: number;
  /** `allowsAction` and priced (`stepIsPriced`), or a restart. */
  readonly available: boolean;
  /** `isLockable`: a Lock can go before it. Its Lock move's index in the actions (-1: none). */
  readonly lockAs: number;
}

/** A catalysing Exalt's inner space (by its number in the module) and its Exalts, in the outer program's actions. */
export interface ProgramCatalyst {
  readonly space: number;
  readonly entries: ProgramEntry[];
}

export interface Program {
  readonly entries: ProgramEntry[];
  readonly catalysts: ProgramCatalyst[];
  readonly actions: ProgramAction[];
  /** By `JSON.stringify(action)`: each action once. */
  readonly index: Map<string, number>;
  /** Several Forgemarks' actions (`OP_MARKS`): the spots (`marksCode`), the strength's number, the action. */
  readonly marks: { readonly code: number; readonly strength: number; readonly action: number }[];
}

export function emptyProgram(): Program {
  return { entries: [], catalysts: [], actions: [], index: new Map(), marks: [] };
}

/** The program's number for `action`, added with its cost and availability the first time. */
export function actionIndex(p: Program, action: McAction, cost: () => number, available: () => boolean, lockable: () => McAction | undefined): number {
  const key = JSON.stringify(action);
  let i = p.index.get(key);
  if (i !== undefined) return i;
  i = p.actions.length;
  p.index.set(key, i);
  p.actions.push({ action, cost: cost(), available: available(), lockAs: -1 });
  const lock = lockable();
  if (lock !== undefined) {
    const j = actionIndex(p, lock, cost, available, () => undefined);
    p.actions[i] = { ...p.actions[i]!, lockAs: j };
  }
  return i;
}

/**
 * The program as numbers for the module (actions.rs `read_program`): entries; catalysts (space, entries); actions
 * (cost, available, lockAs, restart, locks: a move `worthWeighing` passes over where it lands a dead lock); the Lock's price (NaN: none); then the restart's odds, `restart` in order.
 */
export function programWords(p: Program, lockPrice: number | undefined, restart: readonly number[]): Float64Array {
  const w: number[] = [p.entries.length];
  const entries = (es: readonly ProgramEntry[]): void => {
    for (const e of es) w.push(e.path, e.gate, e.gateArg, e.op, e.a, e.b, e.c, e.action, e.alias, e.offer ?? 0, e.reroll ?? NaN, e.pool);
  };
  entries(p.entries);
  w.push(p.catalysts.length);
  for (const c of p.catalysts) { w.push(c.space, c.entries.length); entries(c.entries); }
  w.push(p.actions.length);
  for (const a of p.actions) {
    const c = a.action.currency;
    w.push(a.cost, a.available ? 1 : 0, a.lockAs, c === 'restart' ? 1 : 0, c === 'fracture' || c === 'forgemark' || c === 'bloodmark' ? 1 : 0);
  }
  w.push(p.marks.length);
  for (const m of p.marks) w.push(m.code, m.strength, m.action);
  w.push(lockPrice ?? NaN, ...restart);
  return Float64Array.from(w);
}

/** A state's moves as the module writes them: the action's index for its JSON, the rest as `describeMoves` does. */
export function describeDefs(defs: readonly ActionDef[], index: (a: McAction) => number, bits: (x: number) => string): string {
  const lines: string[] = [];
  for (const d of defs) {
    const parts = [`${index(d.action)}`, `c=${bits(d.cost)}`];
    if (d.offer !== undefined) parts.push(`offer=${d.offer}`);
    if (d.pool !== undefined) parts.push(`pool=${d.pool}`);
    if (d.reroll !== undefined) parts.push(`reroll=${bits(d.reroll.cost)}`);
    if (d.lock !== undefined) parts.push(`lock=${bits(d.lock)}`);
    parts.push(`dist=${distLine(d.dist, bits)}`);
    if (d.atoms) {
      parts.push(`atoms=${d.atoms.atoms.map((a) => `${bits(a.m)}/${a.side + (a.carved ? 2 : 0)}[${a.outs.map(([k, q]) => `${k}@${bits(q)}`).join(',')}]`).join(';')}`);
      parts.push(`scen=${d.atoms.scenarios.map((s) => `${bits(s.p)}/${s.side}/${s.drop.join('.')}`).join(';')}`);
    }
    lines.push(parts.join(' '));
  }
  return lines.join('\n') + (lines.length ? '\n' : '');
}

function distLine(d: Dist, bits: (x: number) => string): string {
  return [...d].map(([k, p]) => `${k}@${bits(p)}`).join(',');
}

/** What `buildProgram` reads of the action space (`createActionSpace`'s own values, by their names there). */
export interface ProgramInputs {
  readonly n: number;
  readonly list: readonly { readonly type: 'prefix' | 'suffix'; readonly mods: readonly { readonly mod: { readonly id: string } }[] }[];
  readonly costOf: (a: McAction) => number;
  readonly availableOf: (a: McAction) => boolean;
  readonly lockOf: ((a: McAction) => McAction | undefined) | undefined;
  readonly strengths: readonly ExaltStrengthName[];
  readonly strengthsFor: (c: 'transmute' | 'augment' | 'regal') => readonly ExaltStrengthName[];
  readonly floorOf: (c: 'transmute' | 'augment' | 'regal' | 'exalt', st: ExaltStrengthName) => number;
  readonly sinistralExaltOk: boolean;
  readonly dextralExaltOk: boolean;
  readonly greaterExaltOk: boolean;
  /** Each catalysing Exalt's use (`catalysing[c].use`), its inner space's program and the inner space's number. */
  readonly catalysts: readonly { readonly use: unknown; readonly program: Program; readonly space: number }[];
  readonly lightOk: boolean;
  readonly chaosStrengths: readonly ExaltStrengthName[];
  /** `params.whittle && whittlingOk`. */
  readonly whittles: boolean;
  readonly alchemyOk: boolean;
  readonly essenceTargets: readonly { readonly i: number; readonly tierIndex: number; readonly level: unknown; readonly target: string }[];
  readonly desecratable: boolean;
  readonly bonesOffered: readonly object[];
  readonly plainBone: object;
  readonly necromancyOk: (sd: 'prefix' | 'suffix') => boolean;
  readonly echoes: { readonly price: number } | undefined;
  readonly bossTargetable: boolean;
  readonly bossesWanted: ReadonlySet<string>;
  readonly ancientFloor: number;
  readonly markFloor: number;
  readonly abyssMark: string | undefined;
  /** The position of the Mark the starting item bears (markovActions.ts `heldMark`); -1: none. */
  readonly heldMark: number;
  readonly crystallisationOk: (sd: 'prefix' | 'suffix') => boolean;
  readonly perfectTargets: readonly number[];
  /** Whether a position is the Mark of the Abyssal Lord, asked for as a modifier. */
  readonly isMark: (i: number) => boolean;
  readonly representativeId: (i: number) => string;
  readonly contempt: unknown;
  readonly contemptTarget: string;
  readonly priced: (key: string) => boolean;
  readonly emotionTargets: readonly { readonly i: number; readonly id: string }[];
  readonly emotionVia: (id: string) => unknown;
  readonly pairMoves: readonly { readonly ip: number; readonly is: number; readonly prefix: string; readonly suffix: string; readonly emotion: unknown }[];
  readonly fracture: boolean;
  readonly forgemarks: readonly { readonly strength: unknown; readonly name: string }[] | undefined;
  /** markovActions.ts `severalForgemarks`. */
  readonly severalForgemarks: boolean;
  readonly forgemarkFloor: (strength: unknown) => number;
  /** The Rare per-side caps (`limits`): how many junk mods and off-tier rolls of a side one reforge can mark. */
  readonly caps: { readonly prefixes: number; readonly suffixes: number };
  readonly bloodmarks: readonly { readonly faction: string; readonly name: string }[] | undefined;
  readonly anyFractured: boolean;
  readonly restart: { readonly cost: number } | undefined;
}
type ExaltStrengthName = 'base' | 'greater' | 'perfect';

/** Every move `actionsOf` can push, in its order (see the file's head). Ops are rustSpace.ts's `OP_*` and the three above. */
export function buildProgram(x: ProgramInputs): Program {
  const p = emptyProgram();
  const act = (a: McAction): number => actionIndex(p, a, () => x.costOf(a), () => x.availableOf(a), () => x.lockOf?.(a));
  const entry = (path: number, a: McAction, op: number, args: readonly number[] = [], more: Partial<ProgramEntry> = {}): void => {
    const i = act(a);
    p.entries.push({ path, gate: G_NONE, gateArg: 0, op, a: args[0] ?? 0, b: args[1] ?? 0, c: args[2] ?? 0, action: i, alias: i, pool: POOL_NONE, ...more });
  };
  const side = (sd: 'prefix' | 'suffix' | undefined): number => (sd === undefined ? 2 : sd === 'prefix' ? 0 : 1);
  // Bones (`bones`): on a Mark (the item without it, at the Mark's floor, no Necromancy omen) or on the item itself.
  const bones = (path: number, onMark: boolean, gate: Partial<ProgramEntry> = {}): void => {
    const markOf = onMark ? { mark: true as const } : {};
    const sideOk = (sd: 'prefix' | 'suffix'): boolean => !onMark && x.necromancyOk(sd);
    const offerDraw = (action: McAction, op: number, args: readonly number[], pool: number): void => {
      if (x.echoes) entry(path, { ...action, echoes: true } as McAction, op, args, { offer: 3, reroll: x.echoes.price, pool, ...gate });
      else entry(path, action, op, args, { offer: 3, pool, ...gate });
    };
    for (const grade of x.bonesOffered as readonly { ancient?: true; altered?: true }[]) {
      const floor = Math.max(grade.ancient ? x.ancientFloor : 0, onMark ? x.markFloor : 0);
      const any = { currency: 'desecrate', ...grade, ...markOf } as McAction;
      const alt = grade.altered === true ? 1 : 0;
      offerDraw(any, 14, [2, floor, alt], POOL_WEIGHTED);
      for (const sd of ['prefix', 'suffix'] as const) {
        if (sideOk(sd)) offerDraw({ currency: 'desecrate', ...grade, side: sd, ...markOf }, 14, [side(sd), floor, alt], POOL_WEIGHTED);
      }
    }
    if (x.bossTargetable) {
      for (const [b, boss] of (['blackblooded', 'liege', 'sovereign'] as const).entries()) {
        if (!x.bossesWanted.has(boss)) continue;
        offerDraw({ currency: 'desecrate', ...x.plainBone, boss, ...markOf }, 13, [b, 2], POOL_BOSS);
        for (const sd of ['prefix', 'suffix'] as const) {
          if (sideOk(sd)) offerDraw({ currency: 'desecrate', ...x.plainBone, boss, side: sd, ...markOf }, 13, [b, side(sd)], POOL_BOSS);
        }
      }
    }
  };
  const restart = (path: number): void => {
    if (x.restart) entry(path, { currency: 'restart', cost: x.restart.cost }, OP_RESTART);
  };

  // Bones on a full item (`fullBones`), in the same order: the removal on the Rare path, what it adds on its own.
  const fullBones: { readonly action: DesecrateMove; readonly op: number; readonly args: readonly number[]; readonly pool: number }[] = [];
  if (x.desecratable) {
    const sides = ([undefined, 'prefix', 'suffix'] as const).filter((sd) => sd === undefined || x.necromancyOk(sd));
    for (const grade of x.bonesOffered as readonly { ancient?: true; altered?: true }[]) for (const sd of sides) {
      fullBones.push({ action: { currency: 'desecrate', ...grade, ...(sd ? { side: sd } : {}) }, op: 14,
        args: [side(sd), grade.ancient ? x.ancientFloor : 0, grade.altered === true ? 1 : 0], pool: POOL_WEIGHTED });
    }
    if (x.bossTargetable) for (const [b, boss] of (['blackblooded', 'liege', 'sovereign'] as const).entries()) {
      if (x.bossesWanted.has(boss)) for (const sd of sides) {
        fullBones.push({ action: { currency: 'desecrate', ...x.plainBone, boss, ...(sd ? { side: sd } : {}) }, op: 13, args: [b, side(sd)], pool: POOL_BOSS });
      }
    }
  }
  fullBones.forEach(({ action, op, args, pool }, i) => {
    entry(PATH_PEND, { ...action, ...(x.echoes ? { echoes: true as const } : {}), pend: i }, op, args,
      { gate: G_PEND, gateArg: i, offer: 3, pool, ...(x.echoes ? { reroll: x.echoes.price } : {}) });
  });

  if (x.desecratable) bones(PATH_MARK, true);
  restart(PATH_MARK);

  for (const path of [PATH_NORMAL, PATH_MAGIC]) {
    const chain = path === PATH_NORMAL ? ['transmute'] as const : ['augment', 'regal'] as const;
    for (const currency of chain) {
      const into = currency === 'regal' ? 2 : 1;
      for (const strength of x.strengthsFor(currency)) entry(path, { currency, strength }, 0, [x.floorOf(currency, strength), 2, into]);
    }
    if ((path === PATH_NORMAL || !x.anyFractured) && x.alchemyOk) entry(path, { currency: 'alchemy' }, 5);
    for (const e of x.essenceTargets) entry(path, { currency: 'essence', target: e.target, tierIndex: e.tierIndex, level: e.level } as McAction, 9, [e.i]);
    for (const constrainTo of [undefined, 'prefix', 'suffix'] as const) {
      entry(path, { currency: 'annul', ...(constrainTo ? { side: constrainTo } : {}) }, 1, [side(constrainTo)]);
    }
    restart(path);
  }

  const R = PATH_RARE;
  const exaltSides: (undefined | 'prefix' | 'suffix')[] = [undefined];
  if (x.sinistralExaltOk) exaltSides.push('prefix');
  if (x.dextralExaltOk) exaltSides.push('suffix');
  for (const constrainTo of exaltSides) {
    for (const strength of x.strengths) {
      entry(R, { currency: 'exalt', strength, ...(constrainTo ? { side: constrainTo } : {}) }, 0, [x.floorOf('exalt', strength), side(constrainTo), 2]);
    }
  }
  if (x.greaterExaltOk) {
    for (const strength of x.strengths) entry(R, { currency: 'exalt', strength, double: true }, 4, [x.floorOf('exalt', strength)], { gate: G_OPEN2 });
  }
  // The catalysing Exalts: the inner space's Exalts, worked out and folded there (actions.rs), each played here as
  // that Exalt with the catalyst. Their actions are named in `catalystActions`.
  x.catalysts.forEach(({ use, program, space }, c) => {
    const entries: ProgramEntry[] = [];
    for (const e of program.entries) {
      const inner = program.actions[e.action]!.action;
      if (e.path !== R || inner.currency !== 'exalt') continue;
      entries.push({ ...e, action: act(inner), alias: act({ ...inner, catalyst: use } as McAction) });
    }
    p.catalysts.push({ space, entries });
    p.entries.push({ path: R, gate: G_NONE, gateArg: 0, op: OP_CATALYSTS, a: c, b: 0, c: 0, action: 0, alias: 0, pool: POOL_NONE });
  });
  for (const constrainTo of [undefined, 'prefix', 'suffix'] as const) {
    entry(R, { currency: 'annul', ...(constrainTo ? { side: constrainTo } : {}) }, 1, [side(constrainTo)]);
  }
  if (x.lightOk) entry(R, { currency: 'annul', light: true }, 2);
  for (const constrainTo of [undefined, 'prefix', 'suffix'] as const) {
    entry(R, { currency: 'chaos', ...(constrainTo ? { side: constrainTo } : {}) }, 3, [side(constrainTo)]);
  }
  if (x.whittles) {
    for (const strength of x.chaosStrengths) {
      entry(R, { currency: 'chaos', whittle: true, ...(strength === 'base' ? {} : { strength }) }, 6, [x.floorOf('exalt', strength)], { gate: G_WHITTLE });
    }
  }
  if (x.desecratable) bones(R, false, x.heldMark >= 0 ? { gate: G_UNMARKED, gateArg: x.heldMark } : {});
  fullBones.forEach(({ action }, i) => {
    entry(R, { ...action, over: i }, OP_OVER, [side(action.side), i], { gate: G_FULL, gateArg: side(action.side) | ((x.heldMark + 1) << 2) });
  });
  if (x.desecratable && x.heldMark >= 0) bones(R, true, { gate: G_MARKED, gateArg: x.heldMark });
  if (x.abyssMark !== undefined && x.desecratable) {
    for (const sd of [undefined, 'prefix', 'suffix'] as const) {
      if (sd && !x.crystallisationOk(sd)) continue;
      entry(R, { currency: 'perfect-essence', target: x.abyssMark, ...(sd ? { side: sd } : {}) }, 12, [side(sd)]);
    }
  }
  for (const i of x.perfectTargets) {
    const target = x.representativeId(i);
    const gate = x.isMark(i) ? { gate: G_NO_BONE } : {};
    entry(R, { currency: 'perfect-essence', target }, 8, [i, 2], gate);
    for (const sd of ['prefix', 'suffix'] as const) {
      if (x.crystallisationOk(sd)) entry(R, { currency: 'perfect-essence', target, side: sd }, 8, [i, side(sd)], gate);
    }
  }
  if (x.contempt !== undefined && x.priced(`essence:perfect:${x.contemptTarget}`)) {
    entry(R, { currency: 'perfect-essence', target: x.contemptTarget, via: x.contempt } as McAction, 10);
  }
  for (const { i, id } of x.emotionTargets) {
    if (!x.priced(`essence:perfect:${id}`)) continue;
    entry(R, { currency: 'perfect-essence', target: id, via: x.emotionVia(id) } as McAction, OP_EMOTION, [i], { gate: G_NO_EXTRA });
  }
  for (const m of x.pairMoves) {
    const target = m.ip >= 0 ? m.prefix : m.suffix;
    if (!x.priced(`essence:perfect:${target}`)) continue;
    entry(R, { currency: 'perfect-essence', target, via: m.emotion } as McAction, 11, [m.ip >>> 0, m.is >>> 0], { gate: G_NO_EXTRA });
  }
  if (x.fracture) entry(R, { currency: 'fracture' }, 7);
  // Where a Forgemark or Bloodvial goes: a side's junk (1000 + side) or a blocked position.
  if (x.forgemarks && !x.anyFractured) {
    const marks: (ForgeOn)[] = ['prefix', 'suffix', ...Array.from({ length: x.n }, (_, i) => i)];
    const sets = x.severalForgemarks ? markSets(x) : [];
    x.forgemarks.forEach(({ strength, name }, k) => {
      for (const on of marks) {
        entry(R, { currency: 'forgemark', strength, name, on } as McAction, 15, [onCode(on), x.forgemarkFloor(strength)], { gate: G_MARK_FIRST, gateArg: onCode(on) });
      }
      // Several at once: every set a Rare can mark registered as its action, the Rust picking the state's own.
      for (const { code, spots: [on, ...alsoOn] } of sets) {
        p.marks.push({ code, strength: k, action: act({ currency: 'forgemark', strength, name, on: on!, alsoOn } as McAction) });
      }
      if (sets.length) p.entries.push({ path: R, gate: G_NONE, gateArg: 0, op: OP_MARKS, a: x.forgemarkFloor(strength), b: k, c: 0, action: 0, alias: 0, pool: POOL_NONE });
    });
  }
  if (x.bloodmarks && !x.anyFractured) {
    const marks: ('suffix' | number)[] = ['suffix', ...Array.from({ length: x.n }, (_, i) => i).filter((i) => x.list[i]!.type === 'suffix')];
    x.bloodmarks.forEach(({ faction, name }, f) => {
      for (const on of marks) entry(R, { currency: 'bloodmark', faction, name, on }, 16, [onCode(on), f], { gate: G_MARK_ON, gateArg: onCode(on) });
    });
  }
  restart(R);
  return p;
}
type DesecrateMove = Extract<McAction, { readonly currency: 'desecrate' }>;
type ForgeOn = 'prefix' | 'suffix' | number;
const onCode = (on: ForgeOn): number => (on === 'prefix' ? 1000 : on === 'suffix' ? 1001 : on);

/** Past this many positions a set of marks is not spelt in one number, and several marks are not weighed. */
export const MAX_MARK_POSITIONS = 24;

/** Several marks' spots as one number (forgemark.rs `marks_of`): the blocked positions' mask, junk prefixes, junk suffixes. */
export const marksCode = (spots: readonly ForgeOn[]): number => {
  let mask = 0;
  let kp = 0;
  let ks = 0;
  for (const on of spots) {
    if (on === 'prefix') kp++;
    else if (on === 'suffix') ks++;
    else mask |= 1 << on;
  }
  return (mask << 6) | (kp << 3) | ks;
};

/**
 * Every set of two or more spots a Rare of this space could mark at once, in `forgemarkSpots`' spelling: junk and
 * off-tier rolls of a side together within its cap, at most `n` marks (more could never all come back wanted).
 */
function markSets(x: ProgramInputs): { readonly code: number; readonly spots: readonly ForgeOn[] }[] {
  if (x.n > MAX_MARK_POSITIONS) return [];
  const upTo = (positions: readonly number[], k: number): number[] => {
    let masks = [0];
    for (const i of positions) masks = [...masks, ...masks.filter((m) => popcountOf(m) < k).map((m) => m | (1 << i))];
    return masks;
  };
  const all = Array.from({ length: x.n }, (_, i) => i);
  const pre = all.filter((i) => x.list[i]!.type === 'prefix');
  const suf = all.filter((i) => x.list[i]!.type === 'suffix');
  const out: { code: number; spots: ForgeOn[] }[] = [];
  for (let kp = 0; kp <= x.caps.prefixes; kp++) {
    for (let ks = 0; ks <= x.caps.suffixes; ks++) {
      for (const mp of upTo(pre, x.caps.prefixes - kp)) {
        for (const ms of upTo(suf, x.caps.suffixes - ks)) {
          const mask = mp | ms;
          const m = kp + ks + popcountOf(mask);
          if (m < 2 || m > x.n) continue;
          const spots: ForgeOn[] = [...Array<ForgeOn>(kp).fill('prefix'), ...Array<ForgeOn>(ks).fill('suffix'), ...all.filter((i) => (mask >> i) & 1)];
          out.push({ code: marksCode(spots), spots });
        }
      }
    }
  }
  return out;
}
const popcountOf = (m: number): number => { let c = 0; for (let v = m; v; v >>>= 1) c += v & 1; return c; };

/** One action space's Rust twin with its program in it: its moves checked (`checkedMoves`) or built (`build`) there. */
export interface RustMoves {
  readonly program: () => Program;
  readonly space: () => RustSpace;
  /**
   * A state's moves compiled for the solve, as `moves.addState` takes them (markovFromItem.ts `compileMoves`); outcome
   * states are numbered by `index` (the build's `indexOf`). Undefined where a move leads outside the lattice.
   */
  readonly build: (s: McState, restartable: boolean, own: number, index: (key: string) => number) => { readonly moves: MoveIn[]; readonly to: Int32Array; readonly prob: Float64Array } | undefined;
  /** Starts a build: the lattice is numbered afresh. */
  readonly startBuild: () => void;
  /** Lets the module's spaces go (this one and its catalysts'). */
  readonly free: () => void;
}

/**
 * The Rust moves of one action space: its program, built once and handed to the Rust twin on first use. `freeInner`
 * lets the catalysts' spaces go with it.
 */
export function rustMoves(
  twin: () => RustSpace, inputs: () => ProgramInputs, lockPrice: number | undefined, restart: Dist | undefined, freeInner: () => void,
): RustMoves {
  let program: Program | undefined;
  let made: RustSpace | undefined;
  let keys: string[] | undefined;
  // A state's outcomes out of the module's memory: storing them may grow it, which takes views of it away (moveMemory.ts).
  let to = new Int32Array(1024);
  let prob = new Float64Array(1024);
  const programOf = (): Program => (program ??= buildProgram(inputs()));
  const space = (): RustSpace => {
    if (made && !made.freed) return made;
    const p = programOf();
    const r = twin();
    r.program(programWords(p, lockPrice, [...(restart?.values() ?? [])]), [...(restart?.keys() ?? [])]);
    made = r;
    return r;
  };
  return {
    program: programOf,
    space,
    startBuild: () => { space().resetLattice(); },
    build: (s, restartable, own, index) => {
      const r = space();
      const host = r.host as { index?: ((key: string) => number) | undefined };
      host.index = index;
      // Read only while this state is built: let go after, so a host the engine keeps alive (a WeakRef read during a
      // job is held to its end) never holds the build's scope.
      let b: ReturnType<typeof r.build>;
      try { b = r.build(s, restartable, own); } finally { host.index = undefined; }
      if (!b) return undefined;
      const p = programOf();
      keys ??= [...p.index.keys()];
      const moves: MoveIn[] = [];
      const m = b.moves;
      for (let j = 0; j < m.length; j += 10) {
        const at = m[j]!;
        moves.push({
          action: p.actions[at]!.action, key: keys[at]!, cost: m[j + 1]!, selfProb: m[j + 2]!, selfAt: m[j + 3]!, offer: m[j + 4]!,
          rerollCost: m[j + 5]!, pool: m[j + 6]!, from: m[j + 7]!, end: m[j + 8]!, extra: m[j + 9]!,
        });
      }
      if (b.to.length > to.length) { to = new Int32Array(b.to.length * 2); prob = new Float64Array(b.to.length * 2); }
      to.set(b.to); prob.set(b.prob);
      return { moves, to, prob };
    },
    free: () => {
      made?.free();
      made = undefined;
      // The program names the catalysts' spaces by number: it is laid out again with theirs.
      program = undefined;
      keys = undefined;
      freeInner();
    },
  };
}

/** `actionsOf` checked state by state against the Rust's moves (`rustShadow`). */
export function checkedMoves<F extends (s: McState, twin?: readonly ActionDef[], want?: (a: McAction) => boolean) => ActionDef[]>(
  actionsOf: F, moves: RustMoves,
): F {
  return ((s: McState, twin?: readonly ActionDef[], want?: (a: McAction) => boolean): ActionDef[] => {
    const defs = actionsOf(s, twin, want);
    if (want) return defs;
    const rust = moves.space().defs(s);
    const index = moves.program().index;
    const mine = describeDefs(defs, (a) => index.get(JSON.stringify(a)) ?? -1, bitsOf);
    checkText('moves', () => JSON.stringify(s), mine, rust);
    return defs;
  }) as F;
}
