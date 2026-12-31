// A held item read in the plan from a new white base (`withFreshFallback`, solve.ts): from which of that plan's
// states it goes on, and at what cost.
//
// Most items ARE one of its states. One with a FRACTURED modifier nobody asked for is not: its own solve takes that lock
// out of the craft (its slot and its family, `markovFromItem`), so the same key in the white base's table names an item
// WITHOUT it, with that slot free. Read there, a Rare ring whose one spare suffix was locked
// was priced as if it could still take both wanted ones (2026-12-29). Such an item is set aside at once instead.
//
// One with a WANTED modifier fractured is a state of that plan only where the plan weighs the Fracturing Orb: the same key
// with the lock on it (`lockedKey`). Read by the key alone, gloves with their Life locked lost that Life to an Annulment on
// the cards and were offered a second Fracturing Orb, at a cost to match (2026-12-30). With no orb in the plan it has no such
// state, and the item is set aside at once.
//
// Nor is one with a CRAFTED modifier nobody asked for: its own solve tracks that mod by itself (markovSiblings.ts), which
// a white base's plan never does. Boots with a crafted Dexterity were left with their own plan, at 2,118 ex, beside 172 ex
// for the whole craft from a new base (2026-12-29). It is set aside at once too. So is one with two modifiers of a family, a
// rolled Cold Resistance and an essence's: only a Flux puts them on one item, and no other plan makes it (2026-12-31).
import type { Engine } from './engine.ts';
import { checkItemMarkov, routeFor } from './engine.ts';
import { rulesOf } from './solveRules.ts';
import type { SolveRequest } from './solve.ts';
import type { EngineMarkovResult, ExistingItem, TargetInput } from './engineTypes.ts';
import { START_OVER } from './stateWords.ts';
import { ALLOWED_PREFIX_MOD, ALLOWED_SUFFIX_MOD, comesFractured } from '../../packages/engine/src/comesFractured.ts';
import { familiesOf } from '../../packages/engine/src/pool.ts';
import { isEssenceMod } from '../../packages/engine/src/probability.ts';
import type { RouteTable } from '../../packages/optimizer/src/markovRoute.ts';
import {
  FRAC_JUNK_PREFIX, FRAC_JUNK_SUFFIX, decodeState, encodeState, fracTarget, withFrac, type StateKey,
} from '../../packages/optimizer/src/markovState.ts';
import { FRACTURING_KEY } from '../../packages/optimizer/src/markovFracture.ts';

/** How many locked modifiers nobody asked for the held item has, by side. */
function lockedJunk(eng: Engine, item: ExistingItem, targets: readonly TargetInput[]): { readonly prefixes: number; readonly suffixes: number } {
  const asked = new Set(targets.map((t) => t.modId));
  const count = (mods: ExistingItem['prefixes']): number => mods.filter((m) => {
    // Contempt's two are an axis of every state, wanted or not (`McState.extra`).
    if (asked.has(m.modId) || m.modId === ALLOWED_PREFIX_MOD || m.modId === ALLOWED_SUFFIX_MOD) return false;
    const mod = eng.data.mods.get(m.modId);
    return m.fractured === true || (mod !== undefined && comesFractured(mod));
  }).length;
  return { prefixes: count(item.prefixes), suffixes: count(item.suffixes) };
}

/** The wanted modifiers the item holds fractured. One that always comes fractured is locked in every plan alike (comesFractured.ts). */
function lockedWanted(eng: Engine, item: ExistingItem, targets: readonly TargetInput[]): string[] {
  const asked = new Set(targets.map((t) => t.modId));
  return [...item.prefixes, ...item.suffixes].filter((m) => {
    const mod = eng.data.mods.get(m.modId);
    return m.fractured === true && asked.has(m.modId) && !(mod !== undefined && comesFractured(mod));
  }).map((m) => m.modId);
}

/** `key` without how many of its modifiers sit under the Whittling line (`McState.lo`). */
const withoutLevels = (key: StateKey): StateKey => key.replace(/~\d+/, '') as StateKey;

/** `key`, a held item's state, as `t` (a new white base's table) spells it with the item's wanted lock on. Undefined: no state of it. */
export function lockedKey(eng: Engine, item: ExistingItem, targets: readonly TargetInput[], t: RouteTable, key: StateKey): StateKey | undefined {
  const locks = lockedWanted(eng, item, targets);
  if (locks.length === 0) return key;
  if (locks.length > 1) return undefined;
  const { present } = decodeState(key);
  const at = t.positions.findIndex((ids, i) => ids.includes(locks[0]!) && (present & (1 << i)) !== 0);
  if (at < 0) return undefined;
  // Whittled after the fracture, a lock leaves the other mods' levels unknown (`McState.unknown`), so that spelling has none.
  return [false, true].map((unknown) => withFrac(unknown ? withoutLevels(key) : key, fracTarget(at), unknown)).find((k) => t.keys.includes(k));
}

