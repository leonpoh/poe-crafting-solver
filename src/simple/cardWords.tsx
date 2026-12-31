// What a step card says beside its item: the move's short name, the catalysts' steps in doing order, what a roll that
// leaves you on the same card changed, and how many wanted mods the item holds. Split from LevelLadder.tsx, which is
// past the size files keep under.
import { inRow, phrase } from '../lib/gameText.ts';
import { nameOf } from './lineChanges.ts';
import type { EnginePolicyNode } from '../lib/engineTypes.ts';
import { OKAY_TEXT } from '../lib/okayMods.ts';
import { CATALYSING_OMEN_NAME, HINEKORA_LOCK, readCatalystPart } from '../lib/stateWords.ts';
import { removedTexts } from './cardFacts.ts';
import { lowLine } from './lowRoll.ts';
import type { MiniLine } from './MiniCard.tsx';
import type { ItemLook } from './StateStrip.tsx';
import { itemsOf, modWords, type WalkStep } from './words.ts';

/** The catalysts' part of a move's words (words.ts `actionWords`). */
const CATALYSTS_FIRST = / and (.+?s) first, to raise the quality to (\d+)%/;

/**
 * A move's name without the explanations in brackets: the icons and the tooltip carry those. Catalysts go on before the
 * orb, so they are named before it: "Flesh Catalysts to 20% quality, then Exalted Orb + Omen of Catalysing Exaltation".
 */
export function shortUse(use: string): string {
  const s = use.replace(/\s*\([^)]*\)/g, '').replace(/, with /g, ' + ').replace(/ and Omen of /g, ' + Omen of ');
  const c = CATALYSTS_FIRST.exec(s);
  return c ? `${c[1]} to ${c[2]}% quality, then ${s.replace(CATALYSTS_FIRST, '')}` : s;
}

type Lead = Pick<WalkStep, 'use'> & Partial<Pick<WalkStep, 'did' | 'otherwise'>> & { readonly node?: Pick<EnginePolicyNode, 'blocked'> };
type MoveLook = Pick<ItemLook, 'essence' | 'anyTier'> & Partial<Pick<ItemLook, 'wanted' | 'lowTwin'>>;
/** A mod's words as the cards draw them, one the solver can't tell from another included ("Fire or Lightning"). */
type Named = (words: readonly string[]) => string;

/** Where a Bloodvial or a Forgemark goes when it is on a low roll (stateWords.ts `forgemarkPlace`). */
const ON_LOW = 'on a mod below its tier';

/**
 * A move's words with the mod a Bloodvial or a Forgemark goes on named where the item has several it could be. The player picks the mod
 * at the bench, and beside a low Movement Speed and a low Cold Resistance "on a mod below its tier" left them to guess: only the
 * results' removed line told which (2026-12-30). Read off those results: a reforge takes no other mod off.
 * Where every tier of the wanted mod is good enough, it goes on another mod of its family, as the card's item says: never "a mod below its tier".
 */
export function markedUse(use: string, { node, did, otherwise }: Omit<Lead, 'use'>, look: MoveLook, named: Named = (w) => w.flatMap((x) => look.wanted?.(x) ?? [x]).join(', ')): string {
  const low = node?.blocked ?? [];
  if (!low.length || !use.includes(ON_LOW)) return use;
  if (low.every((x) => look.anyTier?.(modWords(x.text), x.type))) return use.replace(ON_LOW, 'on the mod that blocks yours');
  const off = new Set([did, ...(otherwise ?? []).map((o) => o.did)].flatMap((d) => (d ? removedTexts(d, 'low') : [])));
  const marked = low.filter((x) => off.has(x.text));
  if (low.length < 2 || marked.length !== 1) return use;
  const line = lowLine(look, modWords(marked[0]!.text), named, marked[0]!.type).replace(/^Junk: /, '');
  return use.replace(ON_LOW, `on the ${line.replace(/^a different mod /, 'mod ')}`);
}

