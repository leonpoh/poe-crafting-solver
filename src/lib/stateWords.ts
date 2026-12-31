// Plain words for a state of a craft, and for what one move did to it — what a player following the
// plan reads beside the game. Both are read off the plan's own states, so they can only say what the
// plan knows: which wanted mods are on the item, which are stuck below their tier, and how many mods
// nobody asked for sit on each side.

import type { EnginePolicyEdge, EnginePolicyNode, PolicyMod } from './engineTypes';
import { changesBetween } from './policyPath';

const WORDS = ['no', 'one', 'two', 'three'];
const count = (n: number, one: string): string => `${WORDS[n] ?? n} ${one}${n > 1 ? 'es' : ''}`;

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

/**
 * The item a state stands for: "Rare · Spell Damage + Cast Speed, and one prefix you did not ask for".
 *
 * `plain` names the start when it is a bare base ("A plain tablet"). `blockers` adds what has to come
 * off before the craft can go on — a wanted mod rolled below its tier, a mod of a wanted one's family,
 * a mod a Desecration placed. The Tablets tab leaves them out: its list has always read without them.
 */
export function describeItem(n: EnginePolicyNode, plain: string, blockers = true): string {
  if (n.isStart && n.rarity === 'normal') return plain;
  const kind = n.rarity === 'magic' ? 'Magic' : n.rarity === 'rare' ? 'Rare' : 'Normal';
  const junk = n.junkPrefixes + n.junkSuffixes === 0 ? ''
    : [n.junkPrefixes ? count(n.junkPrefixes, 'prefix') : '', n.junkSuffixes ? count(n.junkSuffixes, 'suffix') : ''].filter(Boolean).join(' + ');
  const held = n.present.map((m) => m.text).join(' + ');
  const parts = [held, junk && (held ? `${junk} you did not ask for` : `${junk}, none of them wanted`)].filter(Boolean);
  const item = `${kind} · ${parts.join(', and ') || 'nothing on it'}`;
  if (!blockers) return item;
  const stuck = [
    ...n.blocked.map((m) => `${m.text} is below the tier you asked`),
    ...(n.obstacles ?? []).map((m) => `${m.text} ${m.essence ? 'is not one you asked for' : 'blocks a mod you want'}`),
  ];
  const carved = n.desecratedTarget ? `${n.desecratedTarget} came from a Desecration`
    : n.desecratedJunk ? `the unwanted ${n.desecratedJunk} came from a Desecration` : '';
  const locked = n.fracturedTarget ? `${[n.fracturedTarget, ...(n.fracturedAlso ?? [])].join(' and ')} ${n.fracturedAlso?.length ? 'are' : 'is'} fractured`
    : n.fracturedJunk ? `an unwanted ${n.fracturedJunk} is fractured` : '';
  // A mod in the way is on the item: "nothing on it; Life is below the tier you asked" said both (2026-12-31).
  if (!parts.length && stuck.length) return [`${kind} · ${stuck.join('; ')}`, carved, locked, whittleWords(n)].filter(Boolean).join('; ');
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
const some = (n: number, side: 'prefix' | 'suffix'): string => (n === 1 ? `a ${side}` : count(n, side));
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
  if (n.present.some((m) => m.text === at)) return { on: 'locked', as: 'want', mods: [at] };
  if (n.blocked.some((m) => m.text === at)) return { on: 'locked', as: 'low', mods: [at] };
  const inWay = n.obstacles?.find((m) => m.text === at);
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
  readonly side?: 'prefix' | 'suffix';
  /** How many unwanted mods, where it is a count. */
  readonly n?: number;
  /** The unwanted mod is the one a bone placed. */
  readonly bone?: true;
  /** On a plan with the Omen of Whittling: how low what landed sits. */
  readonly level?: { readonly under: boolean; readonly at: number };
  /** Ready-made words, naming no mod of the plan's: a crafted mod, and a reforge's lock. */
  readonly said?: string;
}

