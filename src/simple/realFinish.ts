// The item a finishing move really leaves. The drawn plan folds every finished item onto one, the barest (markovRoute.ts
// `canonical`): right for "what am I making", wrong for "what do I hold now". The step cards rebuilt the item from that
// one and got it wrong (a scan of every card, 2026-12-29): with "any 1 of Fire, Cold" a ring that held Cold was drawn
// losing it for a Fire it never had, on 4 prefixes of 3; an Annulment that finishes on a Cold Resistance a Flux then
// turns was drawn adding Fire; an Essence's own mod was "Any mod". The solved table still holds the real finish.
import { foldedOutcomes, fullBoneAt, rerollLines } from '../../packages/optimizer/src/markovRoute.ts';
import { bit, decodeState, FLAG_JUNK_PREFIX, FLAG_JUNK_SUFFIX, flaggedTarget, fracturedTarget, has, isPend, popcount, secondCopies, type StateKey } from '../../packages/optimizer/src/markovState.ts';
import { familiesOf } from '../../packages/engine/src/pool.ts';
import { stepFor, type Engine } from '../lib/engine.ts';
import { isBloodforged } from './positions.ts';
import type { EngineMarkovResult, EnginePolicyNode, PolicyMod } from '../lib/engineTypes.ts';
import type { RealOf } from '../lib/itemMoves.ts';
import { withFields } from '../lib/leanPlan.ts';
import { OKAY_TEXT, okaySide } from '../lib/okayMods.ts';
import { rollsAlike } from '../lib/rollsAlike.ts';
import { fitsBeside } from './lowRoll.ts';
import { modWords } from './words.ts';

export interface RealFinish {
  /** Its share of the move's finishes, and its state's own key (carry.ts `Junk.end`). */
  readonly share: number;
  readonly key: string;
  /** The wanted mods on it, as the table keeps them: finishes that share it differ only in the junk beside them. */
  readonly wanted?: number;
  /** The item the move leaves, its other mods included. */
  readonly node: EnginePolicyNode;
  /** After a bone that took a random mod off first: the low rolls (positions, as bits) it left. What came off is another result. */
  readonly left?: number;
  /** The Flux that still has to turn a resistance on it into the wanted one (flux.ts), by name. */
  readonly flux?: string;
  /** The item once finished: `node`, after that Flux where there is one. */
  readonly finished: EnginePolicyNode;
}
/** The element a plain resistance's id names ("Rings/FireResistance"). */
const elementIn = (id: string): string => /(Fire|Cold|Lightning|Chaos)Resistance$/.exec(id)?.[1] ?? id;
/**
 * The items the move at a state finishes as, one per set of wanted mods and junk beside them (each with its own Flux, or
 * none), those that need no Flux first and then the likeliest; empty for a state the plan's table does not have.
 */
