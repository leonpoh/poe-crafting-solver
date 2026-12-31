// Plain words for a state of a craft, and for what one move did to it — what a player following the
// plan reads beside the game. Both are read off the plan's own states, so they can only say what the
// plan knows: which wanted mods are on the item, which are stuck below their tier, and how many mods
// nobody asked for sit on each side.

import { inRow, phrase } from './gameText.ts';
import type { EnginePolicyEdge, EnginePolicyNode, PolicyMod } from './engineTypes';
import { changesBetween } from './policyPath';
import { isCarved, isLocked, type RealOf } from './itemMoves';

// A Dusk or Gloam base holds four of a side, and more: "4 suffixes" was left in English in every language (2026-12-31).
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five'];
/** "three"; past five, the number. */
export const numberWord = (n: number): string => WORDS[n] ?? `${n}`;
const count = (n: number, one: string): string => `${numberWord(n)} ${one}${n > 1 ? 'es' : ''}`;

/** The label of the move that bins the item for a fresh base (engineMap's `actionLabel`). */
export const START_OVER = 'Start over with a new base';
/** The move that puts a Mark of the Abyssal Lord on (markovAbyss.ts), as the game names it. */
export const ABYSS_ESSENCE = 'Essence of the Abyss';
/** A Desecration's label part when the bone replaces the Mark: "Desecrate (Omen of the Liege, on the Mark)". */
export const ON_THE_MARK = 'on the Mark';
/**
 * A Desecration's label part when the bone takes a random mod off first to make room: "Desecrate (Dextral, on full
 * suffixes)". With a Necromancy omen the omen's side is full (the other may be too); without one, the whole item is.
 */
export const onFull = (side?: 'prefix' | 'suffix'): string => (side === 'prefix' ? 'on full prefixes' : side === 'suffix' ? 'on full suffixes' : 'on a full item');
/** Whether a label's part (or a whole label) says so. */
export const ON_FULL = /\bon (?:a full item|full (?:prefixes|suffixes))/;
/**
 * Where a Forgemark goes, as the last part of its label: "Sovereign Iron (on a junk suffix)". A mod below its
 * tier is a wanted mod that rolled too low (markovForgemark.ts).
 */
export const forgemarkPlace = (on: 'prefix' | 'suffix' | number): string =>
  on === 'prefix' ? 'on a junk prefix' : on === 'suffix' ? 'on a junk suffix' : 'on a mod below its tier';
/**
 * Where SEVERAL Forgemarks go, reforged together: "on 2 junk suffixes, on a mod below its tier". The label carries
 * how many in its name ("Sovereign Iron ×3", `marksOf`).
 */
