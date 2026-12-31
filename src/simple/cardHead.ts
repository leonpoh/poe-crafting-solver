// A CARD'S HEADING: how many of the wanted mods its item holds, and what its move is for. Read from what the move's results land and from
// the slots the item still lacks (realFinish.ts `slots`), so a heading never names a mod the move can't put on.
import type { EnginePolicyNode } from '../lib/engineTypes.ts';
import { inRow, phrase } from '../lib/gameText.ts';
import { isCopy, movedMods } from '../lib/itemMoves.ts';
import type { LevelFacts } from './cardResults.ts';
import type { CardRow } from './cardRows.ts';
import { wantedCount } from './cardWords.tsx';
import { foldUseless } from './fullBone.tsx';
import { boneLine } from './keyLevels.ts';
import { aimWords, fillsSide } from './lowRoll.ts';
import { realIn, type FinishOf } from './realFinish.ts';
import { aimsOf, lacking } from './resultNotes.tsx';
import { finishTitle, type PartName } from './why.ts';
import { aimsIn, effectOf, isStartOver, modWords, type WalkStep } from './words.ts';

export interface CardHead {
  readonly heading: string;
  /** The wanted mods its item holds. */
  readonly has: number;
  /** Per wanted slot nothing fills yet, the mods that would. Undefined for a level, and where the plan has no finished item. */
  readonly lacks: ReturnType<typeof lacking> | undefined;
  /** The mods the level aims for, less those on the item it opens with. */
  readonly wantNow: readonly string[];
}

/**
 * The wanted mods the results of these cards' move add, each with how often. A finish is read off the items it really leaves: the
 * plan draws them all as one, so an orb that finishes on a Cold or a Lightning Resistance aimed for Cold alone (2026-12-29).
 * A bone's result the card counts as junk (`foldUseless`; `lacks`: how many an item has left) lands none: "Aims for Cold" stood over
 * "100% Junk prefix" (2026-12-31).
 */
function landsOf(states: readonly WalkStep[], finishOf: FinishOf | undefined, lacks: (n: EnginePolicyNode) => number): Map<string, number> {
  const lands = new Map<string, number>();
  for (const st of states) {
    const fins = finishOf?.(st.node.key) ?? [];
    const outs = [{ node: st.nextNode, chance: st.chance }, ...st.otherwise];
    const folded = new Set(!/^Desecrat/i.test(st.label) ? [] : foldUseless(outs.flatMap(({ node, chance }) => (node && !isStartOver(node) ? [{ p: chance, kind: node.isGoal ? 'done' : '', item: node }] : [])), st.node, lacks, lacks(st.node)).counted.map((r) => r.item));
    const ends = outs.filter((o) => !o.node || !folded.has(o.node)).flatMap((o) => (o.node?.isGoal && fins.length ? fins.map((f) => ({ node: f.node, chance: o.chance * f.share })) : [o]));
    // A resistance that counts for nothing there (`extra`) is no wanted mod landed: over a low Cold Resistance, which no Exalted Orb
    // can put right, a card said it aims for Cold.
    for (const { node: n, chance } of ends) if (n && !isStartOver(n)) {
      const on = movedMods(st.node, n).landed.flatMap((x) => (x.part === 'want' && !x.mod.extra && !isCopy(x.mod, st.node, n, realIn(finishOf)) ? [modWords(x.mod.text)] : []));
      for (const text of new Set(on)) lands.set(text, (lands.get(text) ?? 0) + chance);
    }
  }
  return lands;
}

/**
 * A bone played for junk: the side of the low-level junk mod it aims to leave for the Omen of Whittling to take next, where that is
 * cheaper to go on from than any wanted mod it could show. Its card said it aims for a Physical Damage that comes up 1 time in 21,934,
 * and its pick list put three junk mods before it (the maintainer's call on the words, 2026-12-31).
 */
function forWhittling(st: WalkStep): 'prefix' | 'suffix' | 'mod' | undefined {
  if (!/^Desecrat/i.test(st.label)) return undefined;
  const outs = [st.nextNode, ...st.otherwise.map((o) => o.node)].flatMap((n) => (n && !isStartOver(n) ? [n] : []));
  const low = outs.filter((n) => /Whittling/.test(n.action ?? '') && (boneLine(n) ?? -1) >= 0);
  const wanted = outs.filter((n) => n.isGoal || movedMods(st.node, n).landed.some((x) => x.part === 'want' && !x.mod.extra));
  const least = (ns: readonly EnginePolicyNode[]): number => Math.min(...ns.map((n) => (n.isGoal ? 0 : n.expectedCost)));
  if (low.length === 0 || least(low) >= least(wanted)) return undefined;
  const sides = new Set(low.map((n) => n.desecratedJunk));
  return sides.size === 1 ? [...sides][0] : 'mod';
}