export type FinishOf = ((key: string) => readonly RealFinish[]) & {
  /**
   * Mods of one slot the solver keeps as one ("Fire" stands for either: markovSymmetry.ts folds them), each with all of
   * them, in one order: a card names them all, as it can't tell which is on the item.
   */
  readonly twins?: ReadonlyMap<string, readonly string[]>;
  /**
   * An essence's own mod by the words a state has for it, where the plan's essence makes another one of the group: the solver
   * keeps the essence mods of an "any 1 of" group as one, so a Greater Essence of Grounding was drawn making a Cold
   * Resistance (2026-12-29). The words of what the plan's essences do make.
   */
  readonly essences?: ReadonlyMap<string, readonly string[]>;
  /** The mod the essence a state's move uses is certain to make, by its words. */
  readonly forces?: (key: string) => string | undefined;
  /** Per wanted slot nothing fills in a state, the mods that would (on a Flux's slot, the one asked for). */
  readonly slots?: (key: string) => readonly (readonly PolicyMod[])[] | undefined;
  /** Whether this low roll, on a state's item, keeps off a mod it still needs. */
  readonly blocks?: (key: string, x: PolicyMod) => boolean;
  /** Of a mod in the way on a state's item (`EnginePolicyNode.obstacles`): whether a bone put it there, and whether it keeps off a mod still missing. */
  readonly wayOf?: (key: string, x: PolicyMod) => { readonly carved: boolean; readonly blocks: boolean } | undefined;
  /**
   * The finishes of a move behind Hinekora's Lock, told apart by who makes them: the orb, on a result the Lock showed
   * and the plan uses it on, or the move made instead. `p`: that side's chance of finishing. The drawn plan adds the two
   * up into one arrow. Undefined where the table does not say.
   */
  readonly lock?: (key: string) => { readonly shown: LockFinishes; readonly other: LockFinishes } | undefined;
  /**
   * With the Omen of Abyssal Echoes on a full item, the plan's reroll line depends on the mod the bone took off: per item
   * the bone can leave, the lines of the removals it can follow (Infinity: that one is never rerolled).
   */
  readonly bars?: (key: string) => ReadonlyMap<string, readonly number[]>;
  /** The plan's costs are today's but its choices another day's (checkAnswer.ts `recostAnswer`): a line drawn on its costs then says nothing of the ones now. */
  readonly recosted?: boolean;
};
/** One finish per set of wanted mods, the likeliest: on a plan's last part the junk left beside them changes nothing. */
export function perWanted(fins: readonly RealFinish[]): RealFinish[] {
  const out = new Map<number | string, RealFinish & { best: number }>();
  for (const f of fins) {
    const id = f.left === undefined ? f.wanted ?? f.key : `${f.wanted ?? f.key}|${f.left}`;
    const was = out.get(id);
    out.set(id, was ? { ...(f.share > was.best ? f : was), share: was.share + f.share, best: Math.max(was.best, f.share) } : { ...f, best: f.share });
  }
  return [...out.values()].map(({ best: _b, ...f }) => f);
}

/**
 * One finish per item as the card draws it, the likeliest, for a part another one follows. A low roll left beside the finished
 * mods blocks nothing and is drawn as junk, so a Regal Orb had two results alike, "Junk suffix" at 39% and again at 13%
 * (2026-12-29). `later`: the side the next part crafts, where a junk mod is "for part 2" and a low roll is not.
 */
export function alikeDrawn(fins: readonly RealFinish[], later?: 'prefix' | 'suffix'): RealFinish[] {
  const id = ({ node: n, flux, left }: RealFinish): string => {
    const junk = (side: 'prefix' | 'suffix', plain: number): string => {
      const low = n.blocked.filter((x) => x.type === side).length;
      return side === later ? `${plain}+${low}` : `${plain + low}`;
    };
    const marks = [n.desecratedJunk, n.desecratedTarget, n.fracturedJunk, n.fracturedTarget, ...(n.fracturedAlso ?? []), n.craftedJunk, n.craftedTarget?.text, n.abyssMark, n.allowedMod, ...(n.obstacles ?? []).map((x) => x.text)];
    return JSON.stringify([n.rarity, n.present.map((x) => `${x.type} ${x.text} ${x.essence === true}`).sort(), junk('prefix', n.junkPrefixes), junk('suffix', n.junkSuffixes), marks.map((x) => x ?? null), flux ?? null, left ?? null]);
  };
  const out = new Map<string, RealFinish & { best: number }>();
  for (const f of fins) {
    const was = out.get(id(f));
    out.set(id(f), was ? { ...(f.share > was.best ? f : was), share: was.share + f.share, best: Math.max(was.best, f.share) } : { ...f, best: f.share });
  }
  return [...out.values()].map(({ best: _b, ...f }) => f);
}
export interface LockFinishes { readonly p: number; readonly fins: readonly RealFinish[] }

/**
 * The mods of one slot the plan's table never tells apart: no state of it has the second further on than the first. A Flux's
 * resistances, and an "any 1 of" group's mods that roll alike (markovSymmetry.ts `permutationClasses`): the solver keeps
 * "Lightning at its tier beside a low Fire" as Fire beside a low Lightning, and an Exalted Orb was drawn taking the low Fire
 * off, landing a Fire and landing a low Lightning (2026-12-29).
 */
