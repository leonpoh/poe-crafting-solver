// Plain words for the simple view, and the "repeat this until…" reading of a solved plan.
// Pure: no React, so it can be tested without a DOM.

import { withGraph } from '../lib/leanPlan.ts';
import type {
  EngineMarkovResult, EnginePlan, EnginePolicyEdge, EnginePolicyNode, PolicyMod, EngineStep,
} from '../lib/engineTypes.ts';
import { namedTemplate, unwrapped } from '../lib/modTemplate.ts';
import { finishMoves, isCopy, movedMods } from '../lib/itemMoves.ts';
import { OKAY_TEXT } from '../lib/okayMods.ts';
import { mainLine } from '../lib/policyPath.ts';
import { afterWords, type After, type Did, type End } from './cardFacts.ts';
import { junkLevelsOf } from './keyLevels.ts';
import { ABYSS_ESSENCE, CATALYSING_OMEN_NAME, HINEKORA_LOCK, ON_FULL, ON_THE_MARK, isForgemarkPlace, marksOf, changesWords, outcomeChanges, outcomeWords, readCatalystPart, START_OVER } from '../lib/stateWords.ts';
import { BLOODMARKS, FORGEMARKS } from '../../packages/engine/src/forgemarks.ts';
import { CATALYSTS, omenMultiplier } from '../../packages/engine/src/quality.ts';
import { ABYSS_MARK_PERCENT } from '../../packages/engine/src/probability.ts';

