// AN ITEM'S ONE CRAFTED MODIFIER, ACROSS THE TWO STEPS OF A SPLIT CRAFT.
//
// An item holds one crafted modifier: an Essence's, a Perfect Essence's (Essence of the Abyss's Mark among
// them) or an Alloy's (`isEssenceMod`). A split craft is two solves that never see each other (parallel.ts),
// and step 1 asks each rolled mod "or its essence twin" (essenceTwins.ts), so it ends with an Essence's mod
// on the item most of the time: 88% of the time on Boots wanting Movement Speed and Life, every time on a Ring
// wanting two resistances (2026-11-25). Step 2 is solved from a Rare holding the ROLLED mods, crafted slot
// free, and it played a Perfect Essence or Essence of the Abyss on top: a plan the game refuses, priced as if
// it worked. One rule each way, decided before either step is solved:
//
//  - Step 2 names a crafted mod of its own: the finished item's crafted slot is that mod's, so step 1 gets no
//    twins. Nothing is lost, as an essence used in step 1 would have to come off again.
//  - Otherwise, where step 1 has twins, step 2 plays no Essence of the Abyss, whose Mark needs the crafted slot
//    free. That can price step 2 a little dear when step 1 ended on a rolled mod, never cheap: on the Ring the
//    two steps cost 512 + 2,671 ex this way, against 2,477 + 2,505 ex without twins (2026-11-25, shipped sheet).
import { modWords } from './words.ts';

/** The family Essence of the Abyss's Mark sits in (`ABYSS_MARK_FAMILY`, markovAbyss.ts). */
const MARK_FAMILY = 'EssenceAbyss';

/**
 * The words of the crafted mods no Essence makes: an Alloy's and, on a jewel, a liquid emotion's. The solver plays them as a Perfect
 * Essence, and the step cards said "(essence)" beside an Adaptive Alloy's mod (2026-12-29).
 */
export const notFromEssence = (mods: readonly { readonly id: string; readonly text: string; readonly source: string }[], emotions?: Readonly<Record<string, string>>): ReadonlySet<string> =>
  new Set(mods.filter((x) => x.source === 'alloy' || emotions?.[x.id] !== undefined).map((x) => modWords(x.text)));

/** Whether a mod is crafted: an Essence's, a Perfect Essence's or an Alloy's (`isEssenceMod`, engine sources). */
export const isCraftedSource = (source: string | undefined): boolean =>
  source === 'essence' || source === 'perfect_essence' || source === 'perfect' || source === 'alloy';

/**
 * The crafted mods fractured on an item, once they fill every crafted place it has: nothing takes them off, so nothing crafted
 * is ever added. The game still calls such a mod crafted ("Fractured Crafted Suffix Modifier"). Empty while a place can come free.
 */
export function craftedLocked(
  held: readonly { readonly modId: string; readonly fractured?: boolean | undefined }[], sourceOf: (modId: string) => string | undefined, places: number,
): string[] {
  const locked = held.filter((m) => m.fractured && isCraftedSource(sourceOf(m.modId))).map((m) => m.modId);
  return locked.length >= places ? locked : [];
}

/**
 * The exclusion keys (`currencyKey`, cost.ts) of every Essence of the Abyss this base takes: what a step whose
 * item may already hold its crafted modifier must not play.
 */
export function abyssMarkKeys(essencePool: readonly string[], modOf: (id: string) => { readonly family?: string; readonly source: string } | undefined): string[] {
  return essencePool.filter((id) => {
    const m = modOf(id);
    return m?.family === MARK_FAMILY && m.source === 'perfect_essence';
  }).map((id) => `essence:perfect:${id}`);
}

/** How the two steps share the crafted slot: whether step 1 asks for twins, and what step 2 may not play. */
export function splitCraftedSlot(o: {
  /** Step 2's targets: a crafted one among them keeps the slot for step 2. */
  readonly second: readonly { readonly modId: string }[];
  readonly sourceOf: (modId: string) => string | undefined;
  /** Whether step 1 would get any twin at all (`withTwins` adds a candidate). */
  readonly firstHasTwins: boolean;
  /** `abyssMarkKeys` for the base. */
  readonly markKeys: readonly string[];
}): { readonly twinsInStep1: boolean; readonly step2Excluded: readonly string[] } {
  if (o.second.some((t) => isCraftedSource(o.sourceOf(t.modId)))) return { twinsInStep1: false, step2Excluded: [] };
  return { twinsInStep1: true, step2Excluded: o.firstHasTwins ? [...o.markKeys] : [] };
}