function twinsOf(eng: Engine, m: EngineMarkovResult): ReadonlyMap<string, readonly string[]> {
  const out = new Map<string, readonly string[]>();
  const t = m.routes;
  if (!t) return out;
  const lone = (p: number) => { const ids = t.positions[p] ?? []; return ids.length === 1 ? [{ id: ids[0]!, p }] : []; };
  const flux = (m.flux?.members ?? []).flatMap((id) => { const p = t.positions.findIndex((ids) => ids.length === 1 && ids[0] === id); return p < 0 ? [] : [{ id, p }]; });
  // What the solver's own test asks of two mods it folds. Their levels may differ below the ones asked for (Fire's tier 7 is
  // modifier level 12, Lightning's 13).
  const rolls = (id: string): string | undefined => rollsAlike(eng.data.mods.get(id));
  const inFlux = new Set(flux.map((x) => x.p));
  const pairsIn = (at: typeof flux) => at.flatMap((a, i) => at.slice(i + 1).map((b) => ({ a, b, up: false, down: false, seen: false, low: false })));
  const pairs = [...pairsIn(flux).map((x) => ({ ...x, seen: true })), ...t.slotMasks.flatMap((mask) => pairsIn(t.positions.flatMap((_, p) => (has(mask, p) ? lone(p) : [])))
    .filter(({ a, b }) => !(inFlux.has(a.p) && inFlux.has(b.p)) && rolls(a.id) !== undefined && rolls(a.id) === rolls(b.id)))];
  if (pairs.length === 0) return out;
  for (const k of t.keys) {
    const st = decodeState(k);
    const on = (p: number): number => (has(st.present, p) ? 2 : has(st.blocked, p) ? 1 : 0);
    for (const x of pairs) { const [a, b] = [on(x.a.p), on(x.b.p)]; if (a > b) x.up = true; else if (a < b) x.down = true; if (a > 0 && b > 0) x.seen = true; if (a === 1 || b === 1) x.low = true; }
  }
  const name = (id: string): string => modWords(eng.data.mods.get(id)?.text ?? id);
  for (const { a, b, up, down, seen, low } of pairs) {
    // Two that can't sit together (one bone's mod an item, or the first of them ends the part) are never seen so; with no low roll of
    // either, one that never lands alone is the other's name.
    if (up === down || (!seen && low)) continue;
    // Three of a group are one class: each with all of them.
    const all = [...new Set([name(a.id), name(b.id)].flatMap((x) => out.get(x) ?? [x]))];
    for (const x of all) out.set(x, all);
  }
  return out;
}

/** What an Essence's mod really is, where the solver keeps it under another's words (`FinishOf.essences`): for whatever compares two items. */
export const realIn = (f: Pick<FinishOf, 'essences'> | undefined): RealOf => (x) => (x.essence ? f?.essences?.get(modWords(x.text)) : undefined);

/** Which mod each of a group's essence mods stands for (`FinishOf.essences`), read from the essences the plan uses. */
function essencesOf(eng: Engine, m: EngineMarkovResult): ReadonlyMap<string, readonly string[]> {
  const out = new Map<string, readonly string[]>();
  const t = m.routes;
  if (!t) return out;
  // The moves of the items the plan reaches: the table also holds those it never does, and there another essence may be as cheap.
  const drawn = new Set<string>(m.nodes.map((n) => n.key));
  const used = new Set(t.keys.flatMap((k, i) => { const a = drawn.has(k) ? t.actions[t.act[i]!] : undefined; return a?.currency === 'essence' ? [a.target] : []; }));
  const name = (id: string): string => modWords(eng.data.mods.get(id)?.text ?? id);
  for (const mask of t.slotMasks) {
    // A group that tells its copies apart (`RouteTable.copies`) names each essence's mod as itself.
    if (t.copies?.some((c) => (c & mask) !== 0)) continue;
    const ids = t.positions.flatMap((x, p) => (has(mask, p) && x.length === 1 && eng.data.mods.get(x[0]!)?.source === 'essence' ? [x[0]!] : []));
    const made = ids.filter((id) => used.has(id)).map(name);
    // Only one the plan's essences don't make can stand for another; with one of its own it is also that one.
    if (made.length > 0) for (const id of ids) if (made.length > 1 || made[0] !== name(id)) out.set(name(id), made);
  }
  return out;
}