/** The plan's next best move by name: the same Bloodvial or Forgemark goes on another of the low mods, and read as the move itself. */
export const nextBestName = (use: string, lead: Lead, look: MoveLook): string =>
  (use === lead.use && (lead.node?.blocked.length ?? 0) > 1 ? moveName({ use }, look).replace(ON_LOW, 'on another mod below its tier') : moveName({ use, ...(lead.node ? { node: lead.node } : {}) }, look));

/** A card's move by name, its Perfect Essence named as this craft's own, and the mod it goes on (`markedUse`). */
export const moveName = (lead: Lead, look: MoveLook, named?: Named): string =>
  markedUse(shortUse(lead.use).replace(/^Perfect Essence\b/, look.essence?.('Perfect Essence') ?? 'Perfect Essence'), lead, look, named);

/** The same on a link to a card: catalysts and orb alone, as that card lists the omens. */
export function nextName(lead: Lead & Pick<WalkStep, 'label'>, look: MoveLook, named?: Named): string {
  const c = catalystsOf(lead.label);
  return c ? `${c.catalyst}s, then ${c.orb}` : moveName(lead, look, named);
}

/** A catalysing Exalt's parts in the order you use them, or undefined for any other move. */
export function catalystsOf(label: string): { readonly catalyst: string; readonly quality: number; readonly omens: readonly string[]; readonly orb: string } | undefined {
  if (!label.includes(CATALYSING_OMEN_NAME)) return undefined;
  const c = label.split(' + ').map(readCatalystPart).find((x) => x !== undefined);
  if (!c) return undefined;
  const items = itemsOf(label);
  return { catalyst: c.name, quality: c.quality, omens: items.filter((x) => x.startsWith('Omen')), orb: items[0]! };
}

/** The catalysts, the omens, the orb: one line each, in doing order. It read as one long line with the first thing to do at its end. */
export function CatalystSteps({ catalyst, quality, omens, orb, lock = false }: {
  catalyst: string; quality: number; omens: readonly string[]; orb: string;
  /** Hinekora's Lock goes on after the catalysts: raising the quality changes the item, which would end it. */
  lock?: boolean;
}) {
  return (
    <ol className="fl-do">
      <li>{`Raise the quality to ${quality}% with ${catalyst}s`}</li>
      <li>{phrase('Turn on {omens}', { omens: inRow(omens, ' and ') })}</li>
      {lock && <li>{`Put ${HINEKORA_LOCK} on the item`}</li>}
      <li>{lock ? `Look at what the ${orb} would do` : `Use the ${orb}`}</li>
    </ol>
  );
}

/** A mod on the side another part of the craft works on: "Suffix, for part 2". */
export const partWords = (side: 'prefix' | 'suffix', part: number): string => `${side === 'prefix' ? 'Prefix' : 'Suffix'}, for part ${part}`;

/**
 * What a roll that leaves you on the same card did, so the click is not answered with "again" alone: a Chaos Orb that
 * swapped one junk mod for another looks like nothing happened. `changed`: the result's item draws a mod added or taken off.
 */
export function againSaid(side: 'prefix' | 'suffix' | undefined, label: string, changed: boolean): string {
  if (changed) return 'Your item changed, but the next move is the same.';
  if (side) return `One ${side} you don’t need was swapped for another.`;
  // The same item to the plan: a Chaos Orb always takes one mod off and puts one on.
  return /^Chaos/i.test(label) ? 'One mod was swapped for another, and nothing you still need landed.' : 'Nothing you still need landed.';
}

/** How many of the wanted mods an item holds, an "any 1 of" group counted once and never more than it needs; a resistance that counts for nothing here (`PolicyMod.extra`) is none. */
export function wantedCount(present: EnginePolicyNode['present'], look: Pick<ItemLook, 'slotOf'>): number {
  let n = 0;
  const groups = new Map<number, { have: number; need: number }>();
  for (const x of present) {
    if (x.extra) continue;
    // An okay Essence's own mod has its real name, and fills an okay place as the others do.
    const s = look.slotOf?.(x.okay ? OKAY_TEXT[x.type] : modWords(x.text));
    if (!s) { n++; continue; }
    const g = groups.get(s.slot) ?? { have: 0, need: s.need };
    g.have++;
    groups.set(s.slot, g);
  }
  for (const g of groups.values()) n += Math.min(g.have, g.need);
  return n;
}

