// Which card of a plan the player's item is on, read from the text the game copies on Ctrl+C.
//
// The in-game overlay (overlay-app/) shows a plan's step cards over the game. After each orb the player hovers
// the item and presses Ctrl+C, and this decides which state of the solved plan that item is: the same reading
// a step card draws (which wanted mods it holds, which sit below their tier, how much junk on each side, where
// the Desecration and the Fracturing Orb landed), so an item matches exactly the card that looks like it.
//
// It never guesses: an item no state of the plan looks like is "not in the plan", and the overlay says so.
// Where several states look alike (they differ only in how low the junk sits, which only a Whittling move
// reads), the item's own tiers decide when the copy shows them, then the move the player just made.
import type { PatchData } from '../../packages/engine/src/types.ts';
import { ALLOWED_PREFIX_MOD, ALLOWED_SUFFIX_MOD, comesFractured } from '../../packages/engine/src/comesFractured.ts';
import { familiesOf } from '../../packages/engine/src/pool.ts';
import { essenceRivals, isEssenceMod } from '../../packages/engine/src/probability.ts';
import type { EngineMarkovResult, EnginePolicyNode, PolicyMod, TargetInput } from '../lib/engineTypes.ts';
import type { SolveRequest } from '../lib/solve.ts';
import { voidTier } from '../../packages/optimizer/src/flux.ts';
import { plainRow } from '../../packages/engine/src/baseLookup.ts';
import { withRunes } from '../../packages/engine/src/runes.ts';
import { NO_CHOICES, readPastedItem, type PasteReading, type PasteRow } from '../lib/pasteItem.ts';
import { OKAY_TEXT } from '../lib/okayMods.ts';
import { rollsAlike } from '../lib/rollsAlike.ts';
import { englishItemText } from '../lib/itemTextLang.ts';
import { boneLine, lowRollLines } from '../simple/keyLevels.ts';

/** One part of a plan, as the overlay follows it: its request (targets, start item) and its solved plan(s). */
export interface MatchStage {
  readonly req: SolveRequest;
  /** The plan the cards draw. A step 2 that depends on where step 1's Desecration went has one per case. */
  readonly plans: readonly EngineMarkovResult[];
}

/** Where the player is: a stage, which of its plans (0 unless step 2 has a plan per case), and a state of it. */
export interface Place { readonly stage: number; readonly plan?: number; readonly key: string }

/** A Flux an item still needs: its name, and the modifiers it turns and makes. */
export interface FluxLeft { readonly name: string; readonly held: string; readonly wanted: string }

export type ItemMatch =
  /**
   * The item is this state. `goal`: the part (or the craft) is finished. `sure` false: a plain Ctrl+C whose lines
   * another grouping of mods also prints (a stat two mods share prints once, summed), so this is the likeliest card,
   * not a certain one; Ctrl+Alt+C names every mod and settles it.
   */
  | { readonly kind: 'match'; readonly stage: number; readonly plan: number; readonly key: string; readonly goal: boolean; readonly sure: boolean;
      /** On a finished item: its unwanted mods per side, low rolls and all, as a part's ending counts them (carry.ts `describe`). */
      readonly rest?: { readonly jp: number; readonly js: number };
      /** On the finished craft: the Flux it still needs, for the resistance (`held`) that landed instead of the wanted one. */
      readonly flux?: FluxLeft }
  /** An item of this base that no state of the plan looks like. `extra`: what it holds that the plan has no place for. */
  | { readonly kind: 'off'; readonly extra: readonly string[]; /** It has no mods: a white base. */ readonly white?: true }
  /** A plain Ctrl+C that reads as two different cards (a stat two mods share prints once, summed): copy with Ctrl+Alt+C. */
  | { readonly kind: 'unsure' }
  /** A Desecration not yet revealed at the Well of Souls: nothing to match until it is. */
  | { readonly kind: 'unrevealed' }
  /** Corrupted or mirrored, and not the finished item: no orb of the plan can change it any more. */
  | { readonly kind: 'dead' }
  /** Another item (a ring copied to price it, another base): ignored, the overlay stays where it is. */
  | { readonly kind: 'other' }
  /** Not an item at all. */
  | { readonly kind: 'none' };

/** The base a stage crafts. */
export function baseOf(req: SolveRequest): string {
  return req.kind === 'item' ? req.item.baseId : 'item' in req.from ? req.from.item.baseId : req.from.baseId;
}

/** Ctrl+Alt+C heads every mod with `{ Prefix Modifier … }` (parseItem.ts). */
const ADVANCED = /^\{[^}]*Modifier/m;

const runedData = new WeakMap<PatchData, Map<string, PatchData>>();

/**
 * The game data as the plan's item reads: its base with the plan's runes socketed. A rune's own mods (Thrud's Might on a
 * Spear) are in no pool of the bare base, so a copy that held one lost it and went to a card with a junk mod fewer
 * (2026-12-29). A rune socketed for the last step counts on every step: no other item of the plan can hold its mods.
 */
export function readsRunes(data: PatchData, stages: readonly MatchStage[]): PatchData {
  const runes = [...new Set(stages.flatMap((s) => [...(s.req.runes ?? []), ...(startItem(s.req)?.runes ?? [])]))].sort();
  if (runes.length === 0) return data;
  const rows = new Set(stages.map((s) => plainRow(baseOf(s.req))));
  const key = [...runes, ...rows].join('|');
  let byKey = runedData.get(data);
  if (!byKey) { byKey = new Map(); runedData.set(data, byKey); }
  let out = byKey.get(key);
  if (!out) {
    out = { ...data, bases: new Map([...data.bases].map(([id, b]) => [id, rows.has(plainRow(id)) ? withRunes(b, runes) : b])) };
    byKey.set(key, out);
  }
  return out;
}

const startItem = (req: SolveRequest) => (req.kind === 'item' ? req.item : 'item' in req.from ? req.from.item : undefined);

/**
 * Whether a position's label names a mod's text. A label is its mods' texts joined with " or " (engineMap.ts
 * `positionLabel`), and a text can hold an " or " of its own ("+# to Strength, Dexterity or Intelligence", an Essence
 * of the Infinite's), so the text is looked for whole rather than among the label's pieces.
 */
const names = (label: string, text: string): boolean => ` or ${label} or `.includes(` or ${text} or `);

/** What a card shows of an item: the reading two items must share to be the same card. */
interface Look {
  readonly rarity: string;
  readonly present: readonly string[];
  readonly blocked: readonly string[];
  readonly obstacles: readonly string[];
  readonly jp: number;
  readonly js: number;
  readonly desecratedTarget?: string | undefined;
  readonly desecratedJunk?: string | undefined;
  readonly fracturedTarget?: string | undefined;
  readonly fracturedJunk?: string | undefined;
  readonly mark: boolean;
  /** The side Potent Liquid Contempt's "+1 allowed" mod sits on, on a jewel holding one. */
  readonly allowedMod?: 'prefix' | 'suffix' | undefined;
  /** The side of the mod of Potent Liquid Ferocity's two that nobody asked for. */
  readonly craftedJunk?: 'prefix' | 'suffix' | undefined;
}

