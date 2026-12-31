// Which states of a level share one step card. Kept apart from LevelLadder.tsx so the step cards and the plan
// map (planMap.ts) fold the same states into the same cards and number them alike ("2.3" is the same card in both).
import type { EnginePolicyNode } from '../lib/engineTypes.ts';
import { START_OVER } from '../lib/stateWords.ts';
import { junkLevelsOf } from './keyLevels.ts';
import { copiedBy } from './lowRoll.ts';
import type { WalkStep } from './words.ts';

/** One step card: the states it stands for, the first of which it draws. */
export interface CardRow {
  readonly key: string; readonly states: WalkStep[];
  /** Another card draws the same item with another move, or a result of its own does: this one says how low its junk sits, which is what tells them apart. */
  readonly noted: boolean;
}

/**
 * The mods in the way on each side ("1+… Strength and Intelligence:0"). Drawn as junk on their side, and left out of the junk counts: by
 * their number alone an item with a junk prefix and one with a junk suffix shared a card (2026-12-27). Each is drawn by its name, or by
 * that of the mod on the item it is a second copy of: "second added Fire Damage" opened the card of a "second added Physical Damage" (2026-12-30).
 */
export const inWayOf = (n: EnginePolicyNode): string =>
  (['prefix', 'suffix'] as const).map((s) => {
    const on = (n.obstacles ?? []).filter((x) => x.type === s);
    return [on.length, ...on.map((x) => copiedBy(n, x)?.text ?? x.text).sort()].join('+');
  }).join(':');

/**
 * States that take the same move on items that look alike share one card, on the main route too: the route used to
 * give each of its states a card of its own, and walked through look-alikes the solver tells apart only by how low
 * the junk sits, so a plan listed the same item and orb again and again (the maintainer's report, 2026-12-17: five
 * Chaos Orb cards in a row, 1.4 to 1.8; the library's Extra arrow bow listed 2.5, 2.6, 2.7, 2.10 and 2.19 alike).
 * A result that lands on a look-alike of its own card now reads "again". Main-route states come first, so a card
 * the route reaches keeps its place in the order. Only items that look alike to a player share a card: same move, rarity, wanted mods and junk on each side.
 * How low the junk sits (`lowJunk`) is invisible on a card and changes nothing but a Whittling move's odds,
 * so it splits cards only for a Whittling move: otherwise one look-alike item drew a card per junk level
 * (a player's report, 2026-11-20: rows of identical cards with the same move and odds). The Mark of the Abyssal Lord
 * is drawn as a line of its own and leaves the junk counts, so it splits cards too (2026-12-13: an item with the Mark
 * folded with one without it and was drawn as the other). It splits them too where another card draws the same item with
 * another move: a Greater Exalted Orb on one and a Chaos Orb on the other, with nothing on either to say which was yours
 * (a scan of every card, 2026-12-29).
 * And where the results of the items one card stands for go on with different moves: the card draws one item's results, so a Regal
 * Orb's low roll led to the Omen of Whittling on a card whose usual item wants an Orb of Annulment there (`misleads`, 2026-12-30).
 */
export function cardRows(all: readonly WalkStep[]): CardRow[] {
  const steps = all.filter((st) => !st.late), late = all.filter((st) => st.late);
  const looks = steps.map(lookOf);
  const moves = new Map<string, Set<string>>();
  steps.forEach((st, i) => { const look = looks[i]!, of = moves.get(look); if (of) of.add(st.label); else moves.set(look, new Set([st.label])); });
  const ruined = new Set(steps.flatMap((st, i) => ([st.nextNode, ...st.otherwise.map((o) => o.node)].some((n) => ruinedAlike(st.node, n)) ? [looks[i]!] : [])));
  const alike = new Map<string, WalkStep[]>();
  steps.forEach((st, i) => { if (!st.node.lowJunk) return; const k = `${st.label}|${looks[i]!}`, of = alike.get(k); if (of) of.push(st); else alike.set(k, [st]); });
  const parted = new Set([...alike].filter(([, of]) => misleads(of)).map(([k]) => k));
  const rows: CardRow[] = [];
  const rowByKey = new Map<string, CardRow>();
  steps.forEach((st, i) => {
    const noted = moves.get(looks[i]!)!.size > 1 || ruined.has(looks[i]!) || parted.has(`${st.label}|${looks[i]!}`);
    const key = `m${st.label}|${looks[i]!}|${noted || /Whittling/.test(st.label) ? junkLevelsOf(st.node) : ''}`;
    const group = rowByKey.get(key);
    if (group) group.states.push(st); else { const row = { key, states: [st], noted }; rows.push(row); rowByKey.set(key, row); }
  });
  // The item a player most often holds there is the one drawn: its results are the ones that fit.
  for (const { states } of rows) {
    const usual = usualOf(states);
    if (usual > 0) states.unshift(...states.splice(usual, 1));
  }
  // Cards added past the cap (`Walk.add`) come after the others and change none of them: a number on screen, or in the path a
  // player walked, stays that card's.
  for (const st of late) {
    const look = lookOf(st), of = moves.get(look) ?? new Set<string>();
    moves.set(look, of.add(st.label));
    const noted = of.size > 1 || [st.nextNode, ...st.otherwise.map((o) => o.node)].some((n) => ruinedAlike(st.node, n));
    const key = `m${st.label}|${look}|${noted || /Whittling/.test(st.label) ? junkLevelsOf(st.node) : ''}`;
    const group = rowByKey.get(key);
    if (group) group.states.push(st); else { const row = { key, states: [st], noted }; rows.push(row); rowByKey.set(key, row); }
  }
  return rows;
}