export function finishReader(eng: Engine, solved: EngineMarkovResult): FinishOf | undefined {
  // A plan the clock stopped has a table of its own drawn states (`drawnTable`): its finishes are read the same way.
  const t = solved.routes ?? solved.drawnTable;
  if (!t) return undefined;
  const m = solved.routes ? solved : withFields(solved, { routes: t });
  let at: Map<string, number> | undefined;
  const kept = new Map<string, readonly RealFinish[]>();
  const indexOf = (key: string): number | undefined => (at ??= new Map(t.keys.map((k, i) => [k as string, i]))).get(key);
  /**
   * The item at `key` as the cards draw it. Its own move alone (`stepFor`), and kept: each one walked the whole plan
   * from it, and each finish of a move asked again for the item the move was made on, so a big amulet plan froze the page for 46 s (2027-01-01).
   */
  const items = new Map<string, EnginePolicyNode | undefined>();
  const itemAt = (key: string): EnginePolicyNode | undefined => {
    if (!items.has(key)) items.set(key, stepFor(eng, m, key)?.nodes[0]);
    return items.get(key);
  };
  const read = (key: string): readonly RealFinish[] => {
    const from = indexOf(key);
    return from === undefined ? [] : finishesAt(from, () => true).fins;
  };
  /**
   * The outcomes of the move at `from`, those of a bone on a full side apart by the low rolls its removal left: a wanted mod that lands
   * beside a low roll makes it plain junk, so a shield's bone that took a low Fire off and one that took junk off finished as one
   * state. The first one's pick list then had no Cold Resistance on it, the mod the player wants (2026-12-30).
   */
  const outcomesOf = (from: number): { to: number; p: number; left?: number }[] => {
    const lows = decodeState(t.keys[from]!).blocked;
    if (!lows || !fullBoneAt(t, from)) { const o = foldedOutcomes(t, from); return o.to.map((to, j) => ({ to, p: o.prob[j]! })); }
    const out: { to: number; p: number; left?: number }[] = [];
    for (let e = t.outStart[from]!; e < t.outStart[from + 1]!; e++) {
      const half = t.outTo[e]!;
      if (!isPend(t.keys[half]!)) { out.push({ to: half, p: t.outProb[e]! }); continue; }
      const left = lows & decodeState(t.keys[half]!).blocked;
      for (let j = t.outStart[half]!; j < t.outStart[half + 1]!; j++) out.push({ to: t.outTo[j]!, p: t.outProb[e]! * t.outProb[j]!, left });
    }
    return out;
  };
  /** A finish with the low rolls the bone `left` on it drawn as they were, not as the plain junk they count as by then. */
  const stillLow = (f: RealFinish, from: number, left: number): RealFinish => {
    const lows = new Set(t.positions.flatMap((ids, p) => (has(left, p) ? [ids[0]] : [])));
    // The solver can name the low roll by the other of two mods it can't tell apart once one of them lands: a low Fire is a low
    // Lightning beside the Fire. It is the same mod: added again, one bone was drawn taking two mods off and landing two (2026-12-30).
    const on = [...f.node.blocked];
    const was = (itemAt(t.keys[from]!)?.blocked ?? []).filter((x) => {
      if (!lows.has(x.id)) return false;
      const like = (twins ??= twinsOf(eng, m)).get(modWords(x.text)) ?? [];
      const i = on.findIndex((y) => y.id === x.id || (y.type === x.type && like.includes(modWords(y.text))));
      if (i >= 0) on.splice(i, 1);
      return i < 0;
    });
    const n = (side: 'prefix' | 'suffix'): number => was.filter((x) => x.type === side).length;
    const [jp, js] = [f.node.junkPrefixes - n('prefix'), f.node.junkSuffixes - n('suffix')];
    if (was.length === 0 || jp < 0 || js < 0) return { ...f, left };
    const low = (x: EnginePolicyNode): EnginePolicyNode => ({ ...x, blocked: [...x.blocked, ...was], junkPrefixes: jp, junkSuffixes: js });
    return { ...f, left, node: low(f.node), finished: low(f.finished) };
  };
  /** The finishes of the move at `from` that `mine` takes, and their chance together. */
  const finishesAt = (from: number, mine: (to: number) => boolean): LockFinishes => {
    // One orb can land any of several mods that finish it, and each is another item: only the likeliest was drawn, so a
    // player offered the Cold Resistance they asked for read that Fire was the finish (2026-12-29). The junk left beside
    // them counts too: a Perfect Essence that takes a prefix or a suffix off leaves two items, and only one was drawn, at
    // 100%. Of the finishes that look alike, the likeliest is drawn.
    const groups = new Map<string, { end: number; best: number; p: number; wanted: number; left?: number }>();
    const out = outcomesOf(from);
    const inWay = t.obstacles.prefix | t.obstacles.suffix;
    let all = 0;
    for (const { to, p, left } of out) {
      if (t.goal[to] !== 1 || !(p > 0) || !mine(to)) continue;
      all += p;
      const { present, jp, js, flagged } = decodeState(t.keys[to]!);
      const twice = secondCopies(present, t.copies ?? []);
      const wanted = present & ~inWay & ~twice;
      const look = [wanted, twice, jp, js, flagged, left].join();
      const g = groups.get(look);
      if (!g) groups.set(look, { end: to, best: p, p, wanted, ...(left === undefined ? {} : { left }) });
      else { g.p += p; if (p > g.best) { g.best = p; g.end = to; } }
    }
    const fins = [...groups.values()].flatMap((g) => { const f = finishAt(t.keys[g.end]!, g.p / all, g.wanted); return f ? [g.left === undefined ? f : stillLow(f, from, g.left)] : []; })
      .sort((a, b) => Number(!!a.flux) - Number(!!b.flux) || b.share - a.share);
    return { p: all, fins };
  };
  const lock = (key: string): { shown: LockFinishes; other: LockFinishes } | undefined => {
    const from = indexOf(key);
    const uses = t.lockUsed;
    if (from === undefined || !uses) return undefined;
    const used = new Set<number>();
    for (let e = t.outStart[from]!; e < t.outStart[from + 1]!; e++) if (uses[e] === 1) used.add(t.outTo[e]!);
    return { shown: finishesAt(from, (to) => used.has(to)), other: finishesAt(from, (to) => !used.has(to)) };
  };
  /** The side the bone's mod sits on, on the item it leaves. */
  const boneSideOf = (key: string): 'prefix' | 'suffix' | undefined => {
    const { flagged } = decodeState(key as StateKey);
    if (flagged === FLAG_JUNK_PREFIX) return 'prefix';
    if (flagged === FLAG_JUNK_SUFFIX) return 'suffix';
    const id = t.positions[flaggedTarget(flagged)]?.[0];
    return id === undefined ? undefined : eng.data.mods.get(id)?.type;
  };
  const bars = (key: string): ReadonlyMap<string, readonly number[]> => {
    const out = new Map<string, number[]>();
    const from = indexOf(key);
    if (from === undefined) return out;
    for (let e = t.outStart[from]!; e < t.outStart[from + 1]!; e++) {
      // The half-done item the bone leaves once the mod is off, whose own move is the three offers.
      const half = t.outTo[e]!;
      if (!isPend(t.keys[half]!)) continue;
      const at = rerollLines(t, half) ?? { prefix: Infinity, suffix: Infinity };
      for (let j = t.outStart[half]!; j < t.outStart[half + 1]!; j++) {
        const end = t.keys[t.outTo[j]!]! as string;
        const side = boneSideOf(end);
        (out.get(end) ?? out.set(end, []).get(end)!).push(...(at.prefix === at.suffix ? [at.prefix] : side === undefined ? [at.prefix, at.suffix] : [at[side]]));
      }
    }
    return out;
  };
  /** Whether a plan's mod is one of these: by the place it holds in the plan, and by its element in a plan saved before its mods had ids. */
  const isOneOf = (x: PolicyMod, ids: readonly string[]): boolean => (x.id === undefined ? ids.some((id) => x.text.includes(elementIn(id))) : (t.positions.find((p) => p[0] === x.id) ?? [x.id]).some((id) => ids.includes(id)));
  const finishAt = (key: StateKey, share: number, wanted: number): RealFinish | undefined => {
    const node = itemAt(key);
    if (!node) return undefined;
    const present = usable(key);
    const holds = (id: string): boolean => t.positions.some((ids, p) => has(present, p) && ids.includes(id));
    const { flux } = m;
    const from1 = flux && ![flux.wanted, ...(flux.kept ?? [])].some(holds) ? flux.members.find(holds) : undefined;
    if (!flux || from1 === undefined) return { share, key, wanted, node, finished: node };
    const made = m.nodes.find((n) => n.isGoal)?.present.find((x) => isOneOf(x, [flux.wanted]));
    return { share, key, wanted, node, flux: flux.name, finished: { ...node, present: node.present.map((x) => (made && !x.extra && isOneOf(x, flux.members) ? made : x)) } };
  };
  let twins: ReadonlyMap<string, readonly string[]> | undefined;
  let essences: ReadonlyMap<string, readonly string[]> | undefined;
  const forces = (key: string): string | undefined => {
    const a = t.actions[t.act[indexOf(key) ?? -1] ?? -1];
    return a?.currency === 'essence' ? modWords(eng.data.mods.get(a.target)?.text ?? a.target) : undefined;
  };
  const finishOf = (key: string): readonly RealFinish[] => {
    let f = kept.get(key);
    if (!f) kept.set(key, f = read(key));
    return f;
  };
  /** How many mods of each slot a finished item holds at the least: "any 2 of these 3", or every open slot okay mods fill. */
  let needs: readonly number[] | undefined;
  /** The positions of an item that each hold another mod: a second copy of one already on it is none a group needs. */
  const onceEach = (present: number): number => present & ~secondCopies(present, t.copies ?? []);
  const needsOf = (): readonly number[] => {
    const goals = t.keys.filter((_, i) => t.goal[i] === 1).map((k) => decodeState(k).present);
    return t.slotMasks.map((mask) => (goals.length ? Math.max(1, Math.min(...goals.map((g) => popcount(onceEach(g) & mask)))) : 1));
  };
  /** The resistance asked for, rolled or the held item's Essence copy of it (`flux.kept`). */
  const isWantedRes = (id: string): boolean => id === m.flux?.wanted || m.flux?.kept?.includes(id) === true;
  /**
   * The mods on a state that can be yours: all but a resistance only the Flux would have made so, locked. Nothing alters a
   * fractured mod, so it fills no slot (engineMap.ts names it as junk). Nor does any of them beside a low roll of one, short of the
   * one asked for: a Flux finishes no such item (engineMap.ts `pastTheOne`).
   */
  const usable = (key: string): number => {
    const { present, blocked, frac } = decodeState(key as StateKey);
    const lock = fracturedTarget(frac);
    const turns = (p: number): boolean => t.positions[p]?.some((id) => m.flux?.members.includes(id)) === true;
    const at = t.positions.map((_, p) => p).filter((p) => has(present, p) && turns(p));
    const on = m.flux !== undefined && t.positions.some((ids, p) => has(present, p) && ids.some(isWantedRes));
    const low = at.length > 0 && !on && t.positions.some((ids, p) => has(blocked, p) && (turns(p) || ids.some(isWantedRes)));
    return at.filter((p) => p === lock || low).reduce((n, p) => n & ~bit(p), present);
  };
  const slots = (key: string): readonly (readonly PolicyMod[])[] => {
    const present = usable(key);
    needs ??= needsOf();
    return t.slotMasks.flatMap((mask, k) => {
      const short = needs![k]! - popcount(onceEach(present) & mask);
      if (short <= 0) return [];
      const ids = t.positions.flatMap((p, i) => (has(mask, i) && !has(present, i) && !(t.copies ?? []).some((c) => has(c, i) && (c & present) !== 0) ? p : []));
      // The okay mods of a side (okayMods.ts) all read alike, an okay Essence's too: what lacks is any one of them. The Essence's
      // mod filled none until 2026-12-29, so a card holding two of three said "1 of 3 wanted mods".
      const okay = ids.map(okaySide).find((x) => x !== undefined) ?? t.positions.flatMap((p, i) => (has(mask, i) ? p.map(okaySide) : [])).find((x) => x !== undefined);
      const asked = m.flux && ids.includes(m.flux.wanted) ? [m.flux.wanted] : ids;
      const rolledToo = (text: string | null | undefined): boolean => asked.some((id) => { const mod = eng.data.mods.get(id); return mod?.text === text && mod?.source !== 'essence' && mod?.source !== 'perfect_essence'; });
      const lack: readonly PolicyMod[] = okay ? [{ text: OKAY_TEXT[okay], type: okay, okay: true }]
        : asked.map((id): PolicyMod => { const mod = eng.data.mods.get(id); return { ...(isBloodforged(id) ? { id } : {}), text: mod?.text ?? id, type: mod?.type ?? 'prefix', ...(rolledToo(mod?.text) ? {} : { essence: true }) }; })
          .filter((x, i, all) => all.findIndex((y) => y.text === x.text) === i);
      return Array.from({ length: short }, () => lack);
    });
  };
  const blocks = (key: string, x: PolicyMod): boolean => {
    const { text } = x, lacks = slots(key);
    if (!fitsBeside(x, lacks) && lacks.some((g) => g.some((y) => y.text === text))) return true;
    // Short of the one asked for, a Flux finishes no item with a low roll of its resistances on it (markovFromItem.ts `fluxTurns`).
    const { present } = decodeState(key as StateKey);
    const on = (id: string): boolean => t.positions.some((ids, p) => has(present, p) && ids.includes(id));
    // An Essence's low copy leaves room for the rolled one: it stops only the Flux, on an item that holds one for it to turn.
    if (fitsBeside(x, lacks) && !m.flux?.members.some(on)) return false;
    return m.flux !== undefined && ![m.flux.wanted, ...(m.flux.kept ?? [])].some(on) && [m.flux.wanted, ...m.flux.members].some((id) => eng.data.mods.get(id)?.text === text);
  };
  const familiesIn = (ids: readonly string[]): string[] => ids.flatMap((id) => { const mod = eng.data.mods.get(id); return mod ? familiesOf(mod) : []; });
  const wayOf = (key: string, x: PolicyMod): { carved: boolean; blocks: boolean } | undefined => {
    const st = decodeState(key as StateKey), inWay = t.obstacles.prefix | t.obstacles.suffix;
    const at = t.positions.findIndex((ids, p) => has(inWay, p) && has(st.present, p) && ids[0] === x.id);
    if (at < 0) return undefined;
    needs ??= needsOf();
    const own = familiesIn(t.positions[at]!), present = usable(key);
    const blocks = t.slotMasks.some((mask, k) => needs![k]! > popcount(onceEach(present) & mask) && t.positions.some((ids, p) => has(mask, p) && familiesIn(ids).some((f) => own.includes(f))));
    return { carved: flaggedTarget(st.flagged) === at, blocks };
  };
  return Object.defineProperties(Object.assign(finishOf, { slots, blocks, wayOf, lock, bars, forces, recosted: m.recosted === true }), {
    twins: { get: () => (twins ??= twinsOf(eng, m)) }, essences: { get: () => (essences ??= essencesOf(eng, m)) },
  });
}