const sig = (l: Look): string => [
  l.rarity, [...l.present].sort().join('&'), [...l.blocked].sort().join('&'), [...l.obstacles].sort().join('&'),
  `${l.jp}:${l.js}`, l.desecratedTarget ?? '', l.desecratedJunk ?? '', l.fracturedTarget ?? '', l.fracturedJunk ?? '', l.mark ? 'M' : '',
  l.allowedMod ?? '', l.craftedJunk ?? '',
].join('|');

/**
 * The item with its low rolls read as plain junk, as a later part's cards draw what the part before left (carry.ts
 * `describe`): a low Cold Resistance beside the Life that finished part 1 is "Junk suffix" on every card of part 2.
 */
function lowAsJunk(l: Look, low: { readonly prefixes: number; readonly suffixes: number }, sideOf: (at: string) => 'prefix' | 'suffix' | undefined): Look {
  const onLow = (at: string | undefined) => (at !== undefined && l.blocked.includes(at) && !l.present.includes(at) ? sideOf(at) : undefined);
  const bone = onLow(l.desecratedTarget), lock = onLow(l.fracturedTarget);
  return {
    ...l, blocked: [], jp: l.jp + low.prefixes, js: l.js + low.suffixes,
    ...(bone ? { desecratedTarget: undefined, desecratedJunk: bone } : {}), ...(lock ? { fracturedTarget: undefined, fracturedJunk: lock } : {}),
  };
}

/**
 * The item with every resistance a Flux could turn (`standIns`) read as plain junk: a part drawn from the item that finished
 * the part before knows that item's unwanted mods by side alone (`rest`), so its cards draw a Cold Resistance the player
 * never asked for as "Junk suffix", while a copy names it.
 */
function unasked(l: Look, standIns: ReadonlySet<string>): Look | undefined {
  const at = l.present.filter((x) => standIns.has(x));
  if (at.length === 0) return undefined;
  const bone = l.desecratedTarget !== undefined && at.includes(l.desecratedTarget);
  const lock = l.fracturedTarget !== undefined && at.includes(l.fracturedTarget);
  return {
    ...l, present: l.present.filter((x) => !standIns.has(x)), js: l.js + at.length,
    ...(bone ? { desecratedTarget: undefined, desecratedJunk: 'suffix' as const } : {}), ...(lock ? { fracturedTarget: undefined, fracturedJunk: 'suffix' as const } : {}),
  };
}

/**
 * The wanted mods of a stage its plan never tells apart, each with the name of its set: alternatives of one slot (or a Flux's
 * resistances) that roll alike, which the solver keeps under one name ("Lightning" as "Fire": markovSymmetry.ts, and
 * realFinish.ts `twinsOf`, which reads the same off the plan's table). No state of the plan then has the second further on
 * than the first; were they two mods to it, their equal weights would draw both.
 */
function twinsIn(data: PatchData, stage: MatchStage): ReadonlyMap<string, string> {
  const alike = askedOf(data, stage).flatMap((t) => {
    const mod = data.mods.get(t.modId);
    const rolls = rollsAlike(mod);
    return t.slot !== undefined && !t.okay && rolls !== undefined
      ? [{ text: mod?.text ?? t.modId, kind: `${t.slot}|${t.tierDisplay}|${rolls}` }] : [];
  });
  const pairs = alike.flatMap((a, i) => alike.slice(i + 1).filter((b) => b.kind === a.kind && b.text !== a.text).map((b) => ({ a: a.text, b: b.text, up: false, down: false })));
  const out = new Map<string, string>();
  if (pairs.length === 0) return out;
  for (const m of stage.plans) {
    for (const n of m.nodes) {
      const on = (text: string): number => (n.present.some((x) => x.text === text) ? 2 : n.blocked.some((x) => x.text === text) ? 1 : 0);
      for (const p of pairs) { const d = on(p.a) - on(p.b); if (d > 0) p.up = true; else if (d < 0) p.down = true; }
    }
  }
  for (const { a, b, up, down } of pairs) {
    if (up === down) continue;
    const set = out.get(a) ?? out.get(b) ?? a;
    out.set(a, set);
    out.set(b, set);
  }
  return out;
}

/** The look with its twins (`twinsIn`) named by their place in the set: held ones first, then low ones, a marked one first of each. */
function untwinned(l: Look, twins: ReadonlyMap<string, string>): Look {
  if (twins.size === 0) return l;
  const frac = l.fracturedTarget?.split('&') ?? [];
  const to = new Map<string, string>();
  const seen = new Map<string, number>();
  const mark = (x: string): number => (x === l.desecratedTarget ? 2 : 0) + (frac.includes(x) ? 1 : 0);
  for (const [list, word] of [[l.present, 'held'], [l.blocked, 'low']] as const) {
    for (const x of [...list].filter((y) => twins.has(y)).sort((p, q) => mark(q) - mark(p))) {
      const k = `${twins.get(x)!} ${word}`;
      const i = seen.get(k) ?? 0;
      seen.set(k, i + 1);
      if (!to.has(x)) to.set(x, `${k} ${i}`);
    }
  }
  const as = (x: string): string => to.get(x) ?? x;
  return {
    ...l, present: l.present.map(as), blocked: l.blocked.map(as),
    desecratedTarget: l.desecratedTarget === undefined ? undefined : as(l.desecratedTarget),
    fracturedTarget: l.fracturedTarget === undefined ? undefined : frac.map(as).sort().join('&'),
  };
}

/** A card's name for a position, for matching. `side`: the position's, where it is known. */
interface Naming {
  (label: string, side: Side | undefined): string;
  /** The label alone, told apart by side where the stage has mods with these words on both. */
  readonly sided: (label: string, side: Side | undefined) => string;
}
type Side = 'prefix' | 'suffix';

/**
 * How a stage's cards name a position, for matching. In a craft by the mods a player doesn't want, a card says "Any okay
 * suffix" for a rolled mod but names the one an Essence makes, and the item's text can't tell the two apart: both are read
 * as "Any okay suffix" here. Every other craft's names are left as they are.
 */