type SlotTarget = { readonly modId: string; readonly slot?: number | undefined; readonly need?: number | undefined; readonly okay?: true | undefined };
/**
 * The shared places of a step's mods, by the words a card names them with, for `wantedCount`: "any 1 of" alternatives ("1 of 2 wanted
 * mods" for a ring holding both options), and the okay mods by the one name the plan gives them: three on a side with places for
 * two are two of the wanted ones, or a card was numbered 6.17 over "4 of 6 wanted mods" (2026-12-30). `all`: the whole craft's mods.
 */
export function countedSlots(targets: readonly SlotTarget[], all: readonly SlotTarget[], text: (id: string) => string, sideOf: (id: string) => 'prefix' | 'suffix' | undefined): Map<string, { slot: number; need: number; of: string[] }> {
  const slots = new Map<string, { slot: number; need: number; of: string[] }>();
  for (const t of targets) {
    if (t.slot === undefined) continue;
    const side = t.okay ? sideOf(t.modId) : undefined;
    slots.set(side ? OKAY_TEXT[side] : modWords(text(t.modId)), { slot: t.slot, need: t.need ?? 1, of: all.filter((x) => !x.okay && x.slot === t.slot).map((x) => modWords(text(x.modId))) });
  }
  return slots;
}

/** "+(60–79) to maximum Life" at that tier or better: "+60 or more to maximum Life". */
export const orMore = (t: string): string => t.replace(/\((\d+(?:\.\d+)?)–\d+(?:\.\d+)?\)(%?)/g, '$1$2 or more');

/**
 * The player's own item: each wanted mod it holds with the roll the paste shows, or "60 or more" where the paste does
 * not show it. Drawn with the numbers asked for, a +105 Life read as "+(60–79)", as if the paste were misread. A mod the
 * move added keeps its range.
 */
export function onOwnItem(lines: readonly MiniLine[], node: Pick<EnginePolicyNode, 'present'>, look: Pick<ItemLook, 'own'> & Partial<Pick<ItemLook, 'wanted'>>, named: (w: readonly string[]) => string): MiniLine[] {
  if (!look.own) return [...lines];
  const held = node.present.map((x) => ({ asked: named([modWords(x.text)]), alone: look.wanted?.(modWords(x.text), x.type).join(', '), own: look.own!(modWords(x.text), x.type), side: x.type, made: !!x.essence }));
  // Beside an Essence's copy of the mod, each line is the one made as it was.
  const other = (l: MiniLine, made: boolean): boolean => (l.tier === 'essence') !== made && lines.some((o) => o !== l && o.k === 'want' && o.side === l.side && nameOf(o) === nameOf(l) && (o.tier === 'essence') === made);
  // Two lines can read alike ("Fire or Lightning" twice, one of them green): each is one of the mods held.
  const used = new Set<(typeof held)[number]>();
  return lines.map((l) => {
    if (l.k !== 'want' || l.added) return l;
    // By its name alone where the card names it so: "Fire or Cold" is only said while one of the two is on the item.
    for (const h of [...held.filter((x) => !used.has(x)), ...used].filter((x) => (l.side === undefined || x.side === l.side) && !other(l, x.made))) for (const said of [h.asked, h.alone]) {
      if (said === undefined || nameOf(l) !== said) continue;
      used.add(h);
      const rest = l.mark ?? '';
      return h.own ? { ...l, t: `${h.own.t}${rest}`, own: true, ...(h.own.tier !== undefined ? { tier: h.own.tier } : {}) } : { ...l, t: `${orMore(said)}${rest}` };
    }
    return l;
  });
}
