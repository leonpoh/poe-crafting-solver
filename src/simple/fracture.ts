// "Fracture here?" — one decision at one moment, checked with ordinary solves.
//
// A Fracturing Orb locks one random modifier of a Rare with at least four, and an item holds one fractured
// modifier at most (the engine offers no orb on one: markovFracture.ts `fractureOffered`). The solver prices an
// item that is ALREADY fractured, so the question "should I fracture
// this four-mod item?" is answered by pricing the item as it is, then once with each of its mods locked:
// the orb picks one of them at random, so the average of those prices plus the orb is what fracturing
// costs. Only items holding a wanted mod are asked, and only a few per plan, so it stays cheap.
import { isCarved } from '../lib/itemMoves.ts';
import type { EngineBaseMods, EngineMarkovResult, EnginePolicyNode, ExistingItem, ItemModInput, TargetInput } from '../lib/engineTypes.ts';
import type { SolveRequest } from '../lib/solve.ts';
import { FRACTURING_KEY } from '../../packages/optimizer/src/markovFracture.ts';
import type { WalkStep } from './words.ts';

/**
 * Does this step start from an item holding a fractured mod (fracture first's steps 1 and 2, or a pasted
 * item)? Nothing removes a fractured mod, so every item of its plan holds one, and none can take the orb.
 */
export function holdsFracture(req: SolveRequest): boolean {
  const item = req.kind === 'item' ? req.item : 'item' in req.from ? req.from.item : undefined;
  return !!item && [...item.prefixes, ...item.suffixes].some((m) => m.fractured === true);
}

/**
 * Does this step's plan get the "Fracture here?" checks? Only a step from a held item (from a white base the plan
 * starts over on a new one, and a held item's price would make every messy four-mod item look worth saving), one
 * not fractured already (`holdsFracture`), and one solved WITH the Fracturing Orb: a step that left the orb out
 * (the craft form's option, off by default since 2026-12-16, or the orb among the currencies the player doesn't
 * have) never offers it on its cards.
 */
export function fractureAsked(req: SolveRequest): boolean {
  const fromWhite = req.kind === 'lab' && !('item' in req.from);
  return !fromWhite && !holdsFracture(req) && !(req.excluded ?? []).includes(FRACTURING_KEY);
}

/**
 * The four-mod items of a plan worth asking about: Rare, four mods, at least one wanted, and no fractured mod
 * yet (one the plan's own Fracturing Orb locked); the route first. Nor one holding the mod a Desecration placed:
 * from 1.0 (patch notes 1.0.0) a desecrated modifier cannot be fractured and the orb needs four it can lock, so a
 * four-mod item with one has three and cannot take the orb (markovActions.ts `fractureOutcomes`).
 */
export function fractureCandidates(steps: readonly WalkStep[], max = 3): WalkStep[] {
  const mods = (n: EnginePolicyNode) => n.present.length + n.blocked.length + (n.obstacles?.length ?? 0) + n.junkPrefixes + n.junkSuffixes;
  return steps
    .filter((st) => st.node.rarity === 'rare' && mods(st.node) === 4 && st.node.present.length > 0 && !st.node.isGoal
      && st.node.fracturedTarget === undefined && st.node.fracturedJunk === undefined
      && st.node.desecratedTarget === undefined && st.node.desecratedJunk === undefined)
    .sort((a, b) => Number(b.onRoute) - Number(a.onRoute) || (b.node.visitRate ?? 0) - (a.node.visitRate ?? 0))
    .slice(0, max);
}

/** One mod of the item, as the check names it: a wanted mod by its id, or a junk one by its side. */
export interface LockSlot {
  readonly kind: 'want' | 'junk'; readonly side: 'prefix' | 'suffix'; readonly modId: string; readonly text: string; readonly tierDisplay: number;
  /** The mod the item's one Desecration placed (`desecratedJunk` / `desecratedTarget`): the item can't take another. */
  readonly desecrated?: true;
}

/**
 * The item a policy state stands for, as a held item the solver can start from. A junk mod is stood in
 * for by an ordinary mod of that side whose family no target uses (the solver only counts junk, so which
 * one barely matters; the stand-in only has to occupy the slot and the family it blocks).
 *
 * Where the item's Desecration went is kept: on a wanted mod, or on one stand-in of the junk side it landed
 * on. Without the mark the check priced an item that could still be desecrated, as it is and with each lock.
 * An item holding a liquid emotion's crafted mod (a jewel) is not checked: a stand-in can't carry that.
 */