/** How many mods a move lands at most; undefined where it remakes the item, or may be one of two moves. */
const landsAtMost = (action: string): number | undefined =>
  (/^Alchemy|Hinekora/.test(action) ? undefined : /Greater Exaltation/.test(action) ? 2 : Number(/ ×(\d+) \(/.exec(action)?.[1] ?? 1));

/**
 * The wanted mods a finish landed and took off. The goal is drawn as one item: where one of several mods will do, an item finished with
 * another of them "lost" its own mod and gained the drawn one, by a Regal Orb that lands one mod and takes nothing off: "Attribute
 * Requirements and Spirit land" (2026-12-30). A mod that only stands in is left out, and where nothing tells which one does, no mod is named.
 */
function landedAtGoal(node: EnginePolicyNode, next: EnginePolicyNode, action: string, c: { readonly gained: readonly string[]; readonly lost: readonly string[] }): { gained: readonly string[]; lost: readonly string[] } {
  const { gained, lost } = c, most = landsAtMost(action), adds = /^(Transmute|Augment|Regal|Exalt)\b/.test(action);
  if (most === undefined || lost.length === 0) return { gained, lost };
  const standIns = adds ? lost.length : gained.length - most;
  // An item with two of the group "lost" both to a Chaos Orb that takes one mod off (2026-12-31): which one it took, if either, isn't known.
  if (standIns <= 0) return { gained, lost: lost.length > most ? [] : lost };
  const sideIn = (on: readonly PolicyMod[], t: string) => on.find((x) => x.text === t)?.type;
  const from = new Set(lost.map((t) => sideIn(node.present, t))), like = gained.filter((t) => from.has(sideIn(next.present, t)));
  return { gained: like.length === standIns ? gained.filter((t) => !like.includes(t)) : [], lost: [] };
}

/** What one outcome of a move did to the item, change by change, in the order they are said. Empty: nothing the plan counts. */
export function outcomeChanges(node: EnginePolicyNode, next: EnginePolicyNode | undefined, edge: EnginePolicyEdge): Change[] {
  if (!next || next.key === node.key) return [];
  const b = changesBetween(node, next, edge), same = (m: PolicyMod, from: EnginePolicyNode): boolean => from.present.some((x) => x.text === m.text && x.type === m.type);
  // A mod the plan counts as wanted here and as in the way there never moved: an Essence's Lightning Damage is the second copy once the
  // rolled one lands ("any 2 of"), and an Exalted Orb read "Lightning Damage lands, Lightning Damage removed" (2026-12-31).
  const kept = next.isGoal ? [] : [...b.inWay.landed.filter((m) => b.lost.includes(m.text) && same(m, node)), ...b.inWay.removed.filter((m) => b.gained.includes(m.text) && same(m, next))];
  const moved = (t: string): boolean => !kept.some((m) => m.text === t);
  const c = { ...b, gained: b.gained.filter(moved), lost: b.lost.filter(moved), inWay: { landed: b.inWay.landed.filter((m) => !kept.includes(m)), removed: b.inWay.removed.filter((m) => !kept.includes(m)) } };
  const { gained, lost } = next.isGoal ? landedAtGoal(node, next, edge.action, c) : c;
  const all: Change[] = [];
  // A Fracturing Orb changes no mod: it locks one. Without this its results read as "nothing that helps" (the
  // lock on a wanted mod) and "an unwanted suffix is swapped" (the lock on junk), neither of which happened.
  const locks = !node.fracturedTarget && !node.fracturedJunk && (next.fracturedTarget !== undefined || next.fracturedJunk !== undefined);
  // A Forgemark or a Bloodvial locks too: the mod its reforge makes comes out fractured, with no Fracturing Orb.
  if (locks) {
    const reforged = next.fracturedAlso?.length ? 'every mod the reforge makes is fractured' : isReforge(edge.action) ? 'the mod the reforge makes is fractured' : undefined;
    all.push(reforged ? { on: 'locked', as: next.fracturedJunk ? 'junk' : 'want', said: reforged } : lockOn(next));
  }
  if (gained.length > 0) all.push({ on: 'lands', as: 'want', mods: gained });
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
      const under = lineGained(node, next, side);
      const level = top === undefined ? {} : { level: under !== undefined ? { under: true, at: under } : { under: false, at: top } };
      if (d > 0) all.push({ on: 'lands', as: 'junk', side, n: d, ...level });
      if (d < 0) all.push({ on: 'removed', as: 'junk', side, n: -d });
      const shifted = [...junkByLine(next, side)].some(([l, c]) => c !== (junkByLine(node, side).get(l) ?? 0))
        || [...junkByLine(node, side)].some(([l, c]) => c !== (junkByLine(next, side).get(l) ?? 0));
      if (d === 0 && top !== undefined && shifted && !locks) all.push({ on: 'swapped', as: 'junk', side, n: 1, ...level });
    }
  }
  return all;
}