function namingOf(data: PatchData, stage: MatchStage): Naming {
  const okay = stage.req.targets.filter((t) => t.okay);
  const to = new Map<string, string>();
  // "#% increased Rarity of Items found" is a ring's prefix and its suffix. By its words alone the suffix was read as the
  // prefix too, and a ring with one of the two wanted was called finished (2026-12-29).
  const sides = new Map<string, Set<Side>>();
  const seen = (text: string, side: Side): void => { const at = sides.get(text) ?? new Set(); at.add(side); sides.set(text, at); };
  for (const t of askedOf(data, stage)) { const mod = data.mods.get(t.modId); if (mod) seen(mod.text ?? t.modId, mod.type); }
  for (const m of stage.plans) for (const n of m.nodes) for (const x of [...n.present, ...n.blocked, ...(n.obstacles ?? [])]) seen(x.text, x.type);
  const sided = (label: string, side: Side | undefined): string => (side === 'suffix' && (sides.get(label)?.size ?? 0) > 1 ? `${label} (suffix)` : label);
  if (okay.length > 0) for (const m of stage.plans) {
    for (const n of m.nodes) {
      for (const x of [...n.present, ...n.blocked]) {
        if (x.okay || (x.essence && okay.some((t) => { const mod = data.mods.get(t.modId); return mod?.type === x.type && names(x.text, mod.text ?? t.modId); }))) to.set(x.text, OKAY_TEXT[x.type]);
      }
    }
  }
  return Object.assign((label: string, side: Side | undefined) => to.get(label) ?? sided(label, side), { sided });
}

function nodeLook(n: EnginePolicyNode, as: Naming): Look {
  const labels = (xs: readonly PolicyMod[] | undefined): string[] => (xs ?? []).map((x) => as(x.text, x.type));
  const sideOf = (text: string): Side | undefined => [...n.present, ...n.blocked, ...(n.obstacles ?? [])].find((x) => x.text === text)?.type;
  return {
    rarity: n.rarity, present: labels(n.present), blocked: labels(n.blocked), obstacles: labels(n.obstacles),
    jp: n.junkPrefixes, js: n.junkSuffixes,
    desecratedTarget: n.desecratedTarget === undefined ? undefined : as(n.desecratedTarget, n.desecratedSide ?? sideOf(n.desecratedTarget)), desecratedJunk: n.desecratedJunk,
    // Several fractured by one reforge (Forgemarks): all of them, in one order, as the item's are read.
    fracturedTarget: n.fracturedTarget === undefined ? undefined : [n.fracturedTarget, ...(n.fracturedAlso ?? [])].map((x, i) => as(x, (i === 0 ? n.fracturedSide : undefined) ?? sideOf(x))).sort().join('&'),
    fracturedJunk: n.fracturedJunk,
    mark: n.abyssMark === true, allowedMod: n.allowedMod, craftedJunk: n.craftedJunk,
  };
}

/** Each junk mod's place against the Whittling level lines, as `EnginePolicyNode.lowJunk.under` counts it. */
type Under = ReadonlyMap<number, { prefixes: number; suffixes: number }>;

const underKey = (u: Under): string => [...u.entries()].filter(([, v]) => v.prefixes + v.suffixes > 0)
  .sort((a, b) => a[0] - b[0]).map(([l, v]) => `${l}:${v.prefixes}:${v.suffixes}`).join(',');

/**
 * Whether a card holds the bone's unwanted mod and its low rolls under the lines the item's sit under. `lowJunk` counts
 * neither, so two cards can look the same and say another orb: the Whittling omen goes on the one where it is sure to
 * take the bone's mod (2026-12-29). True wherever the item or the plan says no level.
 */
function detailsFit(n: EnginePolicyNode, r: Reading, as: Naming): boolean {
  // Nor does a look say whether a jewel's wanted mod was made by a liquid emotion: the game prints it as crafted, a jewel holds
  // one such mod, and the plan plays another emotion only where that place is free (2026-12-29).
  if ((n.craftedTarget && as(n.craftedTarget.text, n.craftedTarget.type)) !== r.crafted) return false;
  // A wanted mod "or its essence" has a card for each, of the same words: the essence's takes the item's one crafted place, so
  // the plan may go on with another orb (2026-12-29).
  if (n.present.some((x) => { const by = r.byEssence.get(as(x.text, x.type)); return by !== undefined && by !== (x.essence === true); })) return false;
  const lines = n.lowJunk?.lines;
  if (!lines) return true;
  const under = (ilvl: number): number => { const b = lines.filter((l) => l <= ilvl).length; return b < lines.length ? b : -1; };
  const bone = boneLine(n);
  if (bone !== undefined && r.boneLow !== undefined && under(r.boneLow) !== bone) return false;
  const rolls = lowRollLines(n);
  return n.blocked.every((x, i) => { const ilvl = r.lows.get(as(x.text, x.type)); return ilvl === undefined || under(ilvl) === (rolls[i] ?? -1); });
}

interface Reading {
  readonly look: Look;
  /** The same with its low rolls as plain junk (`lowAsJunk`), where it has any. */
  readonly plain?: Look | undefined;
  /** The same with the resistances only a Flux would use as plain junk too (`unasked`), where it holds one. */
  readonly bare?: Look | undefined;
  /** Junk mods with the item level of their tier, for the Whittling lines. Undefined level: not read. */
  readonly junk: readonly { readonly side: 'prefix' | 'suffix'; readonly ilvl: number | undefined }[];
  /** The item level of the bone's unwanted mod, and of each low roll by its position: a Whittling plan keeps these apart from the junk. */
  readonly boneLow?: number | undefined;
  readonly lows: ReadonlyMap<string, number | undefined>;
  /** Each wanted mod on the item by its position: whether an essence made it. None for an okay one, whose card doesn't say. */
  readonly byEssence: ReadonlyMap<string, boolean>;
  /** The mod a liquid emotion made, on a jewel, where a card names it. */
  readonly crafted?: string | undefined;
  /** Mods the stage has no place for, in the game's words. */
  readonly strays: readonly string[];
  /** The item is one the stage's plan ends on: its unwanted mods fit the free slots (`restAllowed`). */
  readonly ends: boolean;
  /** What the stage asks for is on the item, each mod at its tier and as many of a group as it needs: the stage is
   *  done, if the rest of the item is what a finished one may hold. */
  readonly done: boolean;
  /** Its unwanted mods per side: the junk, and those tracked by name (obstacles and low rolls). */
  readonly rest: { readonly jp: number; readonly js: number };
}

/** A mod's words with each number as the rolled mods write it. */
const asTemplate = (text: string): string => text.replace(/\d+(?:\.\d+)?/g, '#');

/**
 * The Perfect Essences' (or Alloys') copies of a wanted mod that an earlier part asked for and this one doesn't, each with
 * the wanted mod it is here: "30% increased Movement Speed" finishes part 1 as well as the rolled mod does, and part 2 asks
 * for the rolled mod alone (essenceTwins.ts pairs them for part 1, carry.ts `fit` reads the item so for part 2's cards).
 */
function madeBefore(data: PatchData, stages: readonly MatchStage[], si: number): ReadonlyMap<string, string> {
  const asked = stages[si]!.req.targets;
  const out = new Map<string, string>();
  for (const t of stages.slice(0, si).flatMap((s) => s.req.targets)) {
    const mod = data.mods.get(t.modId);
    if (!mod || mod.source === 'normal' || asked.some((x) => x.modId === t.modId)) continue;
    const same = asked.find((x) => { const m = data.mods.get(x.modId); return m !== undefined && m.type === mod.type && asTemplate(m.text ?? m.id) === asTemplate(mod.text ?? mod.id); });
    if (same) out.set(t.modId, same.modId);
  }
  return out;
}