/** Which of a card's states it draws: where the plan starts, else, on a plan with level lines, the one it visits most (the first of equals). */
const usualOf = (states: readonly WalkStep[]): number => {
  if (!states[0]!.node.lowJunk || states[0]!.node.isStart) return 0;
  const start = states.findIndex((s) => s.node.isStart);
  return start >= 0 ? start : states.reduce((best, s, i) => (s.node.visitRate > states[best]!.node.visitRate ? i : best), 0);
};

/** How often a card may name the wrong next move, of the times a player stands on it, before it says how low its junk sits. */
const MISLEADS = 0.01;

/**
 * Whether one card for these look-alikes would send a player on with the wrong move: how often a result of the item in hand goes on
 * with a move the drawn item's same result does not, by how often the plan visits each. Under the limit they stay one card: a card a
 * level nearly doubled the cards of a wand's plan (1,102 to 1,971) for rolls that come up once in thousands of tries.
 */
function misleads(states: readonly WalkStep[]): boolean {
  if (states.length < 2) return false;
  const results = (st: WalkStep): { node: EnginePolicyNode; chance: number }[] =>
    [{ node: st.nextNode, chance: st.chance }, ...st.otherwise].flatMap(({ node, chance }) => (node ? [{ node, chance }] : []));
  const goesOn = (n: EnginePolicyNode): string => `${n.isGoal ? '' : lookOf({ node: n })}#${n.isGoal ? 'done' : n.action ?? ''}`;
  const drawn = states[usualOf(states)]!;
  const known = new Set(results(drawn).map((r) => goesOn(r.node)));
  let off = 0, all = 0;
  for (const st of states) {
    const v = st.node.visitRate;
    all += v;
    for (const r of results(st)) if (!known.has(goesOn(r.node))) off += v * r.chance;
  }
  return off > MISLEADS * all;
}

/**
 * A result that sets the item aside though it looks like the item before the roll: only how low the junk sits changed. It says so,
 * or a 13% result read as nothing changed, "Start over", beside "use the same orb again" on the same item (2026-12-29).
 */
export const ruinedAlike = (from: EnginePolicyNode, to: EnginePolicyNode | undefined): boolean =>
  !!to && to.action === START_OVER && lookOf({ node: from }) === lookOf({ node: to }) && junkLevelsOf(from) !== junkLevelsOf(to);

/**
 * An item's wanted mods or low rolls, as one key. With their side: Rarity of Items found is a prefix and a suffix, and an amulet with
 * one shared a card and a result with the other (2026-12-29).
 */
export const modsOf = (xs: EnginePolicyNode['present']): string => xs.map((x) => `${x.type}:${x.text}${x.essence ? ' (essence)' : ''}`).sort().join(',');

/** An item as a card draws it, without how low its junk sits. */
const lookOf = ({ node: n }: Pick<WalkStep, 'node'>): string =>
  `${n.rarity}${n.abyssMark ? '|mark' : ''}|${modsOf(n.present)}|${modsOf(n.blocked)}|${n.junkPrefixes}:${n.junkSuffixes}:${inWayOf(n)}|${n.craftedTarget?.text ?? ''}|${n.allowedMod ?? ''}|${n.craftedJunk ?? ''}|${n.desecratedJunk ?? ''}|${n.desecratedTarget ?? ''}${n.desecratedSide ?? ''}|${n.fracturedJunk ?? ''}|${n.fracturedTarget ?? ''}${n.fracturedMade ? ' (essence)' : ''}${(n.fracturedAlso ?? []).map((x) => `+${x}`).join('')}`;

/**
 * The card for an item no card was made for, past the cap of `walkthrough`: one that draws the same item with the same move. The 847 cards
 * of a three-mod plan stand for 5,000 items, and a result that left one of the others said "Next, use Chaos Orb, then start over with
 * this item" though a card showed that very item (2026-12-30). None where the card says how low its junk sits and this item's sits elsewhere.
 */
export function twinFinder(rows: readonly CardRow[]): (n: EnginePolicyNode) => WalkStep | undefined {
  const at = new Map<string, CardRow[]>();
  for (const r of rows) {
    const k = `${r.states[0]!.label}|${lookOf(r.states[0]!)}`, of = at.get(k);
    if (of) of.push(r); else at.set(k, [r]);
  }
  return (n) => at.get(`${n.action ?? ''}|${lookOf({ node: n })}`)
    ?.find((r) => !(r.noted || /Whittling/.test(r.states[0]!.label)) || junkLevelsOf(r.states[0]!.node) === junkLevelsOf(n))?.states[0];
}