/** One change in words: "Spell Damage lands", "a prefix you did not want is removed". */
export function changeWords(c: Change): string {
  const mods = c.mods ?? [], one = Math.max(1, mods.length);
  const where = c.level ? (c.level.under ? ` under item level ${c.level.at}` : ` at item level ${c.level.at} or above`) : '';
  const side = c.side ?? 'prefix', n = c.n ?? 1;
  if (c.on === 'locked') return c.said ?? `the Fracturing Orb locks ${c.as === 'low' ? `the low roll of ${mods.join(' and ')}`
    : c.as === 'want' ? mods.join(' and ') : `an unwanted ${side}${mods.length ? ` (${mods.join(' and ')})` : ''}`}`;
  if (c.as === 'crafted') return `${c.said} ${c.on === 'lands' ? 'lands' : 'is removed'}`;
  if (c.on === 'swapped') return `${c.bone ? 'the desecrated' : 'an unwanted'} ${side} is swapped for ${c.level ? `one${where}` : `another unwanted ${side}`}`;
  if (c.on === 'lands') {
    if (c.as === 'want') return `${mods.join(' and ')} ${verb(one, 'lands', 'land')}`;
    if (c.as === 'low') return `${mods.join(' and ')} ${verb(one, 'lands', 'land')} below the tier you asked`;
    if (c.as === 'inWay') return `a ${side} you did not ask for lands (${mods.join(' and ')})`;
    return `${some(n, side)} you did not ask for ${verb(n, 'lands', 'land')}${where}`;
  }
  if (c.as === 'want') return `${mods.join(' and ')} ${verb(one, 'is', 'are')} removed`;
  if (c.as === 'low') return `the low roll of ${mods.join(' and ')} is removed`;
  if (c.bone) return `the desecrated ${side} is removed${c.as === 'inWay' ? ` (${mods.join(' and ')})` : ''}`;
  if (c.as === 'inWay') return `a ${side} you did not want is removed (${mods.join(' and ')})`;
  return `${some(n, side)} you did not want ${verb(n, 'is', 'are')} removed`;
}

/** Changes as one sentence. With none to name, an essence that only turns the item Rare, its mod already counted, says what a finish
 * means: a bare "Finished" read as the whole craft being done in the middle of a plan (2026-12-05 walkthrough). */
export const changesWords = (all: readonly Change[], done: boolean): string => (all.length > 0
  ? cap(`${all.map(changeWords).join(' · ')}${done ? ' — finished' : ''}`)
  : done ? 'This part’s goal is reached' : 'Nothing that helps — the item counts the same as before');

/**
 * What one outcome of a move DID to the item, as the player sees it: "Spell Damage lands", "a prefix you
 * did not ask for lands", "Cast Speed is removed". `next` undefined, or the state itself, is an outcome
 * that leaves the item where it was as far as the plan is concerned — a Chaos swapping one unwanted
 * mod for another on the same side.
 */
export const outcomeWords = (node: EnginePolicyNode, next: EnginePolicyNode | undefined, edge: EnginePolicyEdge): string =>
  changesWords(outcomeChanges(node, next, edge), !!next && next.key !== node.key && next.isGoal);