/**
 * The okay mods an earlier part asked for and this one doesn't list, where this part still wants any okay mod on their side:
 * an okay Essence's ("Anything except mods I don't want"). Part 2's cards count it as one (carry.ts `fit`), and read as junk
 * it was on a card with a mod too few and an orb to take it off, or on none (2026-12-29).
 */
function okayBefore(data: PatchData, stages: readonly MatchStage[], si: number): readonly TargetInput[] {
  const asked = stages[si]!.req.targets;
  const side = (t: TargetInput): string | undefined => data.mods.get(t.modId)?.type;
  return stages.slice(0, si).flatMap((s) => s.req.targets)
    .filter((t) => t.okay && !asked.some((x) => x.modId === t.modId) && asked.some((x) => x.okay && side(x) === side(t)));
}

/** The item as a card of this stage would draw it. `made`: see `madeBefore`; `before`: `okayBefore`. */
function readFor(data: PatchData, stage: MatchStage, rows: readonly PasteRow[], rarity: string, as: Naming, made: ReadonlyMap<string, string>, before: readonly TargetInput[]): Reading {
  const req = stage.req;
  const targets = askedOf(data, stage);
  // Every position this stage's plan names, with its side: what an item's mod can be filed under.
  const positions = new Map<string, { side: Side; obstacle: boolean; words: string }>();
  for (const m of stage.plans) {
    for (const n of m.nodes) {
      for (const x of [...n.present, ...n.blocked]) {
        const at = as(x.text, x.type);
        if (!positions.has(at)) positions.set(at, { side: x.type, obstacle: false, words: at === as.sided(x.text, x.type) ? x.text : at });
      }
      // An essence's own can print the same words as a wanted mod: it is told by its id, below, never by its words.
      for (const x of n.obstacles ?? []) if (!x.essence) positions.set(as.sided(x.text, x.type), { side: x.type, obstacle: true, words: x.text });
    }
  }
  const textOf = (id: string): string => data.mods.get(id)?.text ?? id;
  const okay = new Map(targets.filter((t) => t.okay).map((t) => [t.modId, t]));
  const okayHere = new Map([...before.map((t) => [t.modId, t] as const), ...okay]);
  const positionOf = (id: string, side: 'prefix' | 'suffix'): string | undefined => {
    if (okayHere.has(id)) return OKAY_TEXT[side];
    const t = textOf(id);
    for (const [label, p] of positions) if (p.side === side && names(p.words, t)) return label;
    return undefined;
  };
  // A different mod of a wanted mod's family, on its side, blocks it (markovSiblings.ts).
  const siblingOf = (id: string, side: 'prefix' | 'suffix'): string | undefined => {
    const mod = data.mods.get(id);
    if (!mod) return undefined;
    const fams = new Set(familiesOf(mod));
    for (const t of targets) {
      const tm = data.mods.get(t.modId);
      if (!tm || t.okay || tm.id === id || tm.type !== side || !familiesOf(tm).some((f) => fams.has(f))) continue;
      const at = positionOf(tm.id, side);
      if (at) return at;
    }
    return undefined;
  };
  // A mod the stage's start item already held fractured is part of the base: the solve took it out of the craft.
  const start = startItem(req);
  const lockedAtStart = new Set([...(start?.prefixes ?? []), ...(start?.suffixes ?? [])].filter((m) => m.fractured).map((m) => m.modId));

  // Potent Liquid Ferocity adds one of two mods; the other one than asked for is drawn apart from the junk, unless the
  // stage's start item held it: the plan then tracks that one by name, among the obstacles (`resolveSiblings`).
  const jewel = data.bases.get(baseOf(req));
  const heldAtStart = new Set([...(start?.prefixes ?? []), ...(start?.suffixes ?? [])].map((m) => m.modId));
  // The unwanted mods an essence made that the stage starts with, or that a wanted one's essence gives instead (the Essence of
  // the Infinite's other attributes): its plan draws each by name while it is on the item.
  const instead = targets.flatMap((t) => { const mod = data.mods.get(t.modId); return mod && jewel ? essenceRivals(data, jewel.pools.essence, mod).map((m) => m.id) : []; });
  const madeByEssence = new Set([...heldAtStart, ...instead]
    .filter((id) => stage.plans.some((m) => m.nodes.some((n) => n.obstacles?.some((x) => x.essence && x.text === textOf(id) && x.type === data.mods.get(id)?.type)))
      && isEssenceMod(data.mods.get(id)!) && !targets.some((t) => t.modId === id)));
  const isOther = (id: string): boolean => jewel?.pairedEmotions?.includes(jewel.emotions?.[id] ?? '') === true && !heldAtStart.has(id);

  // The resistances a Flux turns into the one asked for, which the player never asked for themselves.
  const fluxOf = stage.plans.find((m) => m.flux !== undefined)?.flux;
  const asked = new Set(req.targets.map((t) => t.modId));
  const standIns = new Set((fluxOf?.members ?? []).filter((id) => !asked.has(id)));

  const present: string[] = [];
  /** Which mod fills each position of `present`. */
  const filledBy = new Map<string, string>();
  const byEssence = new Map<string, boolean>();
  const blocked: string[] = [];
  const obstacles: string[] = [];
  const obstacleSides = { prefixes: 0, suffixes: 0 };
  // A low roll beside the mod that fills its slot (an essence's copy) takes a free slot, as `isAccepting` counts it.
  const lowSides = { prefixes: 0, suffixes: 0 };
  const junk: { side: 'prefix' | 'suffix'; ilvl: number | undefined }[] = [];
  const lows = new Map<string, number | undefined>();
  let boneLow: number | undefined;
  let crafted: string | undefined;
  const strays: string[] = [];
  let jp = 0;
  let js = 0;
  let desecratedTarget: string | undefined;
  let desecratedJunk: string | undefined;
  const fracturedTargets: string[] = [];
  let fracturedJunk: string | undefined;
  let mark = false;
  let allowedMod: 'prefix' | 'suffix' | undefined;
  let craftedJunk: 'prefix' | 'suffix' | undefined;

  // The first desecrated mod carries the bone's mark, as the solver reads an item (`classifyStart`): one filed under a
  // wanted position, or blocking it, by that position; any other by its side.
  const markDesecrated = (at: string | undefined, side: 'prefix' | 'suffix'): void => {
    if (desecratedTarget !== undefined || desecratedJunk !== undefined) return;
    if (at !== undefined) desecratedTarget = at; else desecratedJunk = side;
  };

  for (const r of rows) {
    // A line that could be several mods: one of them wanted wins, as the player meant it; else the page's assumption.
    const wantedId = r.modId === undefined ? r.modIds.find((id) => targets.some((t) => t.modId === id)) : undefined;
    const id = r.modId ?? wantedId ?? r.assumed?.modId;
    const side = r.side ?? (id ? data.mods.get(id)?.type : undefined);
    if (!id || !side) { strays.push(r.lines.join(' / ')); continue; }
    const mod = data.mods.get(id);
    const tierShown = r.tierDisplay ?? r.assumed?.tierDisplay;
    const tier = mod && tierShown !== undefined ? mod.tiers[mod.tiers.length - tierShown] : undefined;
    const desecrated = r.desecrated || mod?.source === 'desecrated';
    // Potent Liquid Contempt's mod is drawn apart from the junk, held from the start or not: it moves the jewel's slots.
    if (id === ALLOWED_SUFFIX_MOD || id === ALLOWED_PREFIX_MOD) { allowedMod = side; continue; }
    // A mod that comes fractured (the Essence of the Breach's) is no lock of the plan's, so no card draws it as one.
    const fractured = r.fractured && !lockedAtStart.has(id) && !(mod && comesFractured(mod));
    if (r.fractured && lockedAtStart.has(id) && !targets.some((t) => t.modId === id)) continue;
    if (madeByEssence.has(id)) {
      obstacles.push(as.sided(textOf(id), side));
      if (side === 'prefix') obstacleSides.prefixes++; else obstacleSides.suffixes++;
      if (fractured) fracturedTargets.push(as.sided(textOf(id), side));
      continue;
    }
    // The Mark of the Abyssal Lord sits apart: a card counts a marked item so (markovAbyss.ts).
    if (mod?.family === 'EssenceAbyss' && mod.source === 'perfect_essence') { mark = true; continue; }
    // An okay mod below its okay tier is an unwanted one like any other: nothing it blocks is asked for.
    const under = okayHere.has(id) && tierShown !== undefined && tierShown > okayHere.get(id)!.tierDisplay;
    // A wanted mod no card of the plan names: an essence's copy with its number filled in, which only a finish lands.
    const at = under ? undefined : positionOf(id, side) ?? positionOf(made.get(id) ?? id, side) ?? (targets.some((t) => t.modId === id && (tierShown === undefined || tierShown <= t.tierDisplay)) ? as.sided(textOf(id), side) : undefined);
    // A jewel's mod an emotion made, wanted or in the way: its card names it either way (`craftedTarget`).
    if (at && r.crafted && id.startsWith('Jewels/')) crafted = at;
    if (at && positions.get(at)?.obstacle) {
      obstacles.push(at);
      if (side === 'prefix') obstacleSides.prefixes++; else obstacleSides.suffixes++;
      // Nobody asked for it, so a card says its bone landed an unwanted mod (`flagFieldsOf`), but names it when fractured.
      if (desecrated) markDesecrated(undefined, side);
      if (fractured) fracturedTargets.push(at);
      continue;
    }
    if (at) {
      const want = targets.find((t) => t.modId === id);
      const ok = want === undefined || tierShown === undefined || tierShown <= want.tierDisplay;
      // A second copy of a mod the item already holds, an Essence's beside the rolled one: a card counts the mod once and
      // draws the other as junk (carry.ts `describe`), unless this part asks for both by name (essenceTwins.ts).
      const other = filledBy.get(at);
      if (ok && other !== undefined && !okayHere.has(id) && (other === id || !(want && targets.some((t) => t.modId === other)))) {
        if (side === 'prefix') jp++; else js++;
        if (desecrated) markDesecrated(undefined, side);
        if (fractured) fracturedJunk = side; else if (!desecrated) junk.push({ side, ilvl: tier?.ilvl });
        continue;
      }
      // Both copies in a group that needs several: the plan counts the mod once, and its cards file the other apart from the
      // junk, by name (`RouteTable.copies`).
      if (ok && other !== undefined && targets.some((t) => t.copyOf !== undefined && [t.modId, t.copyOf].includes(id) && [t.modId, t.copyOf].includes(other))) {
        obstacles.push(at);
        if (side === 'prefix') obstacleSides.prefixes++; else obstacleSides.suffixes++;
        if (desecrated) markDesecrated(at, side);
        if (fractured) fracturedTargets.push(at);
        continue;
      }
      // A resistance only the Flux would have made yours, locked: the cards draw it as junk (engineMap.ts `lockedOutAsJunk`).
      if (ok && fractured && standIns.has(id)) {
        if (side === 'prefix') jp++; else js++;
        if (desecrated) markDesecrated(undefined, side);
        fracturedJunk = side;
        continue;
      }
      if (ok) filledBy.set(at, id);
      if (ok && mod && r.modId !== undefined && !okayHere.has(id)) byEssence.set(at, isEssenceMod(mod));
      (ok ? present : blocked).push(at);
      if (!ok) { lowSides[side === 'prefix' ? 'prefixes' : 'suffixes']++; lows.set(at, tier?.ilvl); }
      if (desecrated) markDesecrated(at, side);
      if (fractured) fracturedTargets.push(at);
      continue;
    }
    const sib = under ? undefined : siblingOf(id, side);
    if (sib) {
      blocked.push(sib);
      lows.set(sib, tier?.ilvl);
      lowSides[side === 'prefix' ? 'prefixes' : 'suffixes']++;
      if (desecrated) markDesecrated(sib, side);
      if (fractured) fracturedTargets.push(sib);
      continue;
    }
    if (isOther(id)) { craftedJunk = side; continue; }
    if (side === 'prefix') jp++; else js++;
    if (desecrated && desecratedTarget === undefined && desecratedJunk === undefined) { desecratedJunk = side; boneLow = tier?.ilvl; }
    else if (!fractured) junk.push({ side, ilvl: tier?.ilvl });
    if (fractured) fracturedJunk = side;
    if (!targets.length) strays.push(r.lines.join(' / '));
  }
  // A resistance past the one asked for is a modifier nobody asked for: it takes a free slot (`spareIn`, markovFromItem.ts).
  const resistances = new Set([...standIns, ...(standIns.size && fluxOf ? [fluxOf.wanted] : [])].map((id) => positionOf(id, 'suffix')));
  const past = [...resistances].filter((at) => at !== undefined && present.includes(at)).length - 1;
  const roomForPast = past <= 0 || (js + past <= (req.spare?.suffixes ?? 0) && jp + js + past <= (req.spare?.total ?? Infinity));
  // A Flux finish needs every low roll of these resistances off first (`fluxTurns`, markovFromItem.ts).
  const wantedAt = fluxOf ? positionOf(fluxOf.wanted, 'suffix') : undefined;
  const fluxSure = standIns.size === 0 || (wantedAt !== undefined && present.includes(wantedAt)) || ![...resistances].some((at) => at !== undefined && blocked.includes(at));
  const done = targets.length > 0 && rarity !== 'magic' && fluxSure && roomForPast
    && (['prefix', 'suffix'] as const).every((side) => present.filter((x) => x === OKAY_TEXT[side]).length >= Math.max(0, ...[...okay.values()].map((t) => (data.mods.get(t.modId)?.type === side ? t.need ?? 1 : 0))))
    && holdsAsked(targets.filter((t) => !t.okay), (t) => {
    const side = data.mods.get(t.modId)?.type ?? 'prefix';
    const at = positionOf(t.modId, side) ?? as.sided(textOf(t.modId), side);
    return at !== undefined && present.includes(at) ? at : undefined;
  });
  const fracturedTarget = fracturedTargets.length ? [...fracturedTargets].sort().join('&') : undefined;
  const look: Look = { rarity, present, blocked, obstacles, jp, js, desecratedTarget, desecratedJunk, fracturedTarget, fracturedJunk, mark, allowedMod, craftedJunk };
  const plain = blocked.length > 0 ? lowAsJunk(look, lowSides, (at) => positions.get(at)?.side) : undefined;
  const bare = standIns.size === 0 ? undefined : unasked(plain ?? look, new Set([...standIns].map((id) => positionOf(id, 'suffix') ?? textOf(id))));
  return { look, plain, bare, junk, boneLow, lows, byEssence, crafted, strays, done, rest: { jp: jp + obstacleSides.prefixes + lowSides.prefixes, js: js + obstacleSides.suffixes + lowSides.suffixes }, ends: done && restAllowed(req, look, { prefixes: obstacleSides.prefixes + lowSides.prefixes, suffixes: obstacleSides.suffixes + lowSides.suffixes }) };
}