export function slotsOf(node: EnginePolicyNode, targets: readonly TargetInput[], mods: EngineBaseMods, textOf: (modId: string) => string): LockSlot[] | null {
  // Keep the check to plain items.
  if (node.blocked.length > 0) return null;
  if (node.craftedJunk || node.craftedTarget || node.allowedMod) return null;
  const want: LockSlot[] = [];
  for (const m of node.present) {
    const t = targets.find((x) => textOf(x.modId) === m.text);
    if (!t) return null;
    want.push({ kind: 'want', side: m.type, modId: t.modId, text: m.text, tierDisplay: t.tierDisplay, ...(isCarved(node, m) ? { desecrated: true as const } : {}) });
  }
  if (node.desecratedTarget !== undefined && !want.some((w) => w.desecrated)) return null;
  // An unwanted mod an essence made is named by the plan, so it is itself rather than a stand-in. Any other obstacle
  // blocks a wanted mod, which no stand-in does.
  const made: LockSlot[] = [];
  for (const o of node.obstacles ?? []) {
    const m = o.essence && (o.type === 'prefix' ? mods.prefixes : mods.suffixes).find((x) => x.text === o.text && (x.source === 'essence' || x.source === 'perfect' || x.source === 'alloy'));
    if (!m) return null;
    made.push({ kind: 'junk', side: o.type, modId: m.id, text: m.text, tierDisplay: m.tiers.length });
  }
  const families = new Set(targets.map((t) => [...mods.prefixes, ...mods.suffixes].find((m) => m.id === t.modId)?.family));
  const junkFor = (side: 'prefix' | 'suffix', n: number): LockSlot[] => {
    const pool = (side === 'prefix' ? mods.prefixes : mods.suffixes).filter((m) => m.source === 'normal' && !families.has(m.family));
    const out: LockSlot[] = [];
    const used = new Set<string>();
    for (const m of pool) {
      if (out.length === n) break;
      if (used.has(m.family)) continue;
      used.add(m.family);
      const marked = node.desecratedJunk === side && out.length === 0;
      out.push({ kind: 'junk', side, modId: m.id, text: m.text, tierDisplay: m.tiers.length, ...(marked ? { desecrated: true as const } : {}) });
    }
    return out.length === n ? out : [];
  };
  const jp = junkFor('prefix', node.junkPrefixes), js = junkFor('suffix', node.junkSuffixes);
  if (jp.length !== node.junkPrefixes || js.length !== node.junkSuffixes) return null;
  return [...want, ...made, ...jp, ...js];
}

/**
 * Can a Fracturing Orb be played on the item these slots stand for: four mods it can lock (1.0, patch notes 1.0.0)?
 * The mod a Desecration placed (marked `desecrated`) and a wanted mod of the desecrated pool are never locked and
 * do not count.
 */
export function orbTakes(slots: readonly LockSlot[], mods: EngineBaseMods): boolean {
  const carved = new Set([...mods.prefixes, ...mods.suffixes].filter((m) => m.source === 'desecrated').map((m) => m.id));
  return slots.filter((s) => !s.desecrated && !carved.has(s.modId)).length >= 4;
}

/** The held item with `lock` (an index into `slots`, or none) fractured. */
export function itemWith(slots: readonly LockSlot[], baseId: string, level: number, lock: number | null, runes?: readonly string[]): ExistingItem {
  const mod = (s: LockSlot, i: number): ItemModInput => ({
    modId: s.modId, tierDisplay: s.tierDisplay, ...(i === lock ? { fractured: true } : {}), ...(s.desecrated ? { desecrated: true } : {}),
  });
  return {
    baseId, level, rarity: 'rare',
    prefixes: slots.map((s, i) => [s, i] as const).filter(([s]) => s.side === 'prefix').map(([s, i]) => mod(s, i)),
    suffixes: slots.map((s, i) => [s, i] as const).filter(([s]) => s.side === 'suffix').map(([s, i]) => mod(s, i)),
    ...(runes?.length ? { runes } : {}),
  };
}

/**
 * The check's five solves: the held item as it is, then with each of its four mods locked (`itemWith`), for the same
 * targets and under the same rules as the plan's own step. `excluded` is one of those rules: a split's step 1 that saves
 * the Desecration for step 2 excludes every bone, and a step 2 whose step 1 took the crafted slot excludes the Mark
 * (SimpleApp's stages). Without it the check priced moves the plan is barred from. So are the two left out until
 * 2026-12-23: a step that must end without a desecrated mod, and the base's own quality cap (a Breach Ring's 40%).
 * A new field of `SolveRequest` that changes the model's rules (checkAnswer.ts `rulesOf`) goes here too.
 */