/** Whether the item holds a wanted modifier fractured: an item of a new white base's plan only as `playedFrom` finds it. */
export const locksWanted = (eng: Engine, item: ExistingItem, targets: readonly TargetInput[]): boolean => lockedWanted(eng, item, targets).length > 0;

/**
 * The state `t`'s plan is played from for this item, `spelt` with its wanted lock on. Undefined where that plan can't be
 * followed from there: solved in pieces at the fracture (markovSplit.ts), a locked item it never makes has a cost and a move
 * in the table, but not what the move leads to.
 */
export function playedFrom(eng: Engine, item: ExistingItem, targets: readonly TargetInput[], t: RouteTable | undefined, spelt: string | undefined): string | undefined {
  if (!t || spelt === undefined || !locksWanted(eng, item, targets)) return spelt;
  const key = lockedKey(eng, item, targets, t, spelt as StateKey);
  if (key === undefined) return undefined;
  const seen = new Set([t.keys.indexOf(key)]);
  for (const i of seen) {
    const from = t.outStart[i]!, to = t.outStart[i + 1]!;
    if (from === to && t.goal[i] !== 1) return undefined;
    for (let e = from; e < to; e++) seen.add(t.outTo[e]!);
  }
  return key;
}

/** Whether the held item's own plan (`own`, its table) tracks a crafted modifier on it that nobody asked for. */
function tracksCraftedJunk(eng: Engine, item: ExistingItem, targets: readonly TargetInput[], own: RouteTable | undefined): boolean {
  const asked = new Set(targets.map((t) => t.modId));
  return [...item.prefixes, ...item.suffixes].some((m) => {
    const mod = eng.data.mods.get(m.modId);
    return !asked.has(m.modId) && mod !== undefined && (m.crafted === true || isEssenceMod(mod))
      && own?.positions.some((ids) => ids.includes(m.modId)) === true;
  });
}

/** Whether two modifiers on the item share a family, which nothing but a Flux makes (`familiesOf`). */
function sharesFamily(eng: Engine, item: ExistingItem): boolean {
  const all = [...item.prefixes, ...item.suffixes].flatMap((m) => { const mod = eng.data.mods.get(m.modId); return mod ? familiesOf(mod) : []; });
  return new Set(all).size < all.length;
}

/**
 * Whether the item holds a modifier that a white base's plan has no state for, one nobody asked for that is locked or
 * crafted, or a wanted one locked where that plan plays no Fracturing Orb: where the plan from a white base wins, the item
 * is never played. `own`: its own plan's table.
 */
export function setAsideAtOnce(
  eng: Engine, item: ExistingItem, req: { readonly targets: readonly TargetInput[]; readonly excluded?: readonly string[]; readonly effort?: { readonly fractureOrb?: boolean } },
  own: RouteTable | undefined,
): boolean {
  const { targets } = req;
  const { prefixes, suffixes } = lockedJunk(eng, item, targets);
  const orb = req.effort?.fractureOrb === true && !req.excluded?.includes(FRACTURING_KEY) && (eng.prices.currency[FRACTURING_KEY] ?? 0) > 0;
  const wanted = lockedWanted(eng, item, targets).length;
  return prefixes + suffixes > 0 || wanted > 1 || (wanted === 1 && !orb) || tracksCraftedJunk(eng, item, targets, own) || sharesFamily(eng, item);
}

/** The two states of a plan that starts over at once: the item `key`, thrown away at `cost`, and `t`'s white base. */
function setAsideTable(t: RouteTable, key: StateKey, cost: number): RouteTable {
  const base = t.value[t.restartIdx]!;
  const { lockBar: _b, lockUsed: _u, nextAct: _a, nextValue: _v, ...rest } = t;
  return {
    ...rest,
    keys: [t.keys[t.restartIdx]!, key],
    value: Float64Array.of(base, cost + base),
    act: Int32Array.of(-1, 0),
    actions: [{ currency: 'restart', cost }],
    actCost: Float64Array.of(0, cost),
    outStart: Int32Array.of(0, 0, 1),
    outTo: Int32Array.of(0),
    outProb: Float64Array.of(1),
    goal: Uint8Array.of(0, 0),
    restartIdx: 0,
    rerollAbove: Float64Array.of(NaN, NaN),
  };
}