/**
 * What a stage asks for, as its plan reads it. A plan that may finish a wanted resistance with a Flux (flux.ts)
 * takes any resistance the Flux turns into it, at a tier that turns into the one asked for: a group of one.
 */
export function askedOf(data: PatchData, stage: MatchStage): readonly TargetInput[] {
  const targets: readonly TargetInput[] = stage.req.targets;
  const flux = stage.plans.find((m) => m.flux !== undefined)?.flux;
  const wanted = flux && targets.find((t) => t.modId === flux.wanted);
  if (!flux || !wanted) return targets;
  const slot = Math.max(-1, ...targets.map((t) => t.slot ?? -1)) + 1;
  const siblings = flux.members.map((modId): TargetInput => {
    let tierDisplay = wanted.tierDisplay;
    // A Void Flux makes a worse tier a better one; the other Fluxes keep it.
    if (flux.key === 'flux:chaos') while (tierDisplay < (data.mods.get(modId)?.tiers.length ?? 0) && voidTier(tierDisplay + 1) <= wanted.tierDisplay) tierDisplay++;
    return { modId, tierDisplay, slot };
  });
  // Asked for with its Essence copies beside it ("Fire Resistance, or the essence's"), it shares their slot, and the Flux's
  // plan goes without them (`copies`, flux.ts). Such a slot was passed over, and a finished item read as off the plan.
  // One the held item came with keeps its place (`kept`).
  const kept = targets.filter((t) => flux.kept?.includes(t.modId)).map((t) => ({ ...t, slot }));
  return [...targets.filter((t) => t !== wanted && (wanted.slot === undefined || t.slot !== wanted.slot)), { ...wanted, slot }, ...kept, ...siblings];
}