export function lockRequests(slots: readonly LockSlot[], req: SolveRequest, baseId: string, level: number): SolveRequest[] {
  return ([null, 0, 1, 2, 3] as const).map((lock) => ({
    kind: 'item', item: itemWith(slots, baseId, level, lock, req.runes), targets: req.targets,
    ...(req.spare ? { spare: req.spare } : {}), ...(req.effort ? { effort: req.effort } : {}),
    ...(req.excluded?.length ? { excluded: [...req.excluded] } : {}),
    ...(req.boneFreeEnd ? { boneFreeEnd: true } : {}),
    ...(req.maxQuality !== undefined ? { maxQuality: req.maxQuality } : {}),
  }));
}

/**
 * Can this step's plan set a ruined item aside for a new one? Only a plan with a start-over: from a white base, a
 * step that buys its starting item again (`rebuyable`), or a held item's plan read from a new base's
 * (`freshFallback`, solve.ts `withFreshFallback`). A split's step 2 starts from step 1's item and a pasted item is
 * the player's only copy: neither can make another.
 */
export function canStartOver(m: EngineMarkovResult, req: SolveRequest): boolean {
  if (req.kind !== 'lab') return false;
  return !('item' in req.from) || req.rebuyable === true || m.freshFallback === true;
}

/**
 * What finishing costs once the orb has locked one mod, read off that lock's solve: its exact cost; never
 * finishing (Infinity) when the lock leaves an item that can't be finished (a junk mod locked with no room left
 * on its side) and the step can't start over; otherwise undefined, no number. Where the step could start over,
 * a ruined item costs a new starting item plus the plan from it, which is not read here; and a solve that ran out
 * of time or room, or did not settle, says nothing about the item. A ruined item was priced at the plan's own
 * start value before, a new copy of the step's starting item for free.
 */
export function lockCost(r: EngineMarkovResult, startsOver: boolean): number | undefined {
  if (r.feasible && r.bound === 'exact' && Number.isFinite(r.expectedCost)) return r.expectedCost;
  const dead = r.applicable !== false && !r.feasible && r.bound === 'exact' && r.expectedCost === Infinity
    && r.stoppedEarly !== true && (r as { readonly tooBig?: unknown }).tooBig !== true;
  return dead && !startsOver ? Infinity : undefined;
}

/**
 * What finishing the item costs without the orb: the smaller of the check's own solve of it, which can never start over
 * (`lockRequests`), and what the plan pays from here (`planned`, the card's own cost). Until 2026-12-29 only the first was
 * read, so a card whose plan starts over cheaply said the orb saved money while the plan beside it cost half as much.
 */
export function withoutOrb(solved: number | undefined, planned: number): number | undefined {
  const known = [solved, planned].filter((x): x is number => x !== undefined && Number.isFinite(x));
  return known.length ? Math.min(...known) : undefined;
}

/** How many of an item's mods a Fracturing Orb can lock: all of them but the one a Desecration placed (1.0). */
const lockable = (n: EnginePolicyNode): number => n.present.length + n.blocked.length + (n.obstacles?.length ?? 0) + n.junkPrefixes + n.junkSuffixes
  - (n.desecratedTarget !== undefined || n.desecratedJunk !== undefined ? 1 : 0);

/**
 * Can the card's own move leave an unfinished item the orb no longer works on (fewer than four mods it can lock)? An
 * Annulment does, and a bone on a full side, which takes a mod off first. A bone with room only adds one: the four stay.
 */
export function orbLostAfter(st: Pick<WalkStep, 'nextNode' | 'otherwise'>): boolean {
  return [st.nextNode, ...st.otherwise.map((o) => o.node)].some((n) => n !== undefined && !n.isGoal && n.isRestart !== true && n.rarity === 'rare' && lockable(n) < 4);
}

/** The verdict: what the item costs to finish without the orb (`withoutOrb`), with each mod locked, and with a Fracturing Orb. */
export interface FractureVerdict {
  readonly asIs: number;
  readonly locked: readonly { readonly slot: LockSlot; readonly cost: number }[];
  /** The orb's price plus the average of the locked prices — the orb picks one of the four at random. */
  readonly withOrb: number;
  readonly orb: number;
  readonly saves: number;
}

export function verdictOf(asIs: number, slots: readonly LockSlot[], lockedCosts: readonly number[], orb: number): FractureVerdict {
  const avg = lockedCosts.reduce((a, b) => a + b, 0) / lockedCosts.length;
  return { asIs, locked: slots.map((slot, i) => ({ slot, cost: lockedCosts[i]! })), withOrb: avg + orb, orb, saves: asIs - (avg + orb) };
}