export const forgemarkPlaces = (spots: readonly ('prefix' | 'suffix' | number)[]): string => {
  const count = (f: (on: 'prefix' | 'suffix' | number) => boolean): number => spots.filter(f).length;
  const kp = count((on) => on === 'prefix');
  const ks = count((on) => on === 'suffix');
  const low = count((on) => typeof on === 'number');
  return [
    kp === 1 ? 'on a junk prefix' : kp > 1 ? `on ${kp} junk prefixes` : '',
    ks === 1 ? 'on a junk suffix' : ks > 1 ? `on ${ks} junk suffixes` : '',
    low === 1 ? 'on a mod below its tier' : low > 1 ? `on ${low} mods below their tier` : '',
  ].filter(Boolean).join(', ');
};
/** How many Forgemarks a move's label says it puts on at once ("Sovereign Iron ×3 (…)"): 1 where it names none. */
export const marksOf = (label: string): number => Number(/^[^(]*?\s×(\d+)\s*(?:\(|$)/.exec(label)?.[1] ?? 1);
/** `forgemarkPlace`'s and `forgemarkPlaces`' words, to tell them from an omen when a label is read back. */
export const isForgemarkPlace = (part: string): boolean =>
  /^on (a|\d+) (junk prefix(es)?|junk suffix(es)?|mods? below (its|their) tier)$/.test(part.trim());
/**
 * Whether a move's label is a reforge at the Reforging Bench (a Forgemark or a Bloodvial: "Sovereign Iron (on a junk
 * suffix)", "Sovereign Iron ×2 (on 2 junk prefixes)"), which fractures the mod it makes: told by its places.
 */
export const isReforge = (label: string): boolean => {
  const inner = /\(([^)]*)\)\s*$/.exec(label.split(' + ')[0]!.trim())?.[1];
  return inner !== undefined && inner.split(', ').every(isForgemarkPlace);
};
/** What a move behind Hinekora's Lock carries as the last part of its label: "Exalt + Hinekora's Lock". */
export const HINEKORA_LOCK = "Hinekora's Lock";
/** The omen a catalysing Exalt carries in its label: "Exalt + Omen of Catalysing Exaltation + Xoph's Catalyst to 20% (about 24)". */
export const CATALYSING_OMEN_NAME = 'Omen of Catalysing Exaltation';

/** The label part naming the catalysts a catalysing Exalt uses first: what, to how much quality, how many on average. */
export const catalystPart = (name: string, quality: number, uses: number): string =>
  `${name} to ${quality}% (about ${Math.max(1, Math.round(uses))})`;

/** `catalystPart` read back. */
export function readCatalystPart(part: string): { readonly name: string; readonly quality: number; readonly uses: number } | undefined {
  const m = /^(.+ Catalyst) to (\d+)% \(about (\d+)\)$/.exec(part.trim());
  return m ? { name: m[1]!, quality: Number(m[2]), uses: Number(m[3]) } : undefined;
}

/** The side the next part of the craft makes, and that part's number. */
export interface Later { readonly side: 'prefix' | 'suffix'; readonly part: number }
/** How a page names an item's mods; without it, each by the plan's own words. */
export interface ItemWords { readonly name?: (x: PolicyMod) => string; readonly later?: Later | undefined }

/**
 * The item a state stands for: "Rare · Spell Damage + Cast Speed, and one prefix you did not ask for".
 *
 * `plain` names the start when it is a bare base ("A plain tablet"). `blockers` adds what has to come
 * off before the craft can go on — a wanted mod rolled below its tier, a mod of a wanted one's family,
 * a mod a Desecration placed. The Tablets tab leaves them out: its list has always read without them.
 * `how`: the step cards' own names, and the side they leave for the next part (planView.ts `have`).
 */
export function describeItem(n: EnginePolicyNode, plain: string, blockers = true, how: ItemWords = {}): string {
  if (n.isStart && n.rarity === 'normal') return plain;
  const name = how.name ?? ((x: PolicyMod): string => x.text), { later } = how;
  const kind = n.rarity === 'magic' ? 'Magic' : n.rarity === 'rare' ? 'Rare' : 'Normal';
  const junkOn = (side: 'prefix' | 'suffix'): number => (side === 'prefix' ? n.junkPrefixes : n.junkSuffixes);
  const junk = inRow((['prefix', 'suffix'] as const).filter((s) => later?.side !== s && junkOn(s) > 0).map((s) => count(junkOn(s), s)), ' + ');
  // A mod on the side the next part makes may be one you want: "none of them wanted" said it of a suffix the card calls "for part 2" (2026-12-31).
  const forNext = later && junkOn(later.side) > 0 ? { junk: count(junkOn(later.side), later.side), n: `${later.part}` } : undefined;
  // The Mark and a jewel's crafted mod sit outside the junk counts, and the card draws them: unsaid, an item with the Mark read as the one without it.
  const outside = blockers ? [n.abyssMark ? 'Mark of the Abyssal Lord' : undefined, craftedExtra(n)].filter((x) => x !== undefined) : [];
  const held = inRow([...n.present.map(name), ...outside], ' + ');
  const mine = !junk ? held : phrase(held ? '{held}, and {junk} you did not ask for' : forNext ? '{junk} you did not ask for' : '{junk}, none of them wanted', { held, junk });
  const all = !forNext ? mine : phrase(mine ? '{held}, and {junk} for part {n}' : '{junk} for part {n}', { held: mine, ...forNext });
  const item = inRow([kind, all || 'nothing on it'], ' · ');
  if (!blockers) return item;
  const stuck = [
    ...n.blocked.map((m) => phrase('{mod} is below the tier you asked', { mod: name(m) })),
    ...(n.obstacles ?? []).map((m) => phrase(m.essence ? '{mod} is not one you asked for' : '{mod} blocks a mod you want', { mod: name(m) })),
  ];
  const on = [...n.present, ...n.blocked, ...(n.obstacles ?? [])];
  const oneOf = (side: 'prefix' | 'suffix', unwanted: string): string => (later?.side === side ? phrase('{junk} for part {n}', { junk: count(1, side), n: `${later.part}` }) : `${unwanted} ${side}`);
  const bones = on.find((x) => isCarved(n, x)), locks = on.filter((x) => isLocked(n, x)).map(name);
  const carved = n.desecratedTarget ? phrase('{mod} came from a Desecration', { mod: bones ? name(bones) : n.desecratedTarget })
    : n.desecratedJunk ? phrase('{mod} came from a Desecration', { mod: oneOf(n.desecratedJunk, 'the unwanted') }) : '';
  const fractured = locks.length ? locks : [n.fracturedTarget ?? '', ...(n.fracturedAlso ?? [])];
  const locked = n.fracturedTarget ? phrase(fractured.length > 1 ? '{mods} are fractured' : '{mod} is fractured', { mod: fractured[0]!, mods: inRow(fractured, ' and ') })
    : n.fracturedJunk ? phrase('{mod} is fractured', { mod: oneOf(n.fracturedJunk, 'an unwanted') }) : '';
  // A mod in the way is on the item: "nothing on it; Life is below the tier you asked" said both (2026-12-31).
  if (!all && stuck.length) return [inRow([kind, stuck[0]!], ' · '), ...stuck.slice(1), carved, locked, whittleWords(n)].filter(Boolean).join('; ');
  return [item, ...stuck, carved, locked, whittleWords(n)].filter(Boolean).join('; ');
}

/**
 * Where the plan plays the Omen of Whittling, where the unwanted mods sit against the level lines — the
 * levels the wanted mods accept. The plan's move depends on it (a Whittled Chaos is sure to take junk under
 * the lowest wanted mod's level), so the player reads it off the item's mods before picking the orb.
 */
export function whittleWords(n: EnginePolicyNode): string {
  const lo = n.lowJunk;
  const total = n.junkPrefixes + n.junkSuffixes;
  // An item with only a low roll keeps its lines too: there is no unwanted mod to place.
  if (!lo || total === 0) return '';
  const top = lo.lines[lo.lines.length - 1] ?? lo.below;
  const under = lo.prefixes + lo.suffixes;
  const one = total === 1 ? 'the unwanted mod is' : 'every unwanted mod is';
  if (under === 0) return `${one} at modifier level ${top} or above`;
  if (lo.under.length === 1 && under === total) return `${one} under modifier level ${lo.under[0]!.level}`;
  const where = lo.under.map((u) => {
    const which = [u.prefixes ? some(u.prefixes, 'prefix') : '', u.suffixes ? some(u.suffixes, 'suffix') : ''].filter(Boolean).join(' and ');
    return `${which} under modifier level ${u.level}`;
  });
  const rest = total - under;
  return `${where.join(', ')}${rest > 0 ? `, ${rest === 1 ? 'the other' : 'the rest'} at modifier level ${top} or above` : ''}`;
}

/** Junk per level line on `side` (`EnginePolicyNode.lowJunk`), as "level:count" for comparing two items. */
const junkByLine = (n: EnginePolicyNode | undefined, side: 'prefix' | 'suffix'): Map<number, number> =>
  new Map((n?.lowJunk?.under ?? []).map((u) => [u.level, side === 'prefix' ? u.prefixes : u.suffixes]));
/** The line under which `next` holds more of `side`'s junk than `node`, if any. */
const lineGained = (node: EnginePolicyNode, next: EnginePolicyNode, side: 'prefix' | 'suffix'): number | undefined => {
  const a = junkByLine(node, side);
  for (const [level, c] of junkByLine(next, side)) if (c > (a.get(level) ?? 0)) return level;
  return undefined;
};

/** The crafted mod a jewel's emotion left that no target names: Contempt's "+1 allowed", or Ferocity's unwanted one. */
const craftedExtra = (n: EnginePolicyNode): string | undefined =>
  (n.allowedMod ? `“+1 ${n.allowedMod === 'prefix' ? 'Suffix' : 'Prefix'} Modifier allowed”`
    : n.craftedJunk ? `an unwanted “Increased Effect of ${n.craftedJunk === 'prefix' ? 'Suffixes' : 'Prefixes'}”` : undefined);

/** "a prefix", "two suffixes". */
export const some = (n: number, side: 'prefix' | 'suffix'): string => (n === 1 ? `a ${side}` : count(n, side));
const verb = (n: number, one: string, many: string): string => (n === 1 ? one : many);
/** A button reads as a sentence, and "a prefix you did not ask for lands" starts one. */
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * What a Fracturing Orb locked on `n`. The orb picks at random, so it can lock a wanted mod's LOW roll, which
 * keeps that mod from ever landing, or a mod nobody asked for. Named by the mod alone, both read as the lock the plan
 * hopes for (2026-12-29).
 */
function lockOn(n: EnginePolicyNode): Change {
  const at = n.fracturedTarget;
  if (at === undefined) return { on: 'locked', as: 'junk', side: n.fracturedJunk! };
  const is = (m: PolicyMod): boolean => (m.id !== undefined && n.lockedIds ? n.lockedIds.includes(m.id) : m.text === at);
  if (n.present.some(is)) return { on: 'locked', as: 'want', mods: [at] };
  if (n.blocked.some(is)) return { on: 'locked', as: 'low', mods: [at] };
  const inWay = n.obstacles?.find(is);
  return inWay ? { on: 'locked', as: 'inWay', side: inWay.type, mods: [at] } : { on: 'locked', as: 'want', mods: [at] };
}

/** One thing a move did to the item. `outcomeWords` says these; the step cards read them (simple/cardFacts.ts). */
export interface Change {
  readonly on: 'lands' | 'removed' | 'swapped' | 'locked';
  /**
   * What it was: a wanted mod, a low roll of one, an unwanted mod the plan only counts, an unwanted mod it knows by name, or
   * a crafted one nobody asked for.
   */
  readonly as: 'want' | 'low' | 'junk' | 'inWay' | 'crafted';
  /** The mods, by their own text, where the plan names them. */
  readonly mods?: readonly string[];
  /** One of `mods`, whichever lands. */
  readonly either?: true;
  /** Left out of a swap that may have been on either side. */
  readonly side?: 'prefix' | 'suffix';
  /** How many unwanted mods, where it is a count. */
  readonly n?: number;
  /** The unwanted mod is the one a bone placed. */
  readonly bone?: true;
  /** On a plan with the Omen of Whittling: how low what landed sits. */
  readonly level?: { readonly under: boolean; readonly at: number };
  /** Every tier of the mod would do: what counts as a low roll of it is another mod of its family (cardFacts.ts `withOthers`). */
  readonly other?: true;
  /** Ready-made words, naming no mod of the plan's: a crafted mod, and a reforge's lock. */
  readonly said?: string;
}

/** What one outcome of a move did to the item, change by change, in the order they are said. Empty: nothing the plan counts. */
export function outcomeChanges(node: EnginePolicyNode, next: EnginePolicyNode | undefined, edge: EnginePolicyEdge, realOf?: RealOf): Change[] {
  if (!next || next.key === node.key) return [];
  // An Orb of Alchemy keeps none of the item's mods: every one after it landed, whatever the item held. Counted against the old item,
  // three suffixes on one that had a suffix read as "two suffixes land" (2026-12-31). Of what came off only a wanted mod is worth a word.
  const anew = /^Alch/i.test(edge.action) && !next.isGoal;
  const { lowJunk: _low, ...held } = node;
  const was: EnginePolicyNode = anew ? { ...held, present: [], blocked: [], obstacles: [], junkPrefixes: 0, junkSuffixes: 0 } : node;
  const c = changesBetween(was, next, edge, realOf), { gained } = c;
  const lost = anew ? node.present.map((x) => x.text).filter((t) => !gained.includes(t)) : c.lost;
  const all: Change[] = [];
  // A Fracturing Orb changes no mod: it locks one. Without this its results read as "nothing that helps" (the
  // lock on a wanted mod) and "an unwanted suffix is swapped" (the lock on junk), neither of which happened.
  const locks = !node.fracturedTarget && !node.fracturedJunk && (next.fracturedTarget !== undefined || next.fracturedJunk !== undefined);
  // A Forgemark or a Bloodvial locks too: the mod its reforge makes comes out fractured, with no Fracturing Orb.
  if (locks) {
    const reforged = next.fracturedAlso?.length ? 'every mod the reforge makes is fractured' : isReforge(edge.action) ? 'the mod the reforge makes is fractured' : undefined;
    all.push(reforged ? { on: 'locked', as: next.fracturedJunk ? 'junk' : 'want', said: reforged } : lockOn(next));
  }
  if (gained.length > 0) all.push({ on: 'lands', as: 'want', mods: gained, ...(c.either ? { either: true } : {}) });
  if (c.blocked.length > 0) all.push({ on: 'lands', as: 'low', mods: c.blocked });
  if (lost.length > 0) all.push({ on: 'removed', as: 'want', mods: lost });
  // Taking off what was in the way is why the plan played the move: unnamed, it read "Nothing that helps", and two
  // results that took different mods off shared one line, one item and one summed chance (2026-12-27).
  for (const m of c.unblocked) all.push({ on: 'removed', as: 'low', mods: [m] });
  for (const m of c.inWay.landed) all.push({ on: 'lands', as: 'inWay', side: m.type, mods: [m.text] });
  for (const m of c.inWay.removed) all.push({ on: 'removed', as: 'inWay', side: m.type, mods: [m.text] });
  // A jewel's crafted mod nobody asked for sits outside the junk counts: unnamed, Potent Liquid Contempt's two mods read
  // alike, so a third of the rolls that go on were added to the ones that start over (2026-12-29).
  const made = craftedExtra(next);
  const had = craftedExtra(node);
  if (made && made !== had) all.push({ on: 'lands', as: 'crafted', said: made });
  if (had && had !== made && !next.isGoal) all.push({ on: 'removed', as: 'crafted', said: had });
  // Into the goal the junk counts say nothing (the goal is drawn clean), and a finished item is finished
  // whatever else sits on it, so only the way there is worth a word.
  if (!next.isGoal) {
    for (const side of ['prefix', 'suffix'] as const) {
      const d = side === 'prefix' ? c.junk.prefixes : c.junk.suffixes;
      // On a plan with Whittling the level lines split what lands: under which line, two different items.
      const lines = next.lowJunk?.lines ?? node.lowJunk?.lines;
      const top = lines?.[lines.length - 1];
      const under = lineGained(was, next, side);
      const level = top === undefined ? {} : { level: under !== undefined ? { under: true, at: under } : { under: false, at: top } };
      if (d > 0) all.push({ on: 'lands', as: 'junk', side, n: d, ...level });
      if (d < 0) all.push({ on: 'removed', as: 'junk', side, n: -d });
      const shifted = [...junkByLine(next, side)].some(([l, c]) => c !== (junkByLine(was, side).get(l) ?? 0))
        || [...junkByLine(was, side)].some(([l, c]) => c !== (junkByLine(next, side).get(l) ?? 0));
      if (d === 0 && top !== undefined && shifted && !locks) all.push({ on: 'swapped', as: 'junk', side, n: 1, ...level });
    }
  }
  return all;
}

/** One change in words: "Spell Damage lands", "a prefix you did not want is removed". `level`: what a mod's level is called there. */
export function changeWords(c: Change, level: 'item level' | 'modifier level' = 'item level', later?: Later): string {
  const mods = c.mods ?? [], one = Math.max(1, mods.length);
  const at = (what: string, key = '{junk}'): string => (!c.level ? what : phrase(`${key} ${c.level.under ? `under ${level} {n}` : `at ${level} {n} or above`}`, { junk: what, n: `${c.level.at}` }));
  const side = c.side ?? 'prefix', n = c.n ?? 1;
  if (c.other) return phrase(c.on === 'lands' ? 'a different mod that blocks {mod} lands' : c.on === 'locked' ? 'the Fracturing Orb locks a different mod that blocks {mod}' : 'a different mod that blocks {mod} is removed', { mod: mods[0]! });
  // The next part may want it: neither landed nor taken off is it one "you did not ask for".
  const forNext = later?.side === side && c.as === 'junk' && !c.bone ? phrase('{junk} for part {n}', { junk: some(n, side), n: `${later.part}` }) : undefined;
  if (forNext && c.on === 'lands') return at(phrase(n === 1 ? '{mod} lands' : '{mods} land', { mod: forNext, mods: forNext }));
  if (forNext && c.on === 'removed') return phrase(n === 1 ? '{mod} is removed' : '{mods} are removed', { mod: forNext, mods: forNext });
  if (c.on === 'locked') return c.said ?? phrase(`the Fracturing Orb locks ${c.as === 'low' ? 'the low roll of {mod}' : c.as === 'want' ? '{mod}' : `an unwanted ${side}${mods.length ? ' ({mod})' : ''}`}`, { mod: inRow(mods, ' and ') });
  if (c.as === 'crafted') return phrase(c.on === 'lands' ? '{mod} lands' : '{mod} is removed', { mod: c.said! });
  if (c.on === 'swapped') {
    if (!c.side) return 'an unwanted modifier is swapped for another unwanted one';
    const was = `${c.bone ? 'the desecrated' : 'an unwanted'} ${side} is swapped for`;
    return c.level ? at('', `${was} one`) : `${was} another unwanted ${side}`;
  }
  if (c.on === 'lands') {
    if (c.as === 'want') return phrase(c.either || one === 1 ? '{mod} lands' : '{mods} land', { mod: inRow(mods, c.either ? ' or ' : ' and '), mods: inRow(mods, ' and ') });
    if (c.as === 'low') return phrase(one === 1 ? '{mod} lands below the tier you asked' : '{mods} land below the tier you asked', { mod: inRow(mods, ' and '), mods: inRow(mods, ' and ') });
    if (c.as === 'inWay') return phrase('{junk} you did not ask for lands ({mod})', { junk: some(1, side), mod: inRow(mods, ' and ') });
    return at(phrase(`{junk} you did not ask for ${verb(n, 'lands', 'land')}`, { junk: some(n, side) }));
  }
  if (c.as === 'want') return phrase(one === 1 ? '{mod} is removed' : '{mods} are removed', { mod: inRow(mods, ' and '), mods: inRow(mods, ' and ') });
  if (c.as === 'low') return phrase('the low roll of {mod} is removed', { mod: inRow(mods, ' and ') });
  if (c.bone) return c.as === 'inWay' ? phrase(`the desecrated ${side} is removed ({mod})`, { mod: inRow(mods, ' and ') }) : `the desecrated ${side} is removed`;
  if (c.as === 'inWay') return phrase('{junk} you did not want is removed ({mod})', { junk: some(1, side), mod: inRow(mods, ' and ') });
  return phrase(`{junk} you did not want ${verb(n, 'is', 'are')} removed`, { junk: some(n, side) });
}

/** Changes as one sentence. With none to name, an essence that only turns the item Rare, its mod already counted, says what a finish
 * means: a bare "Finished" read as the whole craft being done in the middle of a plan (2026-12-05 walkthrough). */
export const changesWords = (all: readonly Change[], done: boolean, level?: 'item level' | 'modifier level', later?: Later): string => (all.length > 0
  ? cap(`${inRow(all.map((c) => changeWords(c, level, later)), ' · ')}${done ? ' — finished' : ''}`)
  : done ? 'This part’s goal is reached' : 'Nothing that helps — the item counts the same as before');

/**
 * What one outcome of a move DID to the item, as the player sees it: "Spell Damage lands", "a prefix you
 * did not ask for lands", "Cast Speed is removed". `next` undefined, or the state itself, is an outcome
 * that leaves the item where it was as far as the plan is concerned — a Chaos swapping one unwanted
 * mod for another on the same side.
 */
export const outcomeWords = (node: EnginePolicyNode, next: EnginePolicyNode | undefined, edge: EnginePolicyEdge): string =>
  changesWords(outcomeChanges(node, next, edge), !!next && next.key !== node.key && next.isGoal);