/**
 * Whether the rest of a finished item is what the stage lets it hold: no more unwanted mods on a side than its free
 * slots, no Mark waiting for its bone, and no desecrated mod where a later stage still needs the bone (`isAccepting`,
 * `boneFreeEnd`). `others`: the unwanted mods tracked by name, obstacles and
 * low rolls. The plan draws one finished card, with one count of junk, for every item that ends this way.
 */
function restAllowed(req: SolveRequest, look: Look, others: { readonly prefixes: number; readonly suffixes: number }): boolean {
  // Contempt's mod and Ferocity's other one were not asked for either: each takes a free slot of its side.
  const apart = (side: 'prefix' | 'suffix'): number => (look.allowedMod === side ? 1 : 0) + (look.craftedJunk === side ? 1 : 0);
  const prefixes = look.jp + others.prefixes + apart('prefix');
  const suffixes = look.js + others.suffixes + apart('suffix');
  return prefixes <= (req.spare?.prefixes ?? 0) && suffixes <= (req.spare?.suffixes ?? 0) && prefixes + suffixes <= (req.spare?.total ?? Infinity)
    && !look.mark && !(req.boneFreeEnd && (look.desecratedTarget !== undefined || look.desecratedJunk !== undefined));
}

/**
 * Whether an item holds every lone wanted mod, and of each group ("any 2 of these 3") as many as it needs: what the
 * solver calls finished (`isAccepting`, markovState.ts). `at`: the position a wanted mod fills on the item, if any;
 * members of one family share a position, so positions are counted, not mods.
 */
function holdsAsked(targets: readonly TargetInput[], at: (t: TargetInput) => string | undefined): boolean {
  const groups = new Map<number, TargetInput[]>();
  for (const t of targets) {
    if (t.slot === undefined) { if (at(t) === undefined) return false; continue; }
    groups.set(t.slot, [...(groups.get(t.slot) ?? []), t]);
  }
  return [...groups.values()].every((g) => {
    const held = new Set(g.map(at).filter((x) => x !== undefined));
    return held.size >= Math.min(g.length, Math.max(1, ...g.map((t) => t.need ?? 1)));
  });
}

/** The junk's place against a plan's Whittling lines, or undefined when a mod's level could not be read. */
function underOf(junk: Reading['junk'], lines: readonly number[]): Under | undefined {
  const out = new Map<number, { prefixes: number; suffixes: number }>();
  for (const j of junk) {
    if (j.ilvl === undefined) return undefined;
    const ilvl = j.ilvl;
    const b = lines.filter((l) => l <= ilvl).length;
    if (b >= lines.length) continue;
    const level = lines[b]!;
    const c = out.get(level) ?? { prefixes: 0, suffixes: 0 };
    if (j.side === 'prefix') c.prefixes++; else c.suffixes++;
    out.set(level, c);
  }
  return out;
}

/**
 * The ways the copy can be read, most likely first. A plain Ctrl+C prints a stat two mods share once, summed
 * ("90% increased Spell Damage" from a Spell Damage prefix, beside "+10 to maximum Mana" from a Mana one, reads
 * the same as one Spell Damage and Mana hybrid), so where the reader grouped lines into a hybrid, each split of
 * those groups is tried too. Ctrl+Alt+C names every mod and needs none of this.
 */