/** `row`: the card, or undefined for the level's own heading. `entry`: the item the level opens with, which holds `held`. */
export function headOf(x: LevelFacts, total: number, entry: EnginePolicyNode | undefined, held: number, row?: CardRow): CardHead {
  const { goal, finishOf, look, named, until, more, lockIn, nextPart } = x;
  const lacksOn = (n: EnginePolicyNode | undefined) => (n && goal ? lacking(goal, n, finishOf?.slots?.(n.key)) : undefined);
  const wantNow = aimsIn(until, entry?.present, look.slotOf);
  const wantHeld = Math.min(total, entry ? wantedCount(entry.present, look) : held);
  /** This part's number, where another part follows: its cards finish that part, not the item. The roll before a Fracturing Orb finishes neither. */
  const ofPart: PartName | undefined = !more ? undefined : lockIn ? 'roll' : nextPart - 1;
  const finishing = finishTitle(ofPart);
  if (!row) {
    // A level's own title goes by the item it opens with. Of two mods with the same words one may be on it already.
    const open = lacksOn(entry);
    const goals = wantNow.length ? wantNow : (open ?? []).flat().map((y) => modWords(y.text)).filter((w) => look.bothSides?.(w));
    return { heading: goals.length ? phrase('Aims for {mods}', { mods: aimWords(goals, open, look, named) }) : finishing, has: wantHeld, lacks: undefined, wantNow };
  }
  // One card on screen: its heading is about its own item. The level's was drawn over every card of it, so a card holding
  // the Cold Resistance the level aims for said it aims for Cold, and "4 of 5" over an item with three (2026-12-29).
  const lead = row.states[0]!, at = lead.node, lacks = lacksOn(at);
  const has = lacks ? total - lacks.length : wantHeld;
  const wants = lacks ? aimsOf(lacks, has < wantHeld ? [] : aimsIn(until, at.present, look.slotOf)) : wantNow;
  const said = (heading: string): CardHead => ({ heading, has, lacks, wantNow });
  // An essence makes one certain mod: that one, not the group's other mods.
  const forced = finishOf?.forces?.(at.key);
  if (forced !== undefined && lacks?.some((g) => g.length > 1 && g.some((y) => modWords(y.text) === forced))) return said(phrase('Aims for {mods}', { mods: inRow(look.wanted(forced), ', ') }));
  const junk = forWhittling(lead);
  if (junk) return said(`Aims for a low-level junk ${junk}, for Whittling to remove`);
  // Only what this card's move can land: a bone on the suffixes once said it aims for a prefix. A move that lands none of
  // them (an Annulment) makes room for one, so it keeps the list.
  const lands = landsOf(row.states, finishOf, (n) => lacksOn(n)?.length ?? 0);
  // And a mod it lacks that this move lands at least as often as those: an Exalted Orb on full suffixes said it aims for a
  // resistance, and could only add the Life the item had lost; one that lands an okay prefix 60% of the time and Movement
  // Speed 17% said it aims for Movement Speed (2026-12-29).
  const hits = wants.filter((y) => lands.has(y));
  const often = Math.max(0, ...hits.map((y) => lands.get(y)!));
  const missed = lacks ? aimsOf(lacks, []).filter((y) => !hits.includes(y) && (lands.get(y) ?? 0) > 0 && lands.get(y)! >= often) : [];
  if (hits.length || missed.length) return said(phrase('Aims for {mods}', { mods: aimWords([...missed, ...hits], lacks, look, named) }));
  // One more of a group that has its mod already is none it lacks: with Fire Resistance held from "Fire or Cold", an Exalted Orb over a low Life could
  // land Cold and never Life, and said it aims for Life (2026-12-30).
  const none = [...lands.keys()].every((y) => { const s = look.slotOf?.(y); return s !== undefined && !lacks?.flat().some((l) => look.slotOf?.(modWords(l.text))?.slot === s.slot); });
  const whole = lead.chance + lead.otherwise.reduce((a, o) => a + o.chance, 0) > 1 - 1e-9;
  const fills = lacks && fillsSide(lead.label, at, [lead.nextNode, ...lead.otherwise.map((o) => o.node)], lacks, (none || /^Chaos/i.test(lead.label)) && whole);
  if (fills) return said(fills !== 'either' ? `Fill ${fills} slots` : /^Desecrat/i.test(lead.label) ? 'Adds a random mod' : effectOf(lead.label) ?? finishing);
  return said(wants.length ? phrase('Aims for {mods}', { mods: aimWords(wants, lacks, look, named) }) : finishing);
}
