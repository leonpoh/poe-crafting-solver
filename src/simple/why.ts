// The words behind "why": what a step card's move, and each of its results, says when the player rests the
// mouse on it or holds a finger on it. Every number here is the solver's own: a state's expected cost to
// finish (V), and the next best move's (`nextBest`, Q of the cheapest move of another kind). Pure, so the
// wording is tested without a page.
import { phrase } from '../lib/gameText.ts';
import type { EnginePolicyNode } from '../lib/engineTypes.ts';
import { landedTexts, removedTexts, touchesJunk, type Did } from './cardFacts.ts';

/**
 * What a card's costs lead to: the item, or the part of the craft it belongs to where another part follows (`part`, its number).
 * Each part is solved alone, so a part 1 card said "to finish: 0.46 div" on a bow that costs 2.4 (2026-12-29).
 */
export const toFinish = (part: PartName | undefined): string => (part === undefined ? 'to finish' : `to finish ${partName(part)}`);

/**
 * The part a card belongs to: its number, or `roll` for fracture first's part 0, whose cards end on an item for the Fracturing Orb.
 * They said "Finish the item" and "It finishes the item" of a craft with everything still to come (2026-12-30).
 */
export type PartName = number | 'roll';
const partName = (part: PartName | undefined): string => (part === undefined ? 'the item' : part === 'roll' ? 'the roll' : `part ${part}`);
/** The title of a card with nothing left to aim for. */
export const finishTitle = (part: PartName | undefined): string => `Finish ${partName(part)}`;

/** One explanation: a title, a few plain lines, and a small table of costs to finish (the plan's own first). */
export interface WhyText {
  readonly title: string;
  readonly lines: readonly string[];
  readonly rows: readonly { readonly label: string; readonly cost: string; readonly mine?: boolean }[];
}

/** A box's costs before they are written: a number, or words of its own ("finished"). */
type Row = Omit<WhyText['rows'][number], 'cost'> & { readonly cost: number | 'finished' };
/** The costs of one box, all in one unit: written one by one, a box read "From here: 0.2 ex. Before this move: 0.15 div" (2026-12-30). */
function written(rows: readonly Row[], money: (xs: readonly number[]) => readonly string[]): WhyText['rows'] {
  const said = money(rows.flatMap((x) => (x.cost === 'finished' ? [] : [x.cost])));
  let i = 0;
  return rows.map((x) => ({ ...x, cost: x.cost === 'finished' ? x.cost : said[i++]! }));
}

/**
 * Why the plan plays this move here: what it does, and what finishing costs with it against the next best
 * move. A plan saved before the solver recorded the next best move has none, so the comparison is left out
 * rather than guessed.
 */
export function moveWhy(o: {
  node: EnginePolicyNode; use: string; effect: string; money: (xs: readonly number[]) => readonly string[]; nextUse?: (label: string) => string; part?: PartName | undefined;
}): WhyText {
  const { node, money } = o;
  const rows: Row[] = [];
  if (Number.isFinite(node.expectedCost)) rows.push({ label: `This move, ${toFinish(o.part)}`, cost: node.expectedCost, mine: true });
  const nb = node.nextBest;
  if (nb && Number.isFinite(nb.expectedCost) && rows.length) {
    rows.push({ label: `Next best: ${o.nextUse ? o.nextUse(nb.action) : nb.action}`, cost: nb.expectedCost });
  }
  const lines = [o.effect ? `${o.effect}.` : ''].filter(Boolean);
  if (nb && rows.length === 2) {
    // Two costs that round to the same figure would read as a coin toss the plan called one way: say so.
    const close = nb.expectedCost - node.expectedCost <= 0.01 * node.expectedCost;
    lines.push(close
      ? 'The next best move costs about the same here; the plan takes this one because it is a little cheaper on average.'
      : `The plan picks the move that costs the least on average to finish ${partName(o.part)}.`);
  }
  return { title: `Why ${o.use}?`, lines, rows: written(rows, money) };
}

/** A result of a move as `chanceWhy` reads it (LevelLadder's `Result`). */
export interface WhyResult {
  readonly kind: 'done' | 'progress' | 'onward' | 'same' | 'setback' | 'restart';
  readonly p: number;
  readonly what: string;
  readonly did: Did;
  readonly item: EnginePolicyNode;
  readonly then?: { readonly use: string } | undefined;
}

/**
 * What a Desecration's result leaves you keeping, by name: "Keep +(31–35)% to Cold Resistance lands" and "Keep nothing you need"
 * were no sentences (2026-12-29).
 */
export const keptWords = (what: string): string => what
  .replace(/^nothing you need$/, 'an unwanted mod')
  .replace(/^unwanted (prefix|suffix) lands\b.*$/, 'an unwanted $1')
  .replace(/ lands?, but below your tier$/, ' below your tier')
  .replace(/ lands?$/, '');