/** What the steps of a split jewel craft do with its one crafted modifier (`emotionSlot`). */
export interface EmotionSlot {
  /** Exclusion keys for the first step: every liquid emotion, where the slot is kept for the second; Potent Liquid Contempt
   *  alone, where its mod would sit on a slot the second needs; else none. */
  readonly step1Excluded: readonly string[];
  /** The first step's mod the second starts with as the jewel's crafted one: no emotion then until it comes off. */
  readonly crafted?: string;
  /** Step 1 filled a third slot with Potent Liquid Contempt: step 2 starts with its "+1 allowed" mod on the other side. */
  readonly contempt?: true;
}

/** The exclusion keys of every liquid emotion a jewel takes (`pricesForBase` prices each by the mod it adds). */
export const emotionKeys = (base: { readonly emotions?: Readonly<Record<string, string>>; readonly contempt?: string } | undefined): string[] =>
  (base?.emotions ? [...Object.keys(base.emotions).map((id) => `essence:perfect:${id}`), ...(base.contempt === undefined ? [] : [`emotion:${base.contempt}`])] : []);

/**
 * A JEWEL'S LIQUID EMOTIONS, ACROSS THE SAME TWO STEPS.
 *
 * An emotion's mod is crafted too, and a jewel holds one at a time. Step 1 ends on one nearly every time (forcing a mod
 * costs a few exalts, rolling it hundreds), and step 2 was solved with the slot free, so it forced a second one: a Ruby
 * wanting Attack Damage and Warcry Speed read 931 ex for a plan the game refuses (2026-12-26). One step gets the slot:
 *
 *  - Step 2, where it can use an emotion and step 1 has a single mod to land, or where only an emotion gives one of
 *    step 2's mods. Step 1 then rolls its mod on fresh bases.
 *  - Otherwise step 1, and step 2 starts from a jewel whose crafted slot is taken. It can still take that mod off.
 *
 *  - A side with more mods than the jewel's own slots needs Potent Liquid Contempt, whose mod is the crafted one and
 *    never comes off: the step that makes that side has the slot.
 *  - For the same reason step 1 never plays it just to clear junk where step 2 needs every slot of its own side: an Emerald
 *    wanting two suffixes ended step 1 with one suffix slot left, and read 38 div for a craft nobody could finish (2026-12-29,
 *    the maintainer's call; 39 div without it).
 *
 * Which is cheaper was measured both ways on eighteen splits (docs/validation.md, 2026-12-26): one mod a side is about a
 * quarter cheaper with the slot kept, two mods on step 1's side up to a sixth dearer. Never a plan the game refuses.
 */
export function emotionSlot(o: {
  readonly base: { readonly emotions?: Readonly<Record<string, string>>; readonly contempt?: string } | undefined;
  /** Whether the sheet prices an emotion. */
  readonly priced: (emotion: string) => boolean;
  readonly sourceOf: (modId: string) => string | undefined;
  readonly first: readonly { readonly modId: string; readonly slot?: number | undefined }[];
  readonly second: readonly { readonly modId: string; readonly slot?: number | undefined }[];
  /** How many mods step 1 has to land (a group is as many as it needs). */
  readonly firstPositions: number;
  /** Whether a step's side asks for more mods than the jewel holds there. */
  readonly over?: { readonly first: boolean; readonly second: boolean };
  /** Whether step 2's side, once finished, fills every slot the jewel has there. */
  readonly secondFull?: boolean;
}): EmotionSlot {
  const can = (t: { readonly modId: string }): boolean => {
    const name = o.base?.emotions?.[t.modId];
    return name !== undefined && o.priced(name);
  };
  /** Only an emotion makes it, and nothing else in its group would do. */
  const only = (t: { readonly modId: string; readonly slot?: number | undefined }): boolean =>
    t.slot === undefined && can(t) && isCraftedSource(o.sourceOf(t.modId));
  if (o.base?.contempt !== undefined && o.over?.first) return { step1Excluded: [], contempt: true };
  if (o.over?.second) return { step1Excluded: emotionKeys(o.base) };
  const mine = o.first.find(only) ?? o.first.find(can);
  // Contempt's mod may land on step 2's side, and stays: step 1 must not play it where that side has no slot to spare.
  const noContempt = o.secondFull && o.base?.contempt !== undefined ? [`emotion:${o.base.contempt}`] : [];
  if (!mine) return { step1Excluded: noContempt };
  if (!only(mine) && (o.second.some(only) || (o.firstPositions === 1 && o.second.some(can)))) return { step1Excluded: emotionKeys(o.base) };
  return { step1Excluded: noContempt, crafted: mine.modId };
}