/** "#% increased Movement Speed" → "X% increased Movement Speed"; hybrids joined with " and ". */
export function modWords(text: string): string {
  return text.split('\n').map((l) => l.replace(/#/g, 'X').trim()).filter(Boolean).join(' and ');
}

/**
 * A mod's lines from its words, which join them with "and": one line with an "and" of its own ("+X to Strength and Intelligence") is not
 * two. It read "+X to Strength, Intelligence" (2026-12-31). `mods`: those the base can hold; words of none of them stay whole.
 */
export function wordLines(text: string, mods: Iterable<{ readonly text?: string | null | undefined }>): string[] {
  for (const m of mods) if (m.text?.includes('\n') && modWords(m.text) === text) return m.text.split('\n').map(modWords).filter(Boolean);
  return [text];
}

/**
 * A mod's words as the page names it, a letter for every number it rolls: "Adds X to Y Fire damage to Attacks", whose
 * text keeps its lowest tier's second number ("Adds # to 3 …"). To be read only: `modWords(mod.text)` stays the key the
 * plan's own texts are matched by.
 */
export function modName(mod: { readonly text?: string | null | undefined; readonly tiers: readonly { readonly values?: readonly string[]; readonly ranges?: readonly unknown[] }[] }): string {
  const count = Math.max(0, ...mod.tiers.map((t) => (t.values ?? t.ranges ?? []).length));
  return modWords(unwrapped(namedTemplate(mod.text ?? '', count))).replace(/\bX to X\b/g, 'X to Y');
}

/** The same inside a sentence the walk built ("Adds X to 3 Fire damage to Attacks lands"), for a page that prints it as it is. */
export const namesIn = (sentence: string): string => sentence
  .replace(/\b(Adds|deal) (?:X to \d+(?:\.\d+)?|\d+(?:\.\d+)? to X) /g, '$1 X to Y ').replace(/\bX to X\b/g, 'X to Y')
  .replace(/\b\d+% (?=increased Light Radius and )/g, 'X% ')
  // One sentence over two lines (`unwrapped`), which `modWords` joined with "and".
  .replace(/\b(Corrupted Blood on|to gain an|Reductions to|Ground Surfaces can) and /g, '$1 ');

/** A result as "If" goes on with it. A mod's own words keep their capital ("The final bolt of …"), so only the sentence's own first words are named. */
export const lowerFirst = (t: string): string => (/^(?:An?|Nothing|One|Two|Three|This|Every mod|The (?:Fracturing Orb|mod the reforge|low roll of|desecrated)) /.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t);

/** A step of the walk with its sentences said that way. */
export const namedStep = (s: WalkStep): WalkStep => ({
  ...s, have: namesIn(s.have), hope: namesIn(s.hope), next: namesIn(s.next),
  otherwise: s.otherwise.map((o) => ({ ...o, what: namesIn(o.what), then: namesIn(o.then) })),
});

/**
 * Does a mod's text answer what the player typed in the mod search?
 *
 * Every word must appear, in any order, so "phys damage" finds "X% increased Physical Damage"; and a
 * number in the query stands for the mod's X, so a line copied off an item ("+5% to Critical Hit
 * Chance") finds its mod. Plain substring search found neither (2026-11-18).
 */
export function matchesSearch(text: string, query: string): boolean {
  // A word joiner or non-breaking hyphen (a translated line keeps its values whole with them) reads as nothing / a hyphen.
  const hay = modWords(text.replace(/\u2060/g, '').replace(/\u2011/g, '-')).toLowerCase();
  const words = query.toLowerCase().replace(/[+-]?\d+(?:[.,]\d+)?/g, 'x').split(/\s+/).filter(Boolean);
  return words.length > 0 && words.every((w) => hay.includes(w));
}

/** How an item card reads a Mark of the Abyssal Lord. */
export const MARK_LINE = 'Mark of the Abyssal Lord (crafted; the next Desecration replaces it)';

const ORBS: readonly [RegExp, string][] = [
  [/^Transmut\w*/i, 'Orb of Transmutation'],
  [/^Augment\w*/i, 'Orb of Augmentation'],
  [/^Regal\w*/i, 'Regal Orb'],
  [/^Exalt\w*/i, 'Exalted Orb'],
  [/^Annul\w*/i, 'Orb of Annulment'],
  [/^Chaos\w*/i, 'Chaos Orb'],
  [/^Alchemy\w*/i, 'Orb of Alchemy'],
  [/^Desecrat\w*/i, 'Desecrate with a bone'],
  [/^Essence of the Abyss$/i, ABYSS_ESSENCE],
  // Only the bare word: "Essence of Insulation" is the name to buy it by, and stays whole.
  [/^Essence$/i, 'Essence'],
];

const OMEN_WORDS: Record<string, string> = {
  'Omen of Light': 'Omen of Light (removes the desecrated mod)',
  'Omen of Abyssal Echoes': 'Omen of Abyssal Echoes (reroll the offer once)',
  'Omen of Greater Exaltation': 'Omen of Greater Exaltation (adds two mods)',
  // The quality the omen spends is put back before every use: the catalysts are part of the move.
  [CATALYSING_OMEN_NAME]: `${CATALYSING_OMEN_NAME} (uses up the item's catalyst quality to make mods of that type likelier)`,
  'Omen of Whittling': 'Omen of Whittling (removes the lowest-level mod)',
  // poe2db: "Allows an item to foresee the result of the next Currency item used on it" (docs/copy-audit.md).
  "Hinekora's Lock": "Hinekora's Lock first (it shows what the orb would do before you use it)",
};

/** The bone this gear takes — a Rib on armour, a Jawbone on weapons, a Collarbone on jewellery. */
let boneKind = 'bone';
export function setBoneKind(kind: string | undefined): void {
  boneKind = kind ? kind.charAt(0).toUpperCase() + kind.slice(1) : 'bone';
}

/**
 * "Exalted (Perfect) + Sinistral" or "Exalt (Sinistral, Greater)" → "Perfect Exalted Orb, with
 * Omen of Sinistral Exaltation (prefixes only)". Anything it does not recognise is kept as written, so it never hides
 * what the solver said.
 */
export function actionWords(label: string): string {
  if (label === START_OVER) return 'Start over with a new base';
  const [head, ...plus] = label.split(' + ');
  const m = /^([^(]+?)\s*(?:\(([^)]*)\))?$/.exec(head!.trim());
  if (!m) return label;
  const name = m[1]!.trim();
  const inner = (m[2] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const strengths = inner.filter((s) => /^(Greater|Perfect|Lesser|Ancient|Preserved|Gnawed|Altered)$/.test(s));
  const onMark = inner.includes(ON_THE_MARK);
  // Where a Forgemark or a Bloodvial goes: part of the move, not something used with it.
  const places = inner.filter(isForgemarkPlace);
  const omens = [...inner.filter((s) => !strengths.includes(s) && s !== ON_THE_MARK && !ON_FULL.test(s) && !places.includes(s)), ...plus.map((s) => s.trim())];
  const orb = ORBS.find(([re]) => re.test(name))?.[1] ?? name;
  const strength = strengths.filter((s) => !/Ancient|Preserved|Gnawed|Altered/.test(s));
  const bone = strengths.find((s) => /Ancient|Preserved|Gnawed|Altered/.test(s));
  // The engine names only the Ancient grade; an unnamed bone is a Preserved one.
  const core = orb.startsWith('Desecrate')
    ? `Desecrate with ${boneName(bone)}${onMark ? ' on the Mark of the Abyssal Lord' : ''}`
    : [...strength, orb, ...(places.length ? [places.join(', ')] : [])].join(' ');
  const withs = omens.map((o) => {
    const c = readCatalystPart(o);
    return c ? `${c.name}s first, to raise the quality to ${c.quality}% (about ${c.uses})` : sidedOmen(o, name) ?? OMEN_WORDS[o] ?? o;
  });
  return withs.length ? `${core}, with ${withs.join(' and ')}` : core;
}

/** A one-sided omen by its own name, as it is bought: five different omens all read "Sinistral omen" (2026-12-29). */
function sidedOmen(o: string, orb: string): string | undefined {
  if (o !== 'Sinistral' && o !== 'Dextral') return undefined;
  const only = o === 'Sinistral' ? 'prefixes only' : 'suffixes only';
  const family = OMEN_FAMILY.find(([re]) => re.test(orb))?.[1];
  return family ? `Omen of ${o} ${family} (${only})` : `${o} omen (${only})`;
}

function boneName(grade: string | undefined): string {
  const g = grade ?? 'Preserved';
  return `${/^[AEIOU]/.test(g) ? 'an' : 'a'} ${g} ${boneKind}`;
}

/** One line of a fixed recipe: what to use, what it aims for, and the chance. */
export interface RecipeLine { readonly use: string; readonly aims: string; readonly chance: number }

/** `named`: a wanted mod by its tier's own numbers, as the step cards name it ("+(200–224) to maximum Life", not "+X"). */
export function recipeLines(plan: EnginePlan, named: (words: string) => string): RecipeLine[] {
  // engineMap.ts names a mod rolled only to be taken off "the throwaway", and an Annulment's own target "removes X": the lines read
  // "Aims for any modifier — a throwaway, annulled off below" and "Aims for removes the throwaway" (2026-12-31).
  const off = (t: string): string => `removing ${/^the throwaway\b/.test(t) ? t.replace(/^the throwaway( prefix| suffix)?/, 'that mod') : modWords(t)}`;
  const extra = (t: string): string | undefined => {
    const side = /^any (modifier|prefix|suffix) — a throwaway\b/.exec(t)?.[1];
    return side ? `any ${side === 'modifier' ? 'mod' : side}, to take off later` : t.startsWith('removes ') ? off(t.slice(8)) : undefined;
  };
  return plan.steps.map((s: EngineStep) => ({
    use: actionWords(s.label),
    aims: s.target.split(/\s{2,}|\n/).map((t) => t.trim()).filter(Boolean).map((t) => extra(t) ?? (t.startsWith('−')
      ? off(t.slice(1))
      : (/^\+(?=[+#\w])/.test(t) && s.target.includes('  ') ? t.slice(1) : t).split(' + ').map((x) => named(modWords(x))).join(' + '))).join(' and '),
    chance: s.prob,
  }));
}

/** What happens otherwise at a step, grouped by what the plan does next. */
export interface Otherwise {
  readonly chance: number;
  readonly what: string;
  /** The plan's next move from there, in plain words; "start over" when it bins the item. */
  readonly then: string;
}

/** One stage of the cycle view: do this, until this lands; otherwise fix it like that. */
export interface Cycle {
  readonly use: string;
  readonly actionCost?: number;
  readonly aims: string;
  readonly chance: number;
  /** Expected times this move is played per finished item (visit rate), when it repeats. */
  readonly times: number;
  readonly otherwise: readonly Otherwise[];
  /** Item before the move, in plain words. */
  readonly item: string;
  /** The line's outcome finishes the item. */
  readonly finishes: boolean;
}

/** How many moves `resume` follows a result for, and the chance below which a branch is let go. */
const RESUME_HOPS = 40;
const RESUME_FLOOR = 1e-6;
/** A start over this likely is the result; one this likely beside another result is named with it. */
const SURE = 0.99;
const RISK = 0.05;

/**
 * A locked mod the finished item can't keep: junk, or a wanted mod below its tier. The plan gives such an item up by rule
 * (markovFromItem.ts `lockedDead`), never by comparing it with a new one.
 */
export const wrongLock = (n: EnginePolicyNode | undefined): boolean => !!n && (n.fracturedJunk !== undefined
  || (n.fracturedTarget !== undefined && !n.present.some((x) => x.text === n.fracturedTarget) && n.blocked.some((x) => x.text === n.fracturedTarget)));

export const isStartOver = (to: EnginePolicyNode | undefined): boolean => !!to && (to.isRestart === true || (to.isStart && to.rarity === 'normal'));

/**
 * The plan as cycles: the line most finished crafts follow (`mainLine`), each move with the chance it
 * advances, how many times a craft plays it on average, and what the plan does with every other result.
 */
export function cyclesOf(m: EngineMarkovResult, describe: (n: EnginePolicyNode) => string): Cycle[] {
  const line = mainLine(m);
  const byKey = new Map(m.nodes.map((n) => [n.key, n]));
  const out = new Map<string, EnginePolicyEdge[]>();
  for (const e of m.edges) (out.get(e.from) ?? out.set(e.from, []).get(e.from)!).push(e);
  return line.steps.map((s) => {
    const edges = out.get(s.node.key) ?? [];
    const chosen = edges.find((e) => e.to === s.next.key);
    const groups = new Map<string, { chance: number; what: string; best: number }>();
    for (const e of edges) {
      if (e === chosen) continue;
      const to = byKey.get(e.to);
      const then = !to ? 'see the full plan'
        : to.isGoal ? 'done'
        : isStartOver(to) ? 'start over with a new base'
        : to.key === s.node.key ? 'do the same move again'
        : to.action === START_OVER ? 'start over with a new base'
        : to.action ? actionWords(to.action) : 'see the full plan';
      const what = outcomeWords(s.node, to, e);
      const g = groups.get(then);
      if (!g) groups.set(then, { chance: e.prob, what, best: e.prob });
      else { g.chance += e.prob; if (e.prob > g.best) { g.best = e.prob; g.what = what; } }
    }
    const aims = chosen ? outcomeWords(s.node, s.next, chosen).replace(/#/g, 'X') : 'the next step';
    return {
      use: actionWords(s.action),
      ...(s.node.actionCost === undefined ? {} : { actionCost: s.node.actionCost }),
      aims,
      chance: s.advance,
      times: s.node.visitRate,
      otherwise: [...groups.entries()].map(([then, g]) => ({ chance: g.chance, what: g.what, then }))
        .sort((a, b) => b.chance - a.chance),
      item: describe(s.node),
      finishes: s.next.isGoal,
    };
  });
}

/**
 * The plan as repeated cycles: one phase per number of wanted mods already on the item. Inside a phase
 * the player keeps playing the same few moves until the next wanted mod sticks; each move is counted by
 * how often a finished craft plays it there (expected visits of every state in the phase).
 */
export interface Phase {
  /** Wanted mods already on the item during this phase. */
  readonly have: number;
  readonly moves: readonly { readonly use: string; readonly times: number; readonly spend: number }[];
  /** Total expected spend inside the phase. */
  readonly spend: number;
  /** What usually ends the phase: the wanted mods that land next, likeliest first. */
  readonly next: readonly string[];
}

export function phasesOf(m: EngineMarkovResult): Phase[] {
  const goal = m.nodes.find((n) => n.isGoal);
  const want = goal?.present.length ?? 0;
  if (!goal || !m.nodes.some((n) => n.visitRate > 0)) return [];
  const byKey = new Map(m.nodes.map((n) => [n.key, n]));
  const phases = new Map<number, { moves: Map<string, { times: number; spend: number }>; next: Map<string, number> }>();
  const phase = (k: number) => phases.get(k) ?? phases.set(k, { moves: new Map(), next: new Map() }).get(k)!;
  for (const n of m.nodes) {
    if (n.isGoal || !n.action || n.visitRate <= 0) continue;
    const p = phase(n.present.length);
    const label = actionWords(n.action);
    const cur = p.moves.get(label) ?? { times: 0, spend: 0 };
    cur.times += n.visitRate;
    cur.spend += n.visitRate * (n.actionCost ?? 0);
    p.moves.set(label, cur);
  }
  for (const e of m.edges) {
    const from = byKey.get(e.from);
    const to = byKey.get(e.to);
    if (!from || !to || from.isGoal || to.present.length <= from.present.length) continue;
    for (const g of landings(from, to, e)) {
      const p = phase(from.present.length);
      p.next.set(modWords(g.text), (p.next.get(modWords(g.text)) ?? 0) + from.visitRate * e.prob * g.share);
    }
  }
  const startHave = m.nodes.find((n) => n.isStart)?.present.length ?? 0;
  const result = [...phases.entries()].filter(([k]) => k < want && k >= startHave).sort(([a], [b]) => a - b).map(([k, p]) => {
    const have = k - startHave;
    const moves = [...p.moves.entries()].map(([use, v]) => ({ use, ...v })).filter((v) => v.times >= 0.05)
      .sort((a, b) => b.times - a.times);
    return {
      have, moves, spend: moves.reduce((s, v) => s + v.spend, 0),
      next: [...p.next.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t).slice(0, 3),
    };
  }).filter((p) => p.moves.length > 0);
  // The phases are read off the states the result carries. When those don't account for the plan's own
  // expected cost (a held item's graph is trimmed to its spine), they would understate it — say nothing.
  const total = result.reduce((s, p) => s + p.spend, 0);
  return Math.abs(total - m.expectedCost) <= 0.15 * m.expectedCost ? result : [];
}

/** The step planner's refusals, in plain words. */
export function reasonWords(reason: string): string {
  const many = /target has (\d+) mods \(max (\d+)\)/.exec(reason);
  if (many) return `No fixed recipe: the recipe finder handles at most ${many[2]} mods and this asks for ${many[1]}. The best plan above still covers it.`;
  return reason.replace(/^the step planner can’t lay out this craft: /, 'No fixed recipe: ');
}

/** How far under 1 a chance may sit and still be a sure thing (float error from summing outcomes). */
const SURE_EPS = 1e-9;

/**
 * The wanted mods a result lands, by their own text, each with how much of the result it lands in: a finish is every finished item
 * it can be (`EnginePolicyEdge.ends`), whatever the plan draws.
 */
function landings(from: EnginePolicyNode, to: EnginePolicyNode, e: EnginePolicyEdge): { readonly text: string; readonly share: number }[] {
  if (to.isGoal && e.ends?.length) { const all = e.ends.reduce((a, x) => a + x.prob, 0); return e.ends.flatMap((x) => x.landed.map((text) => ({ text, share: x.prob / all }))); }
  return to.isGoal ? finishMoves(from, to, e).landed.map((text) => ({ text, share: 1 }))
    : movedMods(from, to).landed.flatMap((x) => (x.part === 'want' && !isCopy(x.mod, from, to) ? [{ text: x.mod.text, share: 1 }] : []));
}
const isOkay = (text: string): boolean => text === OKAY_TEXT.prefix || text === OKAY_TEXT.suffix;

/**
 * The names in `until` still to land on `held`. A held okay mod doesn't settle its name: the names are read off what
 * landed from here, so "Any okay suffix" there is another one.
 */
export const stillToLand = (until: readonly string[], held: readonly PolicyMod[] | undefined): string[] =>
  until.filter((u) => !held?.some((x) => !x.okay && modWords(x.text) === u));

/**
 * What a level aims for on `held`: the mods that usually end it, each with the others of its "any N of" group still to land.
 * The mods are read off the plan, which has an Essence for one of them, and a belt that any two of Fire, Cold and Lightning
 * do for said it aims for Fire alone, over an orb that lands each as often (2026-12-29).
 */
export function aimsIn(until: readonly string[], held: readonly PolicyMod[] | undefined, slotOf?: (text: string) => { readonly of?: readonly string[] } | undefined): string[] {
  const named = stillToLand(until, held);
  return stillToLand([...new Set(named.flatMap((w) => { const of = slotOf?.(w)?.of; return of?.includes(w) ? of : [w]; }))], held);
}

/** Pretty percentage for a plain screen: "6.7%", "0.28%", "1 in 160 million". */
export function chanceWords(p: number): string {
  if (!(p > 0)) return '0%';
  // Never round a chance UP to a sure thing: a step card listed "100%" beside its own 0.4% outcome. Rounded
  // down instead, as the progress bar is (`barPercent`). Within float error of 1 is a sure thing.
  if (p >= 1 - SURE_EPS) return '100%';
  if (p >= 0.995) return `${(Math.floor(p * 1000) / 10).toFixed(1)}%`;
  // Each form is picked from the number it prints, not the unrounded chance: 9.96% read "10.0%" beside a 10%
  // that read "10%", and 1 in 999,999.6 read "1 in 1,000,000" beside "1 in 1.0 million".
  const pct = p * 100;
  if (Number(pct.toFixed(1)) >= 10) return `${pct.toFixed(0)}%`;
  if (Number(pct.toFixed(2)) >= 1) return `${pct.toFixed(1)}%`;
  if (p >= 0.0001) return `${pct.toFixed(2)}%`;
  const n = 1 / p;
  const millions = Number((n / 1e6).toFixed(1));
  const words = millions >= 1000 ? `${(n / 1e9).toFixed(1)} billion` : Math.round(n) >= 1e6 ? `${millions.toFixed(1)} million`
    : Math.round(n).toLocaleString('en');
  return `1 in ${words}`;
}


// ── The walkthrough: the main route as numbered steps, with what to do on every other result ──────

/** A result beside the hoped-for one. `what` and `then` are `did` and `after` in words. */
export interface WalkResult {
  readonly chance: number; readonly what: string; readonly then: string;
  readonly did: Did; readonly after: After;
  readonly node?: EnginePolicyNode; readonly shown?: true;
}

export interface WalkStep {
  readonly n: number;
  /** The solver's state, for drawing the item. */
  readonly node: EnginePolicyNode;
  /** On the route most finished crafts take (false: a repair loop off it). */
  readonly onRoute: boolean;
  /** The move as the solver names it, for its pictures (`itemsOf`). */
  readonly label: string;
  /** What the item looks like when you do this step. */
  readonly have: string;
  readonly use: string;
  readonly cost?: number;
  /** The result the route follows, and its chance. */
  readonly hope: string;
  readonly chance: number;
  readonly finishes: boolean;
  /** Where the hoped-for result takes you ("go to step 3", "you are done"). */
  readonly next: string;
  /** The hoped-for result as facts: what it did, and what the plan does with it. `hope` and `next` are these in words. */
  readonly did: Did;
  readonly after: After;
  /** The item the hoped-for result leaves you holding, right after this move. */
  readonly nextNode?: EnginePolicyNode;
  /** Every other result, grouped by what you do about it. `shown`: as `nextShown`. */
  readonly otherwise: readonly WalkResult[];
  /** Behind Hinekora's Lock: the hoped-for result is one the plan uses the orb on when the Lock shows it. */
  readonly nextShown?: true;
  /** A move behind Hinekora's Lock: the results to use the orb on, and the move to make instead (`lockOf`). */
  readonly lock?: FollowStep['lock'];
  /** A card added past the cap, for an item a card on screen leaves (`Walk.add`): numbered after the others, which keep their numbers. */
  readonly late?: true;
}

/** A plan's cards, and more of them past the cap as a player reaches their items. */
export interface Walk {
  /** The cards so far: a new array after an `add` that added one. */
  readonly steps: () => readonly WalkStep[];
  /** Give these states a card of their own; whether any had none. */
  readonly add: (keys: readonly string[]) => boolean;
}

/**
 * The route most finished crafts follow, numbered, and for each other result the move the plan makes
 * and the step it leads back to — so the repair moves (Annul, Chaos…) appear where they are played.
 */
/**
 * Cards the plan's ladder may number: every state a result can lead to, on all but the biggest crafts. At 120 a
 * two-mod amulet ran out of numbers (it reaches 2,166 states), and a result that landed a wanted mod past the cap
 * had no card: it read "Fracturing Orb, then start over from step 1", the likeliest end of a move nobody showed.
 * The path view draws only the cards clicked, so a big number costs a walk (~150 ms at 2,166), not a page of cards.
 */
export const LADDER_CARDS = 5_000;

/**
 * What a result did to the item, as the cards say it. On top of `outcomeChanges`: when the mod a bone placed is the junk that
 * went, it says so. The next move depends on it (a bone needs the slot free, the Omen of Light needs that mod), and
 * "a suffix you did not want is removed" was said, and drawn, for either one (2026-12-29).
 */
function didOf(node: EnginePolicyNode, to: EnginePolicyNode | undefined, e: EnginePolicyEdge): Did {
  const changes = outcomeChanges(node, to, e);
  const side = node.desecratedJunk;
  if (!to || to.key === node.key) return { changes };
  if (to.isGoal) return { changes, done: true };
  if (!side || to.desecratedJunk === side) return { changes };
  let named = false;
  const first = (on: 'removed' | 'swapped'): void => {
    const i = changes.findIndex((c) => c.on === on && c.side === side && (c.as === 'junk' || c.as === 'inWay') && (c.n ?? 1) === 1);
    if (i >= 0) { changes[i] = { ...changes[i]!, bone: true }; named = true; }
  };
  first('removed');
  first('swapped');
  if (named) return { changes };
  return { changes: [...changes, { on: changes.length ? 'removed' : 'swapped', as: 'junk', side, n: 1, bone: true }] };
}
/** `didOf` in words. */
export const didWords = (d: Did): string => changesWords(d.changes, d.done === true).replace(/#/g, 'X').replace(/\b(under|at) item level (?=\d)/g, '$1 modifier level ');
/** The marks a player sees on an item: two results that differ in them are two items, however alike they read.
 * A liquid emotion's mod is one: rolled anew in its place, the item takes another move (a jewel's Chaos said "use the same orb
 * again" over a rolled Energy Shield that goes on to a liquid emotion, 1,682 ex nearer the end, 2026-12-29). */
export const marksOn = (n: EnginePolicyNode): string =>
  n.isGoal ? '' : [n.desecratedJunk, n.desecratedTarget, n.desecratedSide, n.fracturedJunk, n.fracturedTarget, n.fracturedSide, n.fracturedMade && 'made', n.craftedJunk, n.craftedTarget?.text, ...(n.fracturedAlso ?? [])].map((x) => x ?? '').join('|');

/** A result that finishes the item or puts another wanted mod on it: its item gets a card, however rare. */
const gainsWanted = (from: EnginePolicyNode, to: EnginePolicyNode): boolean => to.isGoal || to.present.length > from.present.length;

export function walkthrough(m: EngineMarkovResult & { readonly overOnWhite?: true }, describe: (n: EnginePolicyNode) => string, maxSteps = 14): WalkStep[] {
  return [...walkOf(m, describe, maxSteps).steps()];
}

/** `walkthrough`, kept open: a plan past the cap gets the cards its player reaches (`Walk.add`). */
export function walkOf(m: EngineMarkovResult & { readonly overOnWhite?: true }, describe: (n: EnginePolicyNode) => string, maxSteps = 14): Walk {
  const line = mainLine(m);
  const start = m.nodes.find((n) => n.isStart);
  if (!start) return { steps: () => [], add: () => false };
  const byKey = new Map(m.nodes.map((n) => [n.key, n]));
  const out = new Map<string, EnginePolicyEdge[]>();
  for (const e of m.edges) (out.get(e.from) ?? out.set(e.from, []).get(e.from)!).push(e);
  const restart = (n: EnginePolicyNode) => isStartOver(n) || n.action === START_OVER;

  const visits = visitsOf(m, start, byKey, out);
  // A plan from a held item can set it aside for a new white base (solve.ts `orFresh`): that base's plan is the
  // craft from scratch, not step 1 of this one, which is the held item. Such a route ends its start overs on a
  // drawn white base (`isRestart`, markovRoute.ts); a plan from the base itself has none.
  const held = m.overOnWhite === true || m.nodes.some((n) => n.isRestart === true);
  const anew: Pick<After, 'white'> = held ? { white: true } : {};

  // The numbered states: the route most finished crafts take, then the other states a craft spends
  // real time in (the repair loops), busiest first.
  // With no single route through (a plan that is all repairs), the walk still starts where the item does.
  const ordered: EnginePolicyNode[] = line.steps.length > 0 ? line.steps.map((st) => st.node) : start.action ? [start] : [];
  // A loop, not Math.max(...): a big plan has more states than a call can take as arguments.
  let busiest = -Infinity;
  for (const v of visits.values()) if (v > busiest) busiest = v;
  const others = m.nodes
    .filter((n) => !n.isGoal && !restart(n) && n.action && !ordered.some((o) => o.key === n.key))
    .map((n) => ({ n, v: visits.get(n.key) ?? 0 }))
    .filter((x) => x.v >= 0.02 * busiest)
    .sort((a, b) => b.v - a.v)
    .map((x) => x.n);
  // The route first; then, in the order the craft meets them, every state a numbered step leads to directly
  // (likeliest first), so a result names the item it really leaves you with, never one several moves later;
  // then any other state a craft spends real time in. All within the cap.
  const numbered: EnginePolicyNode[] = ordered.slice(0, maxSteps);
  const taken = new Set(numbered.map((n) => n.key));
  // `floor`: the rarest roll whose item gets a card in this pass. The last pass takes every roll, however rare (the
  // maintainer's call, 2026-12-10: a 0.03% result read "Next, use Chaos Orb, then go to 3.117" with no card of its
  // own), after the likelier items have their cards, so on a craft past the cap the rare ones are what is left out.
  const grow = (floor: number): void => {
    for (let i = 0; i < numbered.length && numbered.length < maxSteps; i++) {
      const from = numbered[i]!;
      const next = [...(out.get(from.key) ?? [])]
        .filter((e) => { const to = byKey.get(e.to); return e.prob >= floor || (!!to && gainsWanted(from, to)); })
        .sort((a, b) => b.prob - a.prob);
      for (const e of next) {
        const to = byKey.get(e.to);
        if (!to || to.isGoal || restart(to) || !to.action || taken.has(to.key)) continue;
        taken.add(to.key);
        numbered.push(to);
        if (numbered.length >= maxSteps) break;
      }
    }
  };
  grow(0.001);
  for (const n of others) if (numbered.length < maxSteps && !taken.has(n.key)) { taken.add(n.key); numbered.push(n); }
  grow(0.001);
  grow(0);
  const stepOf = new Map(numbered.map((n, i) => [n.key, i + 1]));

  /**
   * From a state that has no number: where its moves lead, read as chances rather than one roll. Every result
   * is followed (a move that leaves the item as it was is played again) until it reaches the goal, a numbered
   * step or a start over; the likeliest of those is named, and a start over the rest can still lead to is
   * named beside it with its chance.
   *
   * It used to follow only the likeliest roll, and said "then start over" whenever that one roll ended in a
   * start over: a missed Desecration whose plan is an Exalt then the Omen of Light read as "item lost" on the
   * Quarterstaff from white, where the plan never starts over at all (2026-11-20).
   */
  const resume = (from: EnginePolicyNode): Pick<After, 'end' | 'far' | 'newBase' | 'or'> => {
    const ends = new Map<string, number>();
    /** The part of each end the one move named leads to by itself. */
    const atOnce = new Map<string, number>();
    const end = (k: string, p: number, hop = 0): void => { ends.set(k, (ends.get(k) ?? 0) + p); if (hop === 1) atOnce.set(k, (atOnce.get(k) ?? 0) + p); };
    let mass = new Map<string, number>([[from.key, 1]]);
    for (let hop = 0; hop < RESUME_HOPS && mass.size > 0; hop++) {
      const next = new Map<string, number>();
      for (const [k, p] of mass) {
        const at = byKey.get(k);
        if (!at) { end('keep', p); continue; }
        if (at.isGoal) { end('done', p, hop); continue; }
        if (restart(at)) { end('restart', p, hop); continue; }
        const back = stepOf.get(at.key);
        if (back !== undefined && hop > 0) { end(`step ${back}`, p, hop); continue; }
        const edges = (out.get(at.key) ?? []).filter((e) => e.to !== at.key);
        const total = edges.reduce((t, e) => t + e.prob, 0);
        if (!(total > 0)) { end('keep', p); continue; }
        for (const e of edges) {
          const q = (p * e.prob) / total;
          if (q >= RESUME_FLOOR) next.set(e.to, (next.get(e.to) ?? 0) + q);
          else end('keep', q);
        }
      }
      mass = next;
    }
    for (const p of mass.values()) end('keep', p);
    const known = [...ends.entries()].filter(([k]) => k !== 'keep').sort((a, b) => b[1] - a[1]);
    const lost = ends.get('restart') ?? 0;
    // Most of the way there may take more moves than the one named: "Greater Regal Orb, and you are done" was said of an
    // item two wanted mods short, and "Greater Exalted Orb, then start over" of one the plan goes on with (2026-12-30).
    const to = (k: string): { end: End; far?: true } => ({
      end: k === 'done' || k === 'restart' ? { k } : { k: 'step', n: Number(k.slice('step '.length)) },
      ...((atOnce.get(k) ?? 0) < 0.5 * (ends.get(k) ?? 0) ? { far: true as const } : {}),
    });
    const [best, share] = known[0] ?? ['keep', 0];
    if (best === 'keep') return { end: { k: 'keep' } };
    if (best === 'restart') {
      const other = known[1];
      if (lost >= SURE || !other) return to('restart');
      // Most results still carry on: name where, and the start over beside it.
      return lost < 0.5 ? { ...to(other[0]), newBase: lost } : { ...to('restart'), newBase: lost, or: to(other[0]) };
    }
    // Named apart, in words a reader of "start over" never mistakes for the instruction itself.
    return lost >= RISK ? { ...to(best), newBase: lost } : share > 0 ? to(best) : { end: { k: 'keep' } };
  };

  // A big plan's thousands of results do and lead to the same few hundred things: each is kept once, with its words.
  const dids = new Map<string, { readonly did: Did; readonly what: string }>(), afters = new Map<string, { readonly after: After; readonly then: string }>();
  const oneDid = (did: Did) => { const k = JSON.stringify(did); return dids.get(k) ?? dids.set(k, { did, what: didWords(did) }).get(k)!; };
  const oneAfter = (after: After) => { const k = JSON.stringify(after); return afters.get(k) ?? afters.set(k, { after, then: afterWords(after) }).get(k)!; };

  const routeNext = new Map(line.steps.map((st) => [st.node.key, st.next.key]));
  const capped = numbered.length;
  const stepAt = (node: EnginePolicyNode, i: number): WalkStep => {
    const edges = out.get(node.key) ?? [];
    // The result this step is played for: the route's next state, or for a repair loop the likeliest
    // result that moves on.
    const chosen = edges.find((e) => e.to === routeNext.get(node.key))
      ?? [...edges].filter((e) => e.to !== node.key).sort((a, b) => b.prob - a.prob)[0];
    const target = chosen ? byKey.get(chosen.to) : undefined;
    // Behind Hinekora's Lock, the results the orb is used on; every other one is the other move's (markovLock.ts).
    const used = new Set(node.lockUses ?? []);
    const afterOf = (to: EnginePolicyNode): After => {
      const back = stepOf.get(to.key);
      return to.isGoal ? { end: { k: 'done' } }
        : to.key === node.key ? { end: { k: 'again' } }
        : restart(to) ? { end: { k: 'restart' }, ...anew }
        : back !== undefined ? { end: { k: 'step', n: back } }
        : to.action ? { move: actionWords(to.action), ...resume(to), ...anew }
        : { end: { k: 'keep' } };
    };
    // Grouped by what the PLAYER sees: two results that read the same (they differ only in what the
    // solver tracks) get one line and one instruction, the likelier one's — never two different
    // instructions for the same-looking roll. The mod a bone placed is one a player sees (`marksOn`).
    const groups = new Map<string, { did: Did; what: string; chance: number; after: After; best: number; node: EnginePolicyNode; shown: boolean }>();
    for (const e of edges) {
      if (e === chosen) continue;
      const to = byKey.get(e.to);
      if (!to) continue;
      const after = afterOf(to);
      const { did, what } = oneDid(didOf(node, to, e));
      const shown = used.has(e.to);
      // On a Whittling plan how low they sit is told apart too: the words can't say it of the bone's mod or a low roll.
      // And the item itself, as the cards draw it (LevelLadder.tsx `looks`): which copy of a mod held twice is left, or a low roll
      // beside an essence's mod swapped for the mod itself, which read "nothing that helps" and was told to use the same orb again.
      const kept = to.isGoal ? '' : `${to.present.map((x) => `${x.type}${x.text}${x.essence ? '*' : ''}`).sort().join(',')}|${[...to.blocked, ...(to.obstacles ?? [])].map((x) => `${x.type}${x.text}`).sort().join(',')}|${to.junkPrefixes}:${to.junkSuffixes}`;
      const id = `${what}#${marksOn(to)}#${shown}#${junkLevelsOf(to)}#${kept}`;
      const g = groups.get(id);
      if (!g) groups.set(id, { did, what, chance: e.prob, after, best: e.prob, node: to, shown });
      else { g.chance += e.prob; if (e.prob > g.best) { g.best = e.prob; g.after = after; g.node = to; } }
    }
    const { did, what: hope } = oneDid(chosen && target ? didOf(node, target, chosen) : { changes: [] });
    const { after, then: next } = oneAfter(target ? afterOf(target) : { end: { k: 'keep' } });
    return {
      n: i + 1,
      node,
      onRoute: i < ordered.length,
      label: node.action ?? '',
      have: describe(node),
      use: actionWords(node.action ?? ''),
      ...(node.actionCost === undefined ? {} : { cost: node.actionCost }),
      hope: chosen && target ? hope : 'the next step',
      chance: chosen?.prob ?? 0,
      finishes: !!target?.isGoal,
      next: target ? next : 'keep going',
      did,
      after,
      ...(target ? { nextNode: target } : {}),
      ...(target && used.has(target.key) ? { nextShown: true as const } : {}),
      // Every result, however rare: a roll the plan doesn't draw is one the player can't look up.
      otherwise: [...groups.values()].map((g) => ({ chance: g.chance, what: g.what, ...oneAfter(g.after), did: g.did, node: g.node, ...(g.shown ? { shown: true as const } : {}) }))
        .sort((a, b) => b.chance - a.chance),
      ...lockOf(node, byKey),
      ...(i >= capped ? { late: true as const } : {}),
    };
  };
  let steps: readonly WalkStep[] = numbered.map(stepAt);
  return {
    steps: () => steps,
    add: (keys) => {
      const fresh = new Set<string>();
      for (const k of keys) {
        const n = byKey.get(k);
        if (!n?.action || n.isGoal || restart(n) || stepOf.has(k)) continue;
        numbered.push(n);
        stepOf.set(k, numbered.length);
        fresh.add(k);
      }
      if (fresh.size === 0) return false;
      // The cards that lead straight to one of them now name its card.
      steps = numbered.map((n, i) => {
        const had = steps[i];
        return had && !(out.get(n.key) ?? []).some((e) => fresh.has(e.to)) ? had : stepAt(n, i);
      });
      return true;
    },
  };
}

// ── The shopping list: every orb, omen, bone and base a craft uses on average ───────────────────────

const OMEN_FAMILY: readonly [RegExp, string][] = [
  [/^Exalt/i, 'Exaltation'], [/^Annul/i, 'Annulment'], [/^Chaos/i, 'Erasure'],
  [/^Desecrat/i, 'Necromancy'], [/^Regal/i, 'Coronation'], [/Essence/i, 'Crystallisation'],
];

export interface ShopItem { readonly name: string; readonly count: number }

/**
 * How often a plan plays each move per finished craft, starting over among them: from its own odds, for a plan that was
 * not played out (fracture first's roll), in the shape a played-out one's `spendByMove` has. The Flux it finishes with is
 * no move, and the drawn plan has one finish for every item that is done, so it is what a move that can finish costs past
 * its orb and its results (2026-12-29: a roll for Fire Resistance said "use Blazing Flux" on its card, and "What to buy"
 * listed none).
 */
export function movesOf(m: Pick<EngineMarkovResult, 'nodes' | 'edges' | 'flux'>): { label: string; count: number }[] {
  const start = m.nodes.find((n) => n.isStart);
  if (!start) return [];
  const byKey = new Map(m.nodes.map((n) => [n.key, n]));
  const out = edgesFrom(m);
  const tally = new Map<string, number>();
  const add = (label: string, count: number) => tally.set(label, (tally.get(label) ?? 0) + count);
  for (const [key, v] of visitsOf(m, start, byKey, out)) {
    const n = byKey.get(key)!;
    if (n.isGoal || !n.action || n.action === START_OVER) continue;
    add(n.action, v);
    const to = out.get(key) ?? [];
    if (m.flux && m.flux.price > 0 && to.some((e) => byKey.get(e.to)?.isGoal)) {
      const rest = n.expectedCost - (n.actionCost ?? 0) - to.reduce((a, e) => a + e.prob * (byKey.get(e.to)?.expectedCost ?? 0), 0);
      if (rest > 1e-6 * n.expectedCost) add(m.flux.name, (v * rest) / m.flux.price);
    }
    for (const e of to) { const at = byKey.get(e.to); if (isStartOver(at) || at?.action === START_OVER) add(START_OVER, v * e.prob); }
  }
  return [...tally].map(([label, count]) => ({ label, count }));
}

/** The things one move consumes: "Exalt (Sinistral, Greater)" → Greater Exalted Orb + Omen of Sinistral Exaltation. */
export function itemsOf(label: string): string[] {
  if (label === START_OVER || /^restart$/i.test(label)) return ['New white base'];
  const [head, ...plus] = label.split(' + ');
  const m = /^([^(]+?)\s*(?:\(([^)]*)\))?$/.exec(head!.trim());
  if (!m) return [label];
  // Several Forgemarks at once carry their count in the name ("Sovereign Iron ×3"): one item, bought that many times.
  const name = m[1]!.trim().replace(/\s×\d+$/, '');
  // "on the Mark" and "on a full item" say where a bone goes, not something bought.
  // Nor does a Forgemark's "on a junk suffix".
  const inner = (m[2] ?? '').split(',').map((x) => x.trim()).filter((x) => x && x !== ON_THE_MARK && !ON_FULL.test(x) && !isForgemarkPlace(x));
  const strength = inner.find((x) => /^(Greater|Perfect|Lesser)$/.test(x));
  const grade = inner.find((x) => /^(Ancient|Preserved|Gnawed|Altered)$/.test(x));
  const orb = ORBS.find(([re]) => re.test(name))?.[1] ?? name;
  const items = [orb.startsWith('Desecrate') ? `${grade ?? 'Preserved'} ${boneKind}` : [strength, orb].filter(Boolean).join(' ')];
  const family = OMEN_FAMILY.find(([re]) => re.test(name))?.[1];
  for (const o of [...inner.filter((x) => x !== strength && x !== grade), ...plus.map((x) => x.trim())]) {
    if (o === HINEKORA_LOCK) items.push(o); // a currency of its own, not an omen
    else if (readCatalystPart(o)) items.push(readCatalystPart(o)!.name);
    else if (o === 'Sinistral' || o === 'Dextral') items.push(`Omen of ${o} ${family ?? ''}`.trim());
    else items.push(o.startsWith('Omen') ? o : `Omen of ${o}`);
  }
  return items;
}

/** The one omen a move carries without spending it: it goes only when the offer is rerolled (cost.ts `ECHOES_OMEN`). */
const ECHOES = 'Omen of Abyssal Echoes';

/**
 * Every move a craft plays on average, split into the things you buy, and added up. `rerolls`: how many of the uses spent their
 * Omen of Abyssal Echoes. Until 2026-12-30 one was listed for every bone, though the cost counted only the ones used: a helmet's
 * list named 0.8 of them, 820 ex, where the craft spends 0.1.
 */
export function shoppingList(spend: readonly { readonly label: string; readonly count: number; readonly rerolls?: number }[]): ShopItem[] {
  const tally = new Map<string, number>();
  for (const { label, count, rerolls } of spend) {
    // A catalysing Exalt uses its catalysts many at a time: the label says how many, on average.
    const per = new Map(label.split(' + ').flatMap((part) => {
      const c = readCatalystPart(part);
      return c ? [[c.name, c.uses] as const] : [];
    }));
    // Several Forgemarks reforged together: one of the mark per mod it goes on.
    if (marksOf(label) > 1) per.set(itemsOf(label)[0]!, marksOf(label));
    for (const item of itemsOf(label)) tally.set(item, (tally.get(item) ?? 0) + (item === ECHOES && rerolls !== undefined ? rerolls : count * (per.get(item) ?? 1)));
  }
  return [...tally.entries()].map(([name, count]) => ({ name, count })).filter((x) => x.count >= 0.05)
    .sort((a, b) => b.count - a.count);
}


/** Expected visits per finished craft for every state: one craft pushed from the start through the plan's
 *  own odds, a start-over sending it back to the start, until the numbers settle.
 *
 *  Kept per result (three views ask for the same one, every time the page draws), and run on indices and
 *  typed arrays: the Map-and-regex version took 20 of the 23 seconds a big cached craft spent on screen. */
const visitsMemo = new WeakMap<Pick<EngineMarkovResult, 'nodes'>, Map<string, number>>();
export function visitsOf(
  m: Pick<EngineMarkovResult, 'nodes'>, start: EnginePolicyNode, byKey: ReadonlyMap<string, EnginePolicyNode>,
  out: ReadonlyMap<string, readonly EnginePolicyEdge[]>,
): Map<string, number> {
  const kept = visitsMemo.get(m);
  if (kept) return kept;
  const nodes = m.nodes;
  const idx = new Map(nodes.map((n, i) => [n.key, i]));
  const N = nodes.length;
  const s0 = idx.get(start.key) ?? 0;
  // Each node's outgoing edges as (target index, odds), a start-over already folded onto the start.
  const goal = Uint8Array.from(nodes, (n) => (n.isGoal ? 1 : 0));
  const back = Uint8Array.from(nodes, (n) => (isStartOver(n) || n.action === START_OVER ? 1 : 0));
  const offs = new Int32Array(N + 1);
  const to: number[] = [];
  const pr: number[] = [];
  for (let i = 0; i < N; i++) {
    offs[i] = to.length;
    for (const e of out.get(nodes[i]!.key) ?? []) {
      const j = idx.get(e.to);
      if (j === undefined) continue;
      to.push(back[j] === 1 ? s0 : j);
      pr.push(e.prob);
    }
  }
  offs[N] = to.length;
  const T = Int32Array.from(to);
  const P = Float64Array.from(pr);
  let cur = new Float64Array(N);
  let nxt = new Float64Array(N);
  cur[s0] = 1;
  // Each sweep adds one more move of the walk. A long craft walks thousands, so every so often the rest of the tail is added
  // at once: it shrinks by the same factor each sweep, so it is a geometric sum. Until 2026-12-29 it stopped after 600, and a
  // craft of 268 tries said 238. A plan that goes round two moves ("Exalted Orb, then Annulment") swings from one sweep to the
  // next instead of shrinking: the ten sweeps before a jump each move half way, which stills it, and a jump that leaves the
  // walk less settled than before is taken back. Without both, a ring's 420 tries said "about 21681" (2026-12-29).
  let before = 0;
  let undo: { readonly at: Float64Array<ArrayBuffer>; readonly delta: number } | null = null;
  for (let sweep = 0; sweep < 20_000; sweep++) {
    nxt.fill(0);
    nxt[s0] = 1;
    for (let i = 0; i < N; i++) {
      const v = cur[i]!;
      if (v === 0 || goal[i] === 1) continue;
      for (let k = offs[i]!; k < offs[i + 1]!; k++) { const t = T[k]!; nxt[t] = nxt[t]! + v * P[k]!; }
    }
    if (sweep % 100 >= 90) for (let i = 0; i < N; i++) nxt[i] = (nxt[i]! + cur[i]!) / 2;
    let delta = 0;
    for (let i = 0; i < N; i++) { if (nxt[i]! > 1e9) nxt[i] = 1e9; delta = Math.max(delta, Math.abs(nxt[i]! - cur[i]!)); }
    [cur, nxt] = [nxt, cur];
    if (undo && delta > undo.delta) { cur = undo.at; undo = null; before = 0; continue; }
    undo = null;
    if (delta < 1e-7) break;
    const f = before > 0 ? delta / before : 1;
    before = delta;
    if (sweep % 100 === 99 && f < 1 - 1e-9) {
      undo = { at: cur.slice(), delta };
      // `nxt` holds the sweep before.
      for (let i = 0; i < N; i++) cur[i] = Math.min(1e9, Math.max(0, cur[i]! + (cur[i]! - nxt[i]!) * f / (1 - f)));
    }
  }
  const visits = new Map<string, number>();
  for (let i = 0; i < N; i++) if (cur[i]! !== 0) visits.set(nodes[i]!.key, cur[i]!);
  void byKey;
  visitsMemo.set(m, visits);
  return visits;
}

// ── "Do this, until that": each wanted mod as a loop ─────────────────────────────────────────────────

export interface Loop {
  /** Wanted mods already on the item while you loop. */
  readonly have: number;
  /** The mod(s) that end the loop, likeliest first. */
  readonly until: readonly string[];
  /** The moves you repeat, in the order you first meet them, with how often a finished craft plays each. */
  readonly moves: readonly { readonly label: string; readonly use: string; readonly times: number }[];
  /** How many times the loop's main move is played on average. */
  readonly tries: number;
  /** Share of the moves in this loop that end in throwing the item away. */
  readonly throwAway: number;
  /** Average spend inside the loop. */
  readonly spend: number;
}

/**
 * The plan read as loops, one per wanted mod: the moves you keep playing while the item holds k of the
 * mods you want, and which mod usually ends it. Built from how often a finished craft visits each state,
 * so the repair moves (Annul, Chaos…) land in the loop they belong to.
 */
export function loopsOf(m: EngineMarkovResult): Loop[] {
  const start = m.nodes.find((n) => n.isStart);
  const goal = m.nodes.find((n) => n.isGoal);
  if (!start || !goal) return [];
  const byKey = new Map(m.nodes.map((n) => [n.key, n]));
  const out = new Map<string, EnginePolicyEdge[]>();
  for (const e of m.edges) (out.get(e.from) ?? out.set(e.from, []).get(e.from)!).push(e);
  const visits = visitsOf(m, start, byKey, out);
  // A state whose move is "start over" is not a loop of its own (the start itself is, though).
  const binned = (n: EnginePolicyNode) => n.action === START_OVER;
  const restart = (n: EnginePolicyNode) => isStartOver(n) || n.action === START_OVER;
  const line = mainLine(m);
  // An item you hold starts with some wanted mods; a roll that knocks one off is a detour of the same
  // loop, not a loop before it — and getting it back is not what ends the loop.
  const startHave = start.present.length;
  const held = new Set(start.present.map((x) => x.text));
  const order = new Map(line.steps.map((st, i) => [st.node.action ?? '', i]));

  const groups = new Map<number, { moves: Map<string, number>; spend: number; exits: Map<string, number>; thrown: number; played: number }>();
  const group = (k: number) => groups.get(k) ?? groups.set(k, { moves: new Map(), spend: 0, exits: new Map(), thrown: 0, played: 0 }).get(k)!;
  for (const n of m.nodes) {
    if (n.isGoal || !n.action || binned(n)) continue;
    const v = visits.get(n.key) ?? 0;
    if (v <= 0) continue;
    // Finishing moves (a Regal on an item that already holds every wanted mod) close the last loop.
    const g = group(Math.min(goal.present.length - 1, Math.max(startHave, n.present.length)));
    g.moves.set(n.action, (g.moves.get(n.action) ?? 0) + v);
    g.spend += v * (n.actionCost ?? 0);
    g.played += v;
    for (const e of out.get(n.key) ?? []) {
      const to = byKey.get(e.to);
      if (!to) continue;
      if (restart(to)) g.thrown += v * e.prob;
      if (to.present.length > n.present.length || to.isGoal) {
        for (const x of landings(n, to, e)) if (isOkay(x.text) || !held.has(x.text)) g.exits.set(modWords(x.text), (g.exits.get(modWords(x.text)) ?? 0) + v * e.prob * x.share);
      }
    }
  }
  return [...groups.entries()].filter(([k]) => k < goal.present.length).sort(([a], [b]) => a - b).map(([k, g]) => {
    const moves = [...g.moves.entries()]
      .map(([label, times]) => ({ label, use: actionWords(label), times }))
      .filter((x) => x.times >= 0.05)
      .sort((a, b) => (order.get(a.label) ?? 99) - (order.get(b.label) ?? 99) || b.times - a.times);
    const exits = [...g.exits.entries()].sort((a, b) => b[1] - a[1]);
    const total = exits.reduce((a, [, w]) => a + w, 0);
    // Name the mods that end it: the likeliest, plus any other that ends a fair share of crafts.
    const until = exits.filter(([, w], i) => i === 0 || w >= 0.2 * total).map(([t]) => t).slice(0, 3);
    return {
      have: k - startHave,
      until,
      moves,
      tries: Math.max(0, ...moves.map((x) => x.times)),
      throwAway: g.played > 0 ? g.thrown / g.played : 0,
      spend: g.spend,
    };
  }).filter((l) => l.moves.length > 0);
}

// ── Follow mode: one state at a time ─────────────────────────────────────────────────────────────────

export interface FollowOutcome {
  readonly what: string;
  readonly chance: number;
  /** Where clicking it takes you. */
  readonly to: string;
  readonly kind: 'goal' | 'restart' | 'same' | 'state';
}

export interface FollowStep {
  readonly node: EnginePolicyNode;
  readonly label: string;
  readonly use: string;
  readonly outcomes: readonly FollowOutcome[];
  /**
   * A move played behind Hinekora's Lock: put the Lock on, look at what `orb` would do, use it only when it
   * shows one of `keep`, and otherwise leave it and use `otherwise` instead (markovLock.ts).
   */
  readonly lock?: { readonly orb: string; readonly keep: readonly string[]; readonly otherwise: string };
}

/** The move the plan makes from `key`, and every result a player can tell apart, likeliest first. */
export function followStep(m: EngineMarkovResult, key: string): FollowStep | undefined {
  const node = m.nodes.find((n) => n.key === key);
  if (!node || !node.action) return undefined;
  const byKey = new Map(m.nodes.map((n) => [n.key, n]));
  const start = m.nodes.find((n) => n.isStart)!;
  const anew = m.nodes.find((n) => n.isRestart === true);
  const groups = new Map<string, { chance: number; best: number; to: string; kind: FollowOutcome['kind'] }>();
  for (const e of m.edges) {
    if (e.from !== key) continue;
    const to = byKey.get(e.to);
    if (!to) continue;
    const restart = isStartOver(to) || to.action === START_OVER;
    const kind: FollowOutcome['kind'] = to.isGoal ? 'goal' : restart ? 'restart' : to.key === key ? 'same' : 'state';
    const what = didWords(didOf(node, to, e));
    // A start over from a held item takes a new white base (`isRestart`, solve.ts `orFresh`): its plan is the
    // craft from scratch, so that base is where the player goes, never back to the held item.
    const dest = restart ? anew?.key ?? start.key : to.key;
    const g = groups.get(what);
    if (!g) groups.set(what, { chance: e.prob, best: e.prob, to: dest, kind });
    else { g.chance += e.prob; if (e.prob > g.best) { g.best = e.prob; g.to = dest; g.kind = kind; } }
  }
  return {
    node,
    label: node.action,
    use: actionWords(node.action),
    ...lockOf(node, byKey),
    outcomes: [...groups.entries()].map(([what, g]) => ({ what, chance: g.chance, to: g.to, kind: g.kind }))
      .sort((a, b) => b.chance - a.chance),
  };
}

/** The preview rule of a move behind Hinekora's Lock, in a player's words. */
function lockOf(node: EnginePolicyNode, byKey: ReadonlyMap<string, EnginePolicyNode>): Pick<FollowStep, 'lock'> {
  const suffix = ` + ${HINEKORA_LOCK}`;
  if (!node.action?.endsWith(suffix) || !node.lockElse || !node.lockUses) return {};
  const orb = node.action.slice(0, -suffix.length);
  // A result the plan holds no item for can't be worded (it would read "nothing that helps"): left out.
  const keep = [...new Set(node.lockUses.filter((k) => k === node.key || byKey.has(k))
    .map((k) => didWords(didOf(node, byKey.get(k), { from: node.key, to: k, action: orb, prob: 0, regress: false }))))];
  return { lock: { orb: actionWords(orb), keep, otherwise: actionWords(node.lockElse) } };
}

/**
 * What a step card says a move behind Hinekora's Lock does: the orb's own effect, then what the Lock does. Which results
 * to use the orb on, and the move to make on any other, are the headings over the card's results (lockGroups.tsx).
 * `essence`: this craft's own Perfect Essence by name, as the card's move has it: under "Adaptive Alloy" the card said "before
 * you use the Perfect Essence" (2026-12-29).
 * Undefined for any other move, or a Lock move a saved plan stored without its rule (`effectOf` words that one).
 * poe2db: "Allows an item to foresee the result of the next Currency item used on it. Modifying the item in any way
 * removes the ability to foresee" (markovLock.ts).
 */
export function lockEffect(step: Pick<WalkStep, 'label' | 'lock'>, essence?: (generic: string) => string | undefined): string | undefined {
  const lock = step.lock;
  if (!lock || lock.keep.length === 0) return undefined;
  const orb = effectOf(step.label.slice(0, -` + ${HINEKORA_LOCK}`.length));
  const item = itemsOf(step.label)[0]!;
  const name = essence?.(item) ?? item;
  return `${orb ? `${orb}. ` : ''}Put ${HINEKORA_LOCK} on the item before you use the ${name}: it shows what the ${name} would do. Any change to the item ends the Lock`;
}

/**
 * A held item's plan that sets it aside for a new white base (`freshFallback`) ends its start overs on that base,
 * drawn with no move (`isRestart`): the craft from scratch is another route of the same table. Follow mode walks
 * on from it, so the white base's route (`fresh`, `routeFor` from that base) is joined on: its states and the
 * moves from the states the held route does not already move from (the same table, so a shared state moves the
 * same way, and its moves are not counted twice). The base keeps `isRestart`, so every start over goes there.
 */
export function withFreshBase(m: EngineMarkovResult, fresh: EngineMarkovResult | null): EngineMarkovResult {
  const anew = m.nodes.find((n) => n.isRestart === true);
  const base = fresh?.nodes.find((n) => n.isStart);
  if (!anew || !fresh || !base || base.key !== anew.key) return m;
  const have = new Set(m.nodes.map((n) => n.key));
  const moving = new Set(m.edges.map((e) => e.from));
  return {
    ...m,
    nodes: [...m.nodes.map((n) => (n.key === anew.key ? { ...base, isStart: false, isRestart: true as const } : n)),
      ...fresh.nodes.filter((n) => !have.has(n.key))],
    edges: [...m.edges, ...fresh.edges.filter((e) => !moving.has(e.from))],
  };
}

/**
 * A part 2 drawn from where part 1 usually ends (perhaps with junk on it) stops at the clean item part 1 makes: a start over
 * leads there (`isRestart`). A move can leave that very item too, once an Annulment takes the last junk off, and it was drawn
 * as a start over: "take a new white base", over an item one Exalted Orb from done (2026-12-29). Where a move does, the plan
 * goes on from it: `clean`, the same part drawn from that item, joined on. A start over is then a state that plays one.
 */
export function withCleanItem(m: EngineMarkovResult, clean: EngineMarkovResult | undefined): EngineMarkovResult & { readonly overOnWhite?: true } {
  const anew = m.nodes.find((n) => n.isRestart === true);
  if (!clean || !anew || anew.rarity === 'normal') return m;
  const base = clean.nodes.find((n) => n.isStart);
  if (!base?.action || base.key !== anew.key || base.action === START_OVER) return m;
  const over = new Set(m.nodes.filter((n) => n.action === START_OVER).map((n) => n.key));
  if (!m.edges.some((e) => e.to === anew.key && !over.has(e.from))) return m;
  const have = new Set(m.nodes.map((n) => n.key));
  const moving = new Set(m.edges.map((e) => e.from));
  return Object.assign(withGraph(m, {
    nodes: [...m.nodes.map((n) => (n.key === anew.key ? { ...base, isStart: false } : n)), ...clean.nodes.filter((n) => !have.has(n.key))],
    edges: [...m.edges, ...clean.edges.filter((e) => !moving.has(e.from))],
    ...(m.fluxIdle && clean.fluxIdle ? { fluxIdle: true as const } : {}),
  }), { overOnWhite: true as const });
}

// ── Levels: the plan as a ladder ─────────────────────────────────────────────────────────────────────

const FRACTURE_EFFECT = 'Locks one random mod on the item for good (each mod assumed equally likely)';

/**
 * What the Fracturing Orb's card says when the item holds a desecrated mod: the orb never locks that one (`fractureOutcomes`,
 * from 1.0), so the card's odds are of the others. It said "one random mod" of five over odds of four (2026-12-30).
 */
export function besideBone(effect: string, node: Pick<EngineMarkovResult['nodes'][number], 'desecratedTarget' | 'desecratedJunk'>): string {
  return node.desecratedTarget || node.desecratedJunk
    ? effect.replace(FRACTURE_EFFECT, 'Locks one random mod on the item for good, but never the desecrated one (the others assumed equally likely)') : effect;
}

/** A minimum modifier level rules out a mod's low tiers, never the mod (`floorFor`, pool.ts). Said since 2026-12-30. */
const BEST_TIER = '. A mod whose best tier is lower comes at that tier';

/** What a move does to the item, in a player's words — read off the move's name, never guessed. */
export function effectOf(label: string): string {
  // Behind Hinekora's Lock: the orb's own effect, seen before it is used.
  const locked = ` + ${HINEKORA_LOCK}`;
  if (label.endsWith(locked)) {
    const orb = effectOf(label.slice(0, -locked.length));
    return `${orb ? `${orb}. ` : ''}${HINEKORA_LOCK} shows the result first: use the orb only on a result worth using it on, otherwise make another move`;
  }
  const head = label.split(/[ (+]/)[0]!.toLowerCase();
  const side = /Sinistral/.test(label) ? ' (prefixes only)' : /Dextral/.test(label) ? ' (suffixes only)' : '';
  if (label === START_OVER) return 'Throws the item away for a fresh base';
  if (head.startsWith('transmut')) return 'Makes the white item Magic with one random mod';
  if (head.startsWith('augment')) return 'Adds a random mod to the Magic item';
  if (head.startsWith('regal')) return 'Makes the item Rare and adds a random mod';
  if (head.startsWith('exalt') && label.includes(CATALYSING_OMEN_NAME)) {
    const c = label.split(' + ').map(readCatalystPart).find((x) => x !== undefined);
    const type = c ? CATALYSTS.find((k) => k.name === c.name)?.type : undefined;
    const times = c ? omenMultiplier(c.quality) : undefined;
    const adds = /Greater Exaltation/.test(label) ? 'Adds two random mods' : `Adds a random mod${side}`;
    return type && times ? `${adds}, ${type} mods about ${times}x likelier at ${c!.quality}% quality (an estimate)` : adds;
  }
  if (head.startsWith('exalt')) return /Greater Exaltation/.test(label) ? 'Adds two random mods' : `Adds a random mod${side}`;
  if (head.startsWith('annul')) return /Omen of Light/.test(label) ? 'Removes the desecrated mod' : `Removes a random mod${side}`;
  // An Erasure omen narrows what the Chaos REMOVES; the new mod can land on either side.
  // In the true cost the "lowest level" is read cautiously where the plan can't tell (markovWhittle.ts).
  if (head.startsWith('chaos')) return /Whittling/.test(label) ? 'Swaps the lowest-level mod for a random one (where the plan can\'t tell which that is, it assumes a mod you want)'
    : side ? `Removes a random ${side.includes('prefix') ? 'prefix' : 'suffix'}, then adds a random mod` : 'Swaps a random mod for a random one';
  // The Mark's floor is an estimate, from player tests: the game says only "of a higher tier" (ABYSS_MARK_PERCENT).
  if (head.startsWith('desecrat') && label.includes(ON_THE_MARK)) return `Replaces the Mark with a hidden mod${side}, of modifier level at least ${ABYSS_MARK_PERCENT}% of the item level (an estimate): reveal it and keep the best of the three offered${BEST_TIER}`;
  // The game's Desecration text: "If modifiers are full then a random modifier is also removed." The bone takes it off;
  // the omen only picks the side.
  if (head.startsWith('desecrat') && ON_FULL.test(label)) {
    const one = /Sinistral/.test(label) ? 'prefix' : /Dextral/.test(label) ? 'suffix' : undefined;
    return `${one ? `Your ${one}es are` : 'The item is'} full, so the bone takes a random ${one ?? 'mod'} off first. Then it adds a hidden ${one ?? 'mod'}: reveal it and keep the best of the three offered`;
  }
  if (head.startsWith('desecrat')) return `Adds a hidden mod${side}: reveal it and keep the best of the three offered`;
  if (head.startsWith('alchemy')) return 'Makes a white or Magic item Rare with four random mods, replacing any it had';
  // Each mod equally likely is the planner's assumption (markovFracture.ts); the game says only "random".
  if (head.startsWith('fracturing')) return FRACTURE_EFFECT;
  // A Forgemark at the Reforging Bench (markovForgemark.ts): the game's text and the maintainer's rulings (docs/copy-audit.md).
  const several = FORGEMARKS.find((f) => label.startsWith(`${f.name} ×`));
  if (several) {
    const floor = several.minModLevel > 0 ? ` of modifier level ${several.minModLevel} or more` : '';
    return `One on each of those mods, then reforged together at the Reforging Bench: each becomes its own random new mod${floor}, every one locked for good (fractured), as a prefix or suffix wherever there is room (each mod's odds an estimate)${floor ? BEST_TIER : ''}`;
  }
  const mark = FORGEMARKS.find((f) => label.startsWith(`${f.name} (`));
  if (mark) {
    const floor = mark.minModLevel > 0 ? ` of modifier level ${mark.minModLevel} or more` : '';
    return `Put on that mod, then reforged at the Reforging Bench: the mod becomes a random new mod${floor}, locked for good (fractured), as a prefix or suffix wherever there is room (each mod's odds an estimate)${floor ? BEST_TIER : ''}`;
  }
  // A Bloodvial: the same bench, its faction's Bloodforged suffixes (apply_bloodforged.mjs). Even odds are assumed.
  const vial = BLOODMARKS.find((f) => label.startsWith(`${f.name} (`));
  if (vial) return 'Put on that suffix, then reforged at the Reforging Bench: the suffix becomes a random Bloodforged suffix, locked for good (fractured) (each one assumed equally likely)';
  if (label.startsWith(ABYSS_ESSENCE)) return `Swaps a random mod${side} for the Mark of the Abyssal Lord, for the next Desecration to replace`;
  if (/^(?:(?:Lesser|Greater) )?Essence\b/i.test(label)) return 'Adds its mod for certain and makes the item Rare';
  if (head.startsWith('perfect')) return `Swaps a random mod${side} for its own mod`;
  // A liquid emotion on a jewel: "Removes a random modifier and Augments a Rare Basic Jewel with a new guaranteed
  // Crafted modifier".
  // Ferocity and Contempt add one of two, on a side with room once the mod is off: even odds only where both have it
  // (markovActions.ts `pairOutcomes`, `contemptOutcomes`), so the line gives no odds and each result says its own.
  if (/Liquid Ferocity/.test(label) && !/Ancient/.test(label)) return 'Removes a random mod, then adds "increased Effect of Suffixes" as a prefix or "increased Effect of Prefixes" as a suffix, wherever there is room';
  if (/Liquid Contempt/.test(label)) return 'Removes a random mod, then adds "+1 Suffix allowed" as a prefix or "+1 Prefix allowed" as a suffix, wherever there is room';
  if (/Liquid /.test(label)) return 'Removes a random mod, then adds its own mod for certain';
  return '';
}

export interface LevelMove {
  readonly label: string;
  readonly use: string;
  readonly effect: string;
  /** Times a finished craft plays it at this level, on average. */
  readonly times: number;
  /** Where one use sends the item: up a level, same level, down a level, or a fresh base. */
  readonly up: number;
  readonly stay: number;
  readonly down: number;
  readonly restart: number;
}

export interface Level {
  /** Wanted mods on the item at this level (counted from where the step starts). */
  readonly have: number;
  /** Which states belong here: a state's wanted-mod count, clamped as the levels are. */
  readonly holds: (n: EnginePolicyNode) => boolean;
  /** The mods that usually take it up a level. */
  readonly until: readonly string[];
  readonly spend: number;
  readonly moves: readonly LevelMove[];
  /** Of `moves`, the ones made after a start over on an item that has no card here (`clean`). */
  readonly after?: number;
  /** The item as it most often looks at this level. */
  readonly typical: EnginePolicyNode;
}

type EdgesFrom = ReadonlyMap<string, readonly EnginePolicyEdge[]>;
const edgesFrom = (m: Pick<EngineMarkovResult, 'edges'>): EdgesFrom => {
  const out = new Map<string, EnginePolicyEdge[]>();
  for (const e of m.edges) (out.get(e.from) ?? out.set(e.from, []).get(e.from)!).push(e);
  return out;
};

/**
 * A plan, and how often a finished craft reaches each of its states. `anew`: what crafting on from a new white base costs,
 * where a start over leaves a held item for one (its plan is another, not drawn here).
 */
interface Plays {
  readonly m: Pick<EngineMarkovResult, 'nodes'>; readonly byKey: ReadonlyMap<string, EnginePolicyNode>; readonly out: EdgesFrom;
  readonly visits: ReadonlyMap<string, number>; readonly anew: number;
}

/**
 * How often a finished craft reaches each state of a plan. Where a start over leads to another item than the drawn one
 * (`isRestart`), the plan is one try from the drawn item. A start over onto a new white base is the end of it here. One that makes
 * the step before again leads back to the drawn item, where that step usually ends (trueRestart.ts), so the try is played once
 * more for each, drawn from the clean item or not; and where a move leaves the clean item itself (`clean`, a Rare), the plan
 * goes on from that one. Any other plan is one walk (`visitsOf`).
 */
function triesOf(m: EngineMarkovResult, start: EnginePolicyNode, clean: EngineMarkovResult | undefined): Plays[] {
  const byKey = new Map(m.nodes.map((n) => [n.key, n]));
  const out = edgesFrom(m);
  const anew = m.nodes.find((n) => n.isRestart === true);
  const again = clean?.nodes.find((n) => n.isStart);
  const made = !!anew && !!clean && !!again && again.key === anew.key;
  // Drawn from the clean item itself, where part 1 most often leaves it: a start over still leads to any item part 1 makes. A ring's
  // levels added up to 1,059 ex where the part costs 1,017 (2026-12-30).
  const fromClean = !!clean && !!again && again.key === start.key && start.rarity !== 'normal';
  if (start.action === START_OVER || (!fromClean && (!anew || out.has(anew.key) || (anew.rarity !== 'normal' && !made)))) {
    return [{ m, byKey, out, visits: visitsOf(m, start, byKey, out), anew: 0 }];
  }
  // One try: a start over ends the walk, on a state of its own, instead of beginning it again; so does the clean item.
  const [OVER, CLEAN] = ['\u0000over', '\u0000clean'];
  const once = (p: Pick<EngineMarkovResult, 'nodes' | 'edges'>, by: ReadonlyMap<string, EnginePolicyNode>, from: EnginePolicyNode): ReadonlyMap<string, number> => {
    const end = (k: string): string | undefined => { const n = by.get(k); return n?.action === START_OVER ? OVER : n?.isRestart === true && !fromClean ? CLEAN : undefined; };
    const walk = {
      nodes: [...p.nodes.filter((n) => !end(n.key)), ...[OVER, CLEAN].map((key) => ({ ...from, key, isStart: false, isGoal: true }))],
      edges: p.edges.filter((e) => !end(e.from)).map((e) => ({ ...e, to: end(e.to) ?? e.to })),
    };
    return visitsOf(walk, from, new Map(walk.nodes.map((n) => [n.key, n])), edgesFrom(walk));
  };
  const first = once(m, byKey, start);
  if (!clean || !again || (!fromClean && anew?.rarity === 'normal')) return [{ m, byKey, out, visits: first, anew: anew?.rarity === 'normal' ? anew.expectedCost : 0 }];
  const cleanBy = new Map(clean.nodes.map((n) => [n.key, n]));
  const second = once(clean, cleanBy, again);
  const [over, onClean, overThen] = [first.get(OVER) ?? 0, first.get(CLEAN) ?? 0, second.get(OVER) ?? 0];
  // Step 1 made again leaves any of its items, not always the drawn one: a later try is counted as so much of one from there as it
  // costs beside it (a start over's cost less its own price is what the step costs from step 1's items, trueRestart.ts).
  const bin = m.nodes.find((n) => n.action === START_OVER);
  const later = bin ? (bin.expectedCost - (bin.actionCost ?? 0)) / start.expectedCost : 1;
  const tries = 1 / Math.max(1e-9, 1 - (over + onClean * overThen) * (later > 0 && Number.isFinite(later) ? later : 1));
  const times = (v: ReadonlyMap<string, number>, by: number): Map<string, number> => new Map([...v].map(([k, x]) => [k, x * by]));
  return [{ m, byKey, out, visits: times(first, tries), anew: 0 }, { m: clean, byKey: cleanBy, out: edgesFrom(clean), anew: 0, visits: times(second, tries * onClean) }];
}

/**
 * The plan as levels: one per number of wanted mods on the item, with what each move does there.
 *
 * `clean`: for a step drawn from where the step before it usually ends (SimpleApp `carryOver`), the same step from the
 * item step 1 is asked for. A start over makes step 1 again, which leaves it as it did the first time (`triesOf`): on an Acrid
 * Wand part 2's tries were counted from an item without junk, one part 1 never leaves (2026-12-30).
 *
 * `count`: how many wanted mods those are, a group once (cardWords.tsx `wantedCount`): an item holding both of "any 1 of" two
 * sat a level too far, on card 3.1 over "1 of 2 wanted mods" (2026-12-29).
 */
export function levelsOf(m: EngineMarkovResult, clean?: EngineMarkovResult, count: (present: EnginePolicyNode['present']) => number = (p) => p.length): Level[] {
  const start = m.nodes.find((n) => n.isStart);
  const goal = m.nodes.find((n) => n.isGoal);
  if (!start || !goal) return [];
  const plays = triesOf(m, start, clean);
  // The items that get a card (`withCleanItem`). A part that opens on an item a start over never makes again plays others then: a belt's
  // one card, a Bloodvial used 8 times, said "This step: 19 tries" (2026-12-29).
  const drawn = new Set(withCleanItem(m, clean).nodes.filter((n) => n.action && n.action !== START_OVER).map((n) => n.key));
  const restart = (n: EnginePolicyNode) => isStartOver(n) || n.action === START_OVER;
  const startHave = count(start.present);
  const top = count(goal.present);
  // A state holding every wanted mod but not yet finished (a Magic item waiting for its Regal) belongs to
  // the last level: its move is how that level ends.
  const levelOf = (n: EnginePolicyNode) => (n.isGoal ? top + 1 : Math.min(top, Math.max(startHave, count(n.present))));
  const shownAt = (n: EnginePolicyNode) => Math.min(top - 1, levelOf(n));
  const order = new Map(mainLine(m).steps.map((st, i) => [st.node.action ?? '', i]));

  type Acc = { times: number; up: number; stay: number; down: number; restart: number };
  const levels = new Map<number, { moves: Map<string, Acc>; spend: number; after: number; exits: Map<string, number>; typical: EnginePolicyNode; best: number }>();
  for (const { m: from, byKey, out, visits, anew } of plays) for (const n of from.nodes) {
    if (n.isGoal || !n.action || n.action === START_OVER) continue;
    const v = visits.get(n.key) ?? 0;
    if (v <= 0) continue;
    const k = shownAt(n);
    const raw = levelOf(n);
    const L = levels.get(k) ?? levels.set(k, { moves: new Map(), spend: 0, after: 0, exits: new Map(), typical: n, best: -1 }).get(k)!;
    if (v > L.best) { L.best = v; L.typical = n; }
    L.spend += v * (n.actionCost ?? 0);
    // A finish that takes a Flux pays for it past the move: what the state costs beyond its move and where that leads.
    if (m.flux) {
      const rest = (out.get(n.key) ?? []).reduce((x, e) => x + e.prob * (byKey.get(e.to)?.expectedCost ?? 0), 0);
      if ((out.get(n.key) ?? []).some((e) => byKey.get(e.to)?.isGoal)) L.spend += v * Math.max(0, n.expectedCost - (n.actionCost ?? 0) - rest);
    }
    const a = L.moves.get(n.action) ?? { times: 0, up: 0, stay: 0, down: 0, restart: 0 };
    a.times += v;
    if (!drawn.has(n.key)) L.after += v;
    for (const e of out.get(n.key) ?? []) {
      const to = byKey.get(e.to);
      if (!to) continue;
      const w = v * e.prob;
      // Starting over is paid for too: a new base, or every step before this one made again.
      if (to.action === START_OVER) L.spend += w * ((to.actionCost ?? 0) + anew);
      else if (to.isRestart === true) L.spend += w * anew;
      if (restart(to)) a.restart += w;
      else if (to.isGoal || levelOf(to) > raw) {
        a.up += w;
        for (const x of landings(n, to, e)) L.exits.set(modWords(x.text), (L.exits.get(modWords(x.text)) ?? 0) + w * x.share);
      } else if (levelOf(to) < raw) a.down += w;
      else a.stay += w;
    }
    L.moves.set(n.action, a);
  }
  return [...levels.entries()].sort(([a], [b]) => a - b).map(([k, L]) => {
    const moves = [...L.moves.entries()].map(([label, a]) => {
      const t = a.up + a.stay + a.down + a.restart || 1;
      return { label, use: actionWords(label), effect: effectOf(label), times: a.times, up: a.up / t, stay: a.stay / t, down: a.down / t, restart: a.restart / t };
    }).filter((x) => x.times >= 0.05)
      .sort((a, b) => (order.get(a.label) ?? 99) - (order.get(b.label) ?? 99) || b.times - a.times);
    const exits = [...L.exits.entries()].sort((a, b) => b[1] - a[1]);
    const total = exits.reduce((s, [, w]) => s + w, 0);
    return {
      have: k - startHave,
      holds: (n: EnginePolicyNode) => !n.isGoal && shownAt(n) === k,
      until: exits.filter(([, w], i) => i === 0 || w >= 0.2 * total).map(([t]) => t).slice(0, 3),
      spend: L.spend,
      moves,
      ...(L.after > 0 ? { after: L.after } : {}),
      typical: L.typical,
    };
  });
}

/** Whether the plan ever uses a Fracturing Orb: one that locks with a Forgemark alone needs no word on the orb. */
export const playsFracturingOrb = (m: EngineMarkovResult): boolean => m.nodes.some((n) => n.action?.startsWith('Fracturing Orb') === true);