function readingsOf(data: PatchData, text: string, first: PasteReading): PasteReading[] {
  if (ADVANCED.test(englishItemText(text))) return [first];
  // Nor does it name a tier: "Adds 4 to 8 Physical Damage" is a quiver's tier 6 or its tier 7. Read at the worst one alone, a
  // wanted mod was called a low roll in the way, for sure, with an orb to take it off (2026-12-29).
  const asked = [
    ...first.rows.filter((r) => r.canSplit).map((r) => ({ split: r.key })),
    ...first.rows.filter((r) => r.modId !== undefined && r.tierDisplay === undefined && r.tiers.length > 1).map((r) => ({ tier: r.key, best: r.tiers[0]!.display })),
    // Nor a side: "11% increased Rarity of Items found" is a ring's prefix or its suffix, and was always read as the first wanted.
    ...first.rows.filter((r) => r.modId === undefined).flatMap((r) => {
      const ids = (['prefix', 'suffix'] as const).map((side) => r.modIds.find((id) => data.mods.get(id)?.type === side));
      return ids.every((id) => id !== undefined) ? ids.map((id) => ({ mod: r.key, id })) : [];
    }),
  ].slice(0, 4);
  const out = [first];
  for (let mask = 1; mask < 1 << asked.length; mask++) {
    const on = asked.filter((_, i) => mask & (1 << i));
    const r = readPastedItem(data, text, {
      ...NO_CHOICES, split: new Set(on.flatMap((x) => ('split' in x ? [x.split] : []))), tier: new Map(on.flatMap((x) => ('tier' in x ? [[x.tier, x.best] as const] : []))),
      modId: new Map(on.flatMap((x) => ('mod' in x ? [[x.mod, x.id] as const] : []))),
    });
    if (r) out.push(r);
  }
  return out;
}

/**
 * Where an item copied with Ctrl+C (or Ctrl+Alt+C) sits in a plan of one or more stages, from `at`, where the
 * player was. Pure: the overlay page calls it on every copy.
 */
export function matchItem(shipped: PatchData, stages: readonly MatchStage[], text: string, at?: Place): ItemMatch {
  const r = placed(shipped, stages, text, at);
  // The finished item may be corrupted: a Vaal Infuser after the mods can do it (QualityCards.tsx).
  const dead = (r.kind === 'off' || r.kind === 'unsure' || (r.kind === 'match' && !(r.goal && r.stage === stages.length - 1))) && /^(?:Corrupted|Mirrored)\s*$/m.test(englishItemText(text));
  return dead ? { kind: 'dead' } : r;
}

function placed(shipped: PatchData, stages: readonly MatchStage[], text: string, at?: Place): ItemMatch {
  const data = readsRunes(shipped, stages);
  // A copy from a game client in the page's language is read as its English text, as the paste box reads it
  // (readPastedItem does the same): the checks on the copy's own words below read the English too.
  const en = englishItemText(text);
  if (/^\s*Item Class:/m.test(en) === false) return { kind: 'none' };
  const reading = readPastedItem(data, text);
  if (!reading) return { kind: 'none' };
  // A Genesis Tree ring reads as a plain one until a tree mod lands on it: one item to the plan either way.
  const item = reading.baseId && plainRow(reading.baseId);
  if (!reading.baseId || !stages.some((s) => plainRow(baseOf(s.req)) === item)) return { kind: 'other' };
  if (/\bUnrevealed\b/i.test(text)) return { kind: 'unrevealed' };
  // A white item: a plan from a white base starts there (or starts over on one).
  const rarity = reading.rarity ?? (/^Rarity:\s*Normal/m.test(en) ? 'normal' : 'unknown');

  type Candidate = { stage: number; plan: number; node: EnginePolicyNode; exact: boolean; fits: boolean; reading: number; sanctified: number; byEnd: boolean; asLeft: boolean; asBare: boolean; rest: { jp: number; js: number } };
  const readings = readingsOf(data, text, reading);
  const namings = stages.map((st) => namingOf(data, st));
  const twinned = stages.map((st) => twinsIn(data, st));
  const all: Candidate[] = [];
  let strays: readonly string[] = [];
  readings.forEach((read, ri) => {
    const sanctified = read.rows.filter((r) => r.sanctified).length;
    stages.forEach((st, si) => {
      if (plainRow(baseOf(st.req)) !== item) return;
      const as = namings[si]!;
      const r = readFor(data, st, read.rows, rarity, as, madeBefore(data, stages, si), okayBefore(data, stages, si));
      if (ri === 0 && si === (at?.stage ?? 0)) strays = r.strays;
      const twins = twinned[si]!;
      const want = sig(untwinned(r.look, twins));
      const plain = si > 0 && r.plain ? sig(untwinned(r.plain, twins)) : undefined;
      const bare = si > 0 && r.bare ? sig(untwinned(r.bare, twins)) : undefined;
      st.plans.forEach((m, pi) => {
        for (const n of m.nodes) {
          if (n.isRestart) continue;
          // A finished item is the plan's goal card however it got there: the plan draws one goal, while the item
          // can finish with a wanted mod desecrated or fractured, another of a group's mods, or junk in a free slot.
          const drawn = sig(untwinned(nodeLook(n, as), twins));
          const alike = drawn === want || (r.done && r.look.blocked.length === 0 && n.isGoal && n.junkPrefixes === r.look.jp && n.junkSuffixes === r.look.js);
          const byEnd = !alike && r.ends && n.isGoal;
          const asBare = !alike && !byEnd && drawn !== plain && drawn === bare;
          const asLeft = !alike && !byEnd && (asBare || (plain !== undefined && drawn === plain));
          if (!alike && !byEnd && !asLeft) continue;
          // Look-alike states that differ only in how low the junk sits: the item's tiers say which, when it shows them.
          const lj = n.lowJunk;
          let exact = true;
          if (lj) {
            const u = underOf(r.junk, lj.lines);
            if (u) exact = underKey(u) === lj.under.map((x) => `${x.level}:${x.prefixes}:${x.suffixes}`).join(',');
          }
          all.push({ stage: si, plan: pi, node: n, exact, fits: asLeft || detailsFit(n, r, as), reading: ri, sanctified, byEnd, asLeft, asBare, rest: r.rest });
        }
      });
    });
  });
  const curNode = at ? stages[at.stage]?.plans.flatMap((m) => m.nodes).find((n) => n.key === at.key) : undefined;
  // The part the player is in, or goes on to from a finished one.
  const into = at && (curNode?.isGoal ? at.stage + 1 : at.stage);
  const found = all.filter((c) =>
    // A card that names the item's resistance is its card, wherever that part has one.
    (!c.asBare || !all.some((o) => o.stage === c.stage && !o.asBare))
    // So is one that names its low roll, once the player is into the part. The card that calls it junk won where it was the
    // part's first card or the one they were on, and said another orb: Chaos where the plan starts over (2026-12-29). Nor does it
    // win on the way into the part: a Greater Exalted Orb for the Fire Resistance that a low one on the item blocks (2026-12-30).
    && !(c.asLeft && c.stage === into && all.some((o) => o.stage === c.stage && o.plan === c.plan && !o.asLeft))
    // Of two that look the same, the one whose bone mod and low rolls sit as low as the item's, and whose crafted mod is the item's.
    && (c.fits || !all.some((o) => o.fits && !o.asLeft && o.stage === c.stage && o.plan === c.plan && o.reading === c.reading && o.exact === c.exact && o.byEnd === c.byEnd)));
  if (found.length === 0) {
    // A plain copy with a stat two mods print (Item Rarity is a ring's prefix and its suffix) may be read on the wrong
    // side, and then no card looks like it: that is not "not in the plan". Ctrl+Alt+C names every mod and settles it.
    if (!ADVANCED.test(en) && strays.length === 0 && readings.some((r) => sharesAStat(data, reading.baseId!, r.rows))) return { kind: 'unsure' };
    return { kind: 'off', extra: strays, ...(rarity === 'normal' ? { white: true as const } : {}) };
  }

  // From the card the player was on: the states its move leads to, then the next stage when this one is done.
  const cur = at ? stages[at.stage] : undefined;
  const nextStage = at && curNode?.isGoal ? at.stage + 1 : at?.stage ?? 0;
  const leadsTo = new Set<string>();
  if (at && cur) for (const m of cur.plans) for (const e of m.edges) if (e.from === at.key) leadsTo.add(e.to);
  // What says which card it is, strongest first. A reading that needs a roll above every tier (the reader takes it
  // for a Sanctified mod, and a Sanctified item is never crafted on) loses to one that needs none.
  const place = (c: Candidate): number[] => [
    -c.sanctified,
    c.exact ? 1 : 0,
    // A card that names the item's low roll before one that calls it junk, unless its part before is the one just done.
    c.asLeft && !(at && c.stage === nextStage && (curNode?.isGoal || c.stage === at.stage)) ? 0 : 1,
    // Still on the same item: stay on the card.
    at && c.stage === at.stage && (c.plan === (at.plan ?? c.plan)) && c.node.key === at.key && !curNode?.isGoal ? 1 : 0,
    at && c.stage === at.stage && leadsTo.has(c.node.key) ? 1 : 0,
    // Nowhere yet: a card that looks like the item, else the latest part it finishes. A part with free slots is also
    // finished by an item well into the next one, whose mods are junk to it.
    at ? 0 : c.byEnd ? c.stage : stages.length,
    c.stage === nextStage ? 1 : 0,
    // A finished part is read as the next part's start once the player goes on.
    c.stage === nextStage && c.node.isStart ? 1 : 0,
    c.asLeft ? 0 : 1,
  ];
  const score = (c: Candidate): number[] => [...place(c), -c.reading, c.node.visitRate ?? 0];
  const better = (a: number[], b: number[]): boolean => {
    for (let i = 0; i < a.length; i++) if (a[i]! !== b[i]!) return a[i]! > b[i]!;
    return false;
  };
  let best = found[0]!;
  let bestScore = score(best);
  for (const c of found.slice(1)) {
    const sc = score(c);
    if (better(sc, bestScore)) { best = c; bestScore = sc; }
  }
  // Two readings of a plain copy that land on different cards, with nothing to choose between them: say so, and ask
  // for Ctrl+Alt+C, which names every mod. Guessing would move the player to a card their item is not on.
  const tie = place(best).join(',');
  const cardOf = (c: Candidate): string => sig(nodeLook(c.node, namings[c.stage]!));
  const card = cardOf(best);
  if (found.some((c) => c.reading !== best.reading && place(c).join(',') === tie && cardOf(c) !== card)) return { kind: 'unsure' };
  const sure = ADVANCED.test(en) || (!sharesAStat(data, reading.baseId, readings[best.reading]!.rows)
    && !found.some((c) => c.reading !== best.reading && c.sanctified <= best.sanctified && cardOf(c) !== card));
  const flux = best.node.isGoal && best.stage === stages.length - 1 ? fluxLeft(data, stages, readings[best.reading]!.rows) : undefined;
  return { kind: 'match', stage: best.stage, plan: best.plan, key: best.node.key, goal: best.node.isGoal, sure, ...(best.node.isGoal ? { rest: best.rest } : {}), ...(flux ? { flux } : {}) };
}