/** Whether one of these mods is a wanted one on this item, not a resistance drawn as junk there (`extra`). */
const counts = (texts: readonly string[], on: EnginePolicyNode): boolean => texts.some((t) => !on.present.some((x) => x.text === t && x.extra));

/** What finishing costs from where a result leaves you, the follow-up move included; undefined when unknown. */
export function finishFrom(r: WhyResult): number | undefined {
  if (r.kind === 'done') return 0;
  const c = r.item.expectedCost;
  return c !== undefined && Number.isFinite(c) ? c : undefined;
}

/**
 * What a result's chance means, and why the plan goes where it goes from it. On a Desecration (`keeps`) the
 * chance is of what you KEEP by the plan's rule, never of what is offered, and the other things you could
 * keep are priced beside it so the rule shows its reason.
 */
export function chanceWhy(o: {
  r: WhyResult; pct: string; keeps: boolean; lead: EnginePolicyNode; others: readonly WhyResult[];
  /** Costs read side by side, all in one unit (money.ts `moneyTogether`). */
  money: (xs: readonly number[]) => readonly string[]; why?: string;
  /** What it does to the count of wanted mods on the card, where that is not `r.kind`. */
  kind?: WhyResult['kind'];
  /** On a Desecration: the mod kept with a result, as the pick list names it (fullBone.tsx `keptOf`); undefined where it says none. */
  keep?: (x: WhyResult) => string | undefined;
  /** The part of the craft this card belongs to, where another part follows. */
  part?: PartName | undefined;
}): WhyText {
  const { r, money } = o;
  const kind = o.kind ?? r.kind;
  const lines: string[] = [];
  lines.push(o.keeps
    ? 'The chance you end up keeping this when you desecrate here, not the chance it is offered.'
    : 'The chance of this result each time you use this move.');
  if (/^1 in /.test(o.pct)) lines.push(`About 1 use in ${o.pct.replace(/^1 in /, '')} ends this way. Don’t plan on it.`);
  if (kind === 'done') lines.push(`It finishes ${partName(o.part)}.`);
  // Beside a low roll of the resistance asked for, the one a Flux would turn counts for nothing: it is still on the item (2026-12-30).
  else if (kind === 'progress') lines.push(removedTexts(r.did, 'low').length > 0 && !counts(landedTexts(r.did, 'want'), r.item)
    ? 'The low roll is gone, so one of your mods counts now.' : 'It gives you a wanted mod, one more than before.');
  else if (kind === 'setback') lines.push(landedTexts(r.did, 'low').length > 0 && !counts(removedTexts(r.did, 'want'), o.lead)
    ? 'One of your mods no longer counts while the low roll that landed is on the item.' : 'It costs you a wanted mod, so you have to land it again.');
  else if (kind === 'restart') lines.push('The plan starts over from here.');
  if (o.why) lines.push(o.why);
  // Keeping desecrated junk: the Omen of Light takes it off for certain (`annulProbability`, light → 1) and the
  // item is free to be desecrated again (`hasDesecrated` gates every Desecration: one desecrated mod at a time).
  if (o.keeps && touchesJunk(r.did) && r.then && /Light/.test(r.then.use) && o.others.some((x) => x.kind === 'progress' || x.kind === 'done')) {
    lines.push('An Omen of Light removes desecrated junk for certain, and then the item can be desecrated again. A wanted mod kept here would hold the item’s one desecrated slot.');
  }
  const rows: Row[] = [];
  const here = finishFrom(r);
  if (r.kind !== 'done' && here !== undefined) {
    // Green marks the plan's choice, so only where there is a choice to compare: what a Desecration keeps.
    rows.push({ label: `From here, ${toFinish(o.part)}`, cost: here, ...(o.keeps ? { mine: true } : {}) });
    if (o.keeps) {
      const said = new Set([o.keep?.(r)]);
      for (const x of o.others) {
        const c = finishFrom(x);
        const what = o.keep ? o.keep(x) : keptWords(x.what);
        if (x === r || c === undefined || x.kind === 'restart' || what === undefined || said.has(what)) continue;
        said.add(what);
        rows.push({ label: x.kind === 'done' ? phrase('Keep {what}', { what }) : `Keep ${what}, ${toFinish(o.part)}`, cost: x.kind === 'done' ? 'finished' : c });
        if (rows.length >= 3) break;
      }
    }
    if (Number.isFinite(o.lead.expectedCost)) rows.push({ label: 'Before this move', cost: o.lead.expectedCost });
  }
  return { title: `What ${o.pct} means`, lines, rows: written(rows, money) };
}