/**
 * The held item's state as `fresh`'s table spells it. `startKey` is its own solve's, which is the same wherever both were
 * solved on the same positions. They need not be: each weighs a Flux by itself (flux.ts), and one that wins puts other
 * resistances where the Essence's copy stood, so the held item's key named another item in the new base's table
 * (2026-12-29). Nor does each weigh the Omen of Whittling alike: only a plan that does reads which modifiers sit under its
 * line. Spelt by the check on the held item then, as `checkAnswer` does. Undefined: no state of it.
 */
export function heldKeyIn(
  eng: Engine, req: Extract<SolveRequest, { kind: 'lab' }>, item: ExistingItem, fresh: RouteTable | undefined, own: RouteTable | undefined, startKey: string,
): string | undefined {
  if (!fresh || !own) return startKey;
  if (JSON.stringify(own.positions) === JSON.stringify(fresh.positions)) {
    // Two that do can still differ in whether a wanted mod's low roll is counted (`trackOffTier`): the key is no state of it then.
    if (JSON.stringify(own.whittleLines) === JSON.stringify(fresh.whittleLines) && own.whittleAfterFracture === fresh.whittleAfterFracture
      && (!fresh.whittleLines || fresh.keys.includes(startKey as StateKey))) return startKey;
    if (!fresh.whittleLines) return withoutLevels(startKey as StateKey);
  }
  const runed: ExistingItem = req.runes?.length ? { ...item, runes: req.runes } : item;
  return checkItemMarkov(eng, runed, req.targets, { ...rulesOf(eng, req), ...(req.fillOnFinish ? { fillOnFinish: true } : {}), checkRoute: fresh }).start;
}

/**
 * The plan `fresh` drawn from the held item, its cost the held item's: `startKey` is its state as its own solve spells it.
 * `spelt`: that state as `fresh`'s own table spells it (`heldKeyIn`, `playedFrom`). Null when it is no state of that plan.
 * `setAside`: the item is no state of that plan (`setAsideAtOnce`, or a wanted lock `playedFrom` finds no plan from).
 *
 * With a modifier that plan has no state for (`setAsideAtOnce`) its first move is starting over. The player can always do
 * that, so the cost is never too low; using the item first and setting it aside later could cost a little less.
 */
export function heldInFresh(
  eng: Engine, fresh: EngineMarkovResult, item: ExistingItem, targets: readonly TargetInput[], startKey: string, own: RouteTable | undefined,
  setAside: boolean, spelt: string | undefined = startKey,
): EngineMarkovResult | null {
  const t = fresh.routes;
  if (!t) return null;
  if (!setAside) return spelt === undefined ? null : routeFor(eng, fresh, spelt);
  if (fresh.restartCost === undefined) return null;
  const junk = lockedJunk(eng, item, targets);
  if (junk.prefixes + junk.suffixes === 0) {
    // Drawn with its own plan's positions, the crafted modifier's among them.
    if (!own || t.keys[t.restartIdx] === startKey) return null;
    return routeFor(eng, { ...fresh, routes: { ...setAsideTable(t, startKey as StateKey, fresh.restartCost), positions: own.positions } }, startKey);
  }
  // Spelt with what its own solve left out, so the card draws the item as it is.
  if (spelt === undefined) return null;
  const st = decodeState(spelt as StateKey);
  const key = withFrac(
    encodeState(st.present, st.blocked, st.jp + junk.prefixes, st.js + junk.suffixes, st.flagged, st.rarity, st.extra ?? 0),
    junk.prefixes > 0 ? FRAC_JUNK_PREFIX : FRAC_JUNK_SUFFIX,
  );
  return routeFor(eng, { ...fresh, routes: setAsideTable(t, key, fresh.restartCost) }, key);
}

/** A white base's played-out crafts, each begun by setting the held item aside for a base at `cost`. */
export function replaySetAside(r: NonNullable<EngineMarkovResult['replay']>, cost: number): NonNullable<EngineMarkovResult['replay']> {
  const known = r.spendByMove.some((m) => m.label === START_OVER);
  const again = r.movesPerCraft.restart ?? 0;
  return {
    ...r,
    meanCost: r.meanCost + cost,
    costPercentiles: r.costPercentiles.map((c) => c + cost),
    movesPerCraft: { ...r.movesPerCraft, restart: again + 1 },
    // Counted of one item more, the held one, which never comes as far as the omen (2026-12-30: a start over read as using its catalysts).
    ...(r.raised ? { raised: r.raised.map((x) => ({ ...x, share: (x.share * (1 + again)) / (2 + again) })) } : {}),
    spendByMove: known
      ? r.spendByMove.map((m) => (m.label === START_OVER ? { ...m, count: m.count + 1, spent: m.spent + cost } : m))
      : [...r.spendByMove, { label: START_OVER, count: 1, spent: cost }],
  };
}