/**
 * The Flux a finished item still needs: its plan ends on a sibling of the wanted resistance too (`askedOf`), and the Flux comes
 * after. The strip said such an item "has every mod this part wants" (2026-12-30). Read by words: an Essence's copy is the same mod.
 */
function fluxLeft(data: PatchData, stages: readonly MatchStage[], rows: readonly PasteRow[]): FluxLeft | undefined {
  const flux = stages.flatMap((st) => st.plans).find((m) => m.flux !== undefined)?.flux;
  if (!flux) return undefined;
  const has = (id: string): boolean => rows.some((r) => !!r.modId && data.mods.get(r.modId)?.text === data.mods.get(id)?.text);
  const held = has(flux.wanted) ? undefined : flux.members.find(has);
  return held === undefined ? undefined : { name: flux.name, held, wanted: flux.wanted };
}

/** A line with its numbers as `#`, in lower case: a copy read from another language comes back in lower case
 *  (itemTextLang.ts), and the game data's text does not. */
const shapeOf = (line: string): string => line.replace(/[+-]?\d+(?:\.\d+)?/g, '#').replace(/[+-]?#/g, '#').trim().toLowerCase();

const sharedShapes = new WeakMap<PatchData, Map<string, Set<string>>>();

/** Each line shape on a base, with the mods that print it: a shape two mods print can be a sum of both. */
function shapesOf(data: PatchData, baseId: string): Set<string> {
  let byBase = sharedShapes.get(data);
  if (!byBase) { byBase = new Map(); sharedShapes.set(data, byBase); }
  let shared = byBase.get(baseId);
  if (!shared) {
    const base = data.bases.get(baseId);
    const seen = new Map<string, Set<string>>();
    const pools = base ? [base.pools.normal, base.pools.desecrated, base.pools.essence] : [];
    for (const pool of pools) {
      for (const id of [...pool.prefixes, ...pool.suffixes]) {
        const mod = data.mods.get(id);
        if (!mod) continue;
        for (const line of (mod.text ?? '').split('\n')) {
          const k = shapeOf(line);
          const ids = seen.get(k) ?? new Set<string>();
          ids.add(id);
          seen.set(k, ids);
        }
      }
    }
    shared = new Set([...seen].filter(([, ids]) => ids.size > 1).map(([k]) => k));
    byBase.set(baseId, shared);
  }
  return shared;
}

/** Does a plain copy print a stat that two of the base's mods share? Then its lines may group another way. */
function sharesAStat(data: PatchData, baseId: string, rows: readonly PasteRow[]): boolean {
  const shared = shapesOf(data, baseId);
  return rows.some((r) => r.lines.some((l) => shared.has(shapeOf(l))));
}
