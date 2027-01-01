// WHAT A STEP CARD SAYS, WORKED OUT WITH NOTHING DRAWN. A card is one item of the solver's plan and the move the plan makes on it.
// `cardReader` reads one card: every result of the move, the item each leaves you holding, what changed on it, and where it leads
// (`Dest`). LevelLadder.tsx only draws what this says, so a test can read every card of a plan with no page (cardResults.test.ts).
import { inRow, phrase } from '../lib/gameText.ts';
import type { EnginePolicyNode, PolicyMod } from '../lib/engineTypes.ts';
import { changesBetween } from '../lib/policyPath.ts';
import { barsFor } from '../lib/rerollBars.ts';
import { isReforge, numberWord } from '../lib/stateWords.ts';
import { didNoWanted, didOfMods, goKey, landedTexts, landsOrLoses, removedTexts, rollWords, startsAnew, swappedSide, unlevelledDid, withOthers, type Did, type End, type Go } from './cardFacts.ts';
import { inWayOf, modsOf, ruinedAlike } from './cardRows.ts';
import { moveName, onOwnItem, partWords, wantedCount } from './cardWords.tsx';
import { asMade } from './essenceCarried.ts';
import { foldUseless, keptOf, ownWords, roomSide, type BoneEnd } from './fullBone.tsx';
import { levelNotes, lowRollNotes } from './junkLevels.ts';
import { junkLevelsOf } from './keyLevels.ts';
import { lockMoves, type Move } from './lockGroups.tsx';
import { blocksWanted, copiedBy, foldFinishes, inWayLine, isSpare, leftover, lowLine, namedOn, spareLine } from './lowRoll.ts';
import { changedLines, nameOf } from './lineChanges.ts';
import type { MiniLine } from './MiniCard.tsx';
import { keptAfter, NONE, pastedOn, type KeptRules } from './ownKept.ts';
import { isBloodforged } from './positions.ts';
import { alikeDrawn, perWanted, realIn, type FinishOf, type RealFinish } from './realFinish.ts';
import { lacking } from './resultNotes.tsx';
import { rowWords } from './rowWords.ts';
import { allowedWords, capOn, craftedJunkWords, lockedOn, type Caps, type ItemLook } from './StateStrip.tsx';
import { alikeWords, isCarved, isCrafted, isLocked, marksTurned, sameMod } from '../lib/itemMoves.ts';
import { landedAgain, markedAlike } from './twinNames.ts';
import { saysUnwanted, unwantedLine, type CrossedOut } from './unwantedWords.ts';
import type { WhyResult } from './why.ts';
import { isStartOver, MARK_LINE, marksOn, modWords, type WalkStep } from './words.ts';

export type Kind = 'done' | 'progress' | 'onward' | 'same' | 'setback' | 'restart';
const ORDER: Record<Kind, number> = { done: 0, progress: 1, onward: 2, same: 3, setback: 4, restart: 5 };

/** One result of a move: what happens to the item, its chance, and where it leaves you. */
export interface Result {
  readonly kind: Kind; readonly p: number;
  /** What the roll did, in the card's words, and as facts (cardFacts.ts). */
  readonly what: string; readonly did: Did;
  readonly go: Go;
  /** The item in your hands after this move, as the plan has it: what the result draws, and what its link opens a card for. */
  readonly item: EnginePolicyNode;
  /** The card in this level it leads to. */
  readonly toRow?: number | undefined;
  /** The card in another level it leads to ("2-4", card 2.4): the exact item, never just that level's first card. */
  readonly toSpot?: string | undefined;
  /**
   * A move the item needs before it reaches a card ("Orb of Annulment"), and the item that card is for. `far`: more moves follow that
   * one first: said, or the card's item looks as if a mod had vanished (2026-12-30).
   */
  readonly then?: { readonly use: string; readonly far: boolean; readonly node?: EnginePolicyNode | undefined } | undefined;
  /** The item a finish really leaves, and the Flux it still needs (realFinish.ts). */
  readonly fin?: RealFinish | undefined;
  /** Behind Hinekora's Lock: a result the orb is used on (`shown`), or one of the move made instead (`other`). */
  readonly by?: 'shown' | 'other' | undefined;
}

/** What the cards of one level are read with: the plan's own items, and how this page names and draws them. */
export interface LevelFacts {
  readonly goal: EnginePolicyNode | undefined; readonly finishOf: FinishOf | undefined;
  readonly look: ItemLook; readonly caps: Caps; readonly named: (w: readonly string[]) => string;
  /** The mods this level aims for. */
  readonly until: readonly string[];
  /** Another part follows this one, and its number. */
  readonly more: boolean; readonly nextPart: number;
  /** Fracture first's step 0: a finish goes on to the lock-in's cards. */
  readonly lockIn: boolean;
  /** What a start over makes again, in words, where it is more than a white base. */
  readonly redo: string | undefined;
  /** A start over goes to the plan's first card, not this part's. */
  readonly redoFromFirst: boolean;
  readonly rules: KeptRules; readonly unwanted: CrossedOut;
  readonly madeOn: (n: EnginePolicyNode) => MiniLine[]; readonly ownOn: (n: EnginePolicyNode) => ReadonlySet<string>;
  /** This level's place in the ladder, and a level's number on the page. */
  readonly li: number; readonly N: (i: number) => number;
  readonly levelOfStep: (n: number) => number; readonly spotOfStep: ReadonlyMap<number, string>;
  /** Which card of this level each step is on. */
  readonly rowOf: ReadonlyMap<number, number>; readonly byN: ReadonlyMap<number, WalkStep>;
  /** The side of every mod the plan names. */
  readonly sideOf: ReadonlyMap<string, 'prefix' | 'suffix'>;
  readonly twinOf: (n: EnginePolicyNode) => WalkStep | undefined;
  /** Does the card a result leads to say how low its junk sits? */
  readonly notesTo: (r: Pick<Result, 'toRow' | 'toSpot'>) => boolean;
  readonly plainLines: (n: EnginePolicyNode, levels?: boolean) => MiniLine[];
  /** The mods the solver can't tell apart, by their `MiniLine.id`. */
  readonly either: ReadonlyMap<string, EitherName>;
}

/** Mods the solver can't tell apart: each one's own words, and the words of them all. */
export interface EitherName { readonly ones: readonly string[]; readonly all: string }
export const eitherNames = (finishOf: FinishOf | undefined, look: ItemLook, named: LevelFacts['named']): ReadonlyMap<string, EitherName> =>
  new Map([...finishOf?.twins?.values() ?? []].map((both) => [classId(both), { ones: both.map((w) => look.wanted(w).join(', ')), all: named([both[0]!]) }] as const));
/** The `MiniLine.id` of every mod of such a class. */
const classId = (both: readonly string[]): string => `one of ${both.join('|')}`;

/** Where a result's link, and a click on its item, takes you. */
export type Dest =
  /** This part is finished: on to the lock-in's cards, to the next part, or to the finished item. */
  | { readonly k: 'lockIn' } | { readonly k: 'nextPart' } | { readonly k: 'finished' }
  /** A new white base with a plan of its own. */
  | { readonly k: 'newWhite' }
  /** The craft again, from the plan's first card (`first`) or this part's. */
  | { readonly k: 'startOver'; readonly first: boolean }
  | { readonly k: 'again' }
  | { readonly k: 'card'; readonly row: number } | { readonly k: 'spot'; readonly spot: string } | { readonly k: 'level'; readonly n: number };

export type CardReader = ReturnType<typeof cardReader>;

/** The item a result leaves, as the card draws it. */
export interface Drawn { readonly rarity: EnginePolicyNode['rarity']; readonly lines: MiniLine[]; readonly base?: string }

/** A mod by its text, with the numbers asked for where it is one of yours: as the item's lines name it, one only a finish holds too. */
const modNamed = (x: Pick<LevelFacts, 'named'>, t: string): string => x.named([modWords(t)]);
/** The mod the card's essence makes, where the plan plays more than one for the slot. */
function landedHere(x: Pick<LevelFacts, 'finishOf'>, was: EnginePolicyNode): readonly string[] | undefined {
  const sure = x.finishOf?.forces?.(was.key), w = sure === undefined ? undefined : modWords(sure);
  return w !== undefined && !was.present.some((y) => y.essence) && (x.finishOf?.essences?.get(w)?.length ?? 0) > 1 ? [w] : undefined;
}
/**
 * A mod a result landed or took off, by its text: an essence's by the mod the plan's essence makes (`FinishOf.essences`), as the item's
 * line names it. The solver keeps a group's essence mods as one, so an Essence of Thawing "landed Lightning Resistance" (2026-12-31).
 * A finish (`fin`) knows more, where the plan plays an essence for each: the one just used is certain (`forces`). On the way there the next
 * card can't say which it was, so neither is said.
 */
export const namedBetween = (x: Pick<LevelFacts, 'named' | 'look' | 'finishOf'>, was: EnginePolicyNode, r: Pick<Result, 'item' | 'fin'>) => (t: string): string => {
  const w = modWords(t), now = r.fin?.node ?? r.item, made = r.fin ? landedHere(x, was) ?? x.finishOf?.essences?.get(w) : x.finishOf?.essences?.get(w);
  const count = (n: EnginePolicyNode, essence: boolean): number => n.present.filter((y) => (y.essence === true) === essence && modWords(y.text) === w).length;
  return made && count(was, true) !== count(now, true) && count(was, false) === count(now, false) ? inRow(made.map((m) => inRow(x.look.wanted(m), ', ')), ' or ') : modNamed(x, t);
};
/** Only a Whittling move cares how low a junk mod sits. */
const saysLevel = (st: WalkStep): boolean => /Whittling/.test(st.label);

/** Every result of one state's move, once: what it does to the item and where it leaves you. */
function resultsOf(x: LevelFacts, st: WalkStep, ri: number): Result[] {
  const { finishOf, look, li, N, levelOfStep, spotOfStep, rowOf, byN, redo, more, lockIn, twinOf, notesTo } = x;
  const have = wantedCount(st.node.present, look);
  // One line per roll that READS the same: two rolls that look alike but lead on differently (the solver
  // tells apart things a player can't see) share a line, with the likelier one's destination.
  const out = new Map<string, Result & { best: number }>();
  // Two rolls also stay apart when the items they leave LOOK different (which wanted mods, which low rolls,
  // how much junk): an Annulment on a low Fire and a low Cold roll is 50% each, not one 100% line naming
  // one of them (2026-11-20).
  const looks = (n: EnginePolicyNode | undefined): string => (n ? `${modsOf(n.present)}|${modsOf(n.blocked)}|${n.junkPrefixes}:${n.junkSuffixes}:${inWayOf(n)}|${marksOn(n)}` : '');
  // Behind Hinekora's Lock each result is one move's or the other's, never one line for both (lockGroups.tsx).
  const locked = lockMoves(st) !== undefined;
  // What two rolls drawn as one did: the one that names a swap says it for both, but its side only where the other can't have swapped a mod
  // on the other side. On two junk prefixes and two junk suffixes 63 in 100 read "one suffix was swapped", prefixes among them (2026-12-31).
  const twoSided = st.node.junkPrefixes > 0 && st.node.junkSuffixes > 0;
  const swapOnly = (did: Did): boolean => did.changes.every((c) => c.on === 'swapped' && !c.bone);
  const bothDid = (a: Result, b: Pick<Result, 'what' | 'did'>): Pick<Result, 'what' | 'did'> => {
    if (twoSided && swapOnly(a.did) && swapOnly(b.did) && swappedSide(a.did) !== swappedSide(b.did)) {
      const did: Did = { changes: [{ on: 'swapped', as: 'junk', n: 1 }] };
      return { what: roll(did, a), did };
    }
    const { what, did } = a.did.changes.length === 0 ? b : a;
    return { what, did };
  };
  let by: Result['by'];
  const add = (kind: Kind, p: number, did: Did, go: Go, link: Pick<Result, 'item' | 'toRow' | 'toSpot' | 'then' | 'fin'>) => {
    // Rolls back onto this card that leave items looking the same are one result: "nothing you need" and a junk
    // suffix swapped for another junk suffix were two identical boxes side by side (2026-12-17); the line names the swap.
    const what = roll(did, link), again = kind === 'same' && go.k === 'again';
    // Where the card it leads to says how low the junk sits, two rolls that differ in it are two results: as one, the
    // likelier roll's level was said of both (a bone's 88% of junk suffixes, all "under modifier level 38", 2026-12-29).
    const low = notesTo(link) ? `${junkLevelsOf(link.then?.node ?? link.item)}#` : ruinedAlike(st.node, link.item) ? `${junkLevelsOf(link.item)}#` : '';
    const id = (by ?? '') + low + (again ? `again#${looks(link.item)}` : `${what}#${looks(link.item)}${link.fin ? `#${link.fin.key}|${link.fin.left ?? ''}` : ''}`);
    const g = out.get(id);
    if (!g) out.set(id, { kind, p, what, did, go, ...link, ...(by ? { by } : {}), best: p });
    else out.set(id, { ...g, p: g.p + p, ...(again ? bothDid(g, { what, did }) : {}), ...(p > g.best ? { kind, go, toRow: link.toRow, toSpot: link.toSpot, item: link.item, then: link.then, best: p } : {}) });
  };
  // The roll in plain words, with the numbers you asked for filled into any wanted mod it names. How low a junk mod sits changes
  // only a Whittling move (cardRows.ts), so elsewhere it is left unsaid: two rolls that differ in nothing else read, and count, as
  // one ("swapped for one under modifier level 37" and "… 81" were two lines leading to two cards of the same item, 2026-12-17).
  const roll = (did: Did, to: Pick<Result, 'item' | 'fin'>): string => rollWords(withOthers(did, look.anyTier && ((t) => look.anyTier!(modWords(t)))), namedBetween(x, st.node, to), saysLevel(st));
  for (const o of [{ chance: st.chance, did: st.did, after: st.after, node: st.nextNode, shown: st.nextShown }, ...st.otherwise]) {
    by = !locked ? undefined : o.shown ? 'shown' : 'other';
    // "Orb of Annulment, then go to step 6": the result needs one more move before it reaches a card. A card that draws the
    // same item stands in for the one it lacks. Its omens go with the move: "use Greater Exalted Orb" left out the Omen of
    // Sinistral Exaltation that move needs (2026-12-30).
    const twin = o.after.move !== undefined && o.node?.action ? twinOf(o.node) : undefined;
    const end: End = twin ? (twin.n === st.n ? { k: 'again' } : { k: 'step', n: twin.n }) : o.after.end;
    const move = twin || o.after.move === undefined ? undefined : moveName({ use: o.after.move }, look);
    const then = move === undefined ? undefined : { use: move, far: o.after.far === true };
    const { did } = o, item = o.node ?? st.node;
    if (end.k === 'done') {
      // Finished from any level: an Exalt with the Omen of Greater Exaltation adds two mods, so a level short of the
      // last can finish too. It read "on to goal 6" and opened a card one mod short of the item in hand (2026-12-10).
      // Behind the Lock both moves can finish it, and the plan's one arrow adds them up: the table tells them apart.
      const sides = !move && locked ? finishOf?.lock?.(st.node.key) : undefined;
      // The next part goes on with the junk too, and "for part 2" may be one of yours: there each item is a result of its own.
      // Part 0's roll may end on any three other mods, so an Annulment that takes a prefix or a suffix off finishes it either
      // way: one result said a prefix went, at the odds of both (2026-12-30).
      const takes = (f: RealFinish): boolean => f.node.junkPrefixes < st.node.junkPrefixes || f.node.junkSuffixes < st.node.junkSuffixes;
      const each = (fs: readonly RealFinish[]) => (more && !lockIn ? alikeDrawn(fs, look.later) : lockIn && fs.some(takes) ? alikeDrawn(fs) : perWanted(fs));
      const fins = move ? [] : sides ? [...each(sides.shown.fins).map((f) => ({ ...f, of: 'shown' as const, p: sides.shown.p })), ...each(sides.other.fins).map((f) => ({ ...f, of: 'other' as const, p: sides.other.p }))]
        : each(finishOf?.(st.node.key) ?? []).map((f) => ({ ...f, of: by, p: o.chance }));
      // One result per item it can finish as: what landed is read off that item, not off the plan's one finished item.
      for (const { of, p, ...fin } of fins) {
        by = of;
        const c = changesBetween(st.node, { ...fin.node, isGoal: false }, undefined, realIn(finishOf));
        add('done', p * fin.share, c.gained.length + c.lost.length > 0 ? didOfMods(c.gained, c.lost) : didNoWanted(did), { k: 'finished' }, { item, fin });
      }
      if (fins.length === 0) add('done', o.chance, did, { k: 'finished' }, { item, then });
      continue;
    }
    if (end.k === 'restart' && o.after.white) {
      // From a pasted item: the new base is the craft from scratch, a plan of its own (not this ladder's start).
      // A split's step 2 drawn from where step 1 really ends reads the same way (`isRestart`, SimpleApp `carryOver`),
      // but what it makes again is this very plan, from its first card. It said "its plan is the craft from A plain
      // white base above", with nothing to click (a scan of every card, 2026-12-29).
      // The roll's own words and the item it leaves: the card draws what you hold, then says to set it aside.
      add('restart', o.chance, did, { k: redo ? 'planStart' : 'newWhite' }, { item, then });
      continue;
    }
    // Only where the plan's own next instruction is to start over: a result that first takes a repair
    // move (`move`) and only may end in a new base says so as its move, never as "item lost".
    if (end.k === 'restart') {
      // On the first level the base is a cheap white one: missing is the normal price of a try, not a loss.
      // The roll's own words and the item it leaves, never a white base drawn in its place (a player's report,
      // 2026-12-10: an Exalt's likeliest result was drawn as "New white Daggerfoot Shoes, No mods").
      add(!redo && li === 0 ? 'same' : 'restart', o.chance, did, { k: redo ? 'redo' : 'newBase' }, { item, then });
      continue;
    }
    const to = end.k === 'step' ? byN.get(end.n) : end.k === 'again' ? st : undefined;
    if (!to) { add('same', o.chance, did, { k: 'again' }, { item }); continue; }
    const lv = levelOfStep(to.n);
    const r = rowOf.get(to.n);
    const kind: Kind = lv > li || wantedCount(to.node.present, look) > have ? 'progress'
      : lv < li || wantedCount(to.node.present, look) < have ? 'setback'
      : r !== undefined && r !== ri ? 'onward' : 'same';
    const go: Go = lv > li ? { k: 'level', n: N(lv), back: false } : lv < li && lv >= 0 ? { k: 'level', n: N(lv), back: true }
      : r === undefined || r === ri ? { k: 'again' } : { k: 'card', row: r };
    add(kind, o.chance, did, go, { toRow: lv === li ? r : undefined, toSpot: lv === li ? undefined : spotOfStep.get(to.n), item, then: then && { ...then, node: to.node } });
  }
  /** A roll's words and facts, how low the junk sits left unsaid. */
  const unlevelledRoll = (r: Result): Pick<Result, 'what' | 'did'> => { const did = unlevelledDid(r.did); return { what: roll(did, r), did }; };
  // With the Omen of Whittling two rolls can differ only in the level of the junk, and lead to one card all the same: one
  // result, its level left unsaid (two identical boxes, both to 3.4, 2026-12-29).
  const met = new Map<string, Result & { best: number }>();
  for (const g of out.values()) {
    // The item it leaves says what the roll did, however the words tell it; a finished one is drawn clean, so its words count.
    const n = g.item;
    const id = [!n.isGoal ? '' : roll(unlevelledDid(g.did), g), looks(n), goKey(g.go), g.toRow, g.toSpot, g.then?.use, g.fin?.key, g.fin?.left, g.by, ruinedAlike(st.node, n) ? junkLevelsOf(n) : ''].join('#');
    const was = met.get(id);
    const [top, rest] = was && g.best <= was.best ? [was, g] : [g, was];
    met.set(id, rest ? { ...top, p: top.p + rest.p, ...(top.what === rest.what ? {} : unlevelledRoll({ ...top, ...bothDid(top, rest) })) } : g);
  }
  return [...met.values()].map(({ best: _b, ...r }) => r).sort((a, b) => b.p - a.p || ORDER[a.kind] - ORDER[b.kind]);
}

/** Lines said outside a mini card, in the words the mini cards use ("Unwanted", not "Junk", on a craft of mods to avoid). */
export const shownWords = (x: Pick<LevelFacts, 'unwanted'>, lines: readonly MiniLine[]): MiniLine[] =>
  lines.map((l) => (saysUnwanted(x.unwanted, l.side) ? { ...l, t: unwantedLine(l.t), blocks: false } : l));
/** An item's lines, each mod still the pasted one (`kept`) with its real roll. */
export const onOwn = (x: Pick<LevelFacts, 'ownOn' | 'look' | 'named' | 'rules'>, n: EnginePolicyNode, lines: readonly MiniLine[], kept = x.ownOn(n)): MiniLine[] =>
  onOwnItem(lines, { present: n.present.filter((m) => kept.has(m.text) && pastedOn(n, m.text, x.rules).includes(m)) }, x.look, x.named);

/** One card, read: `lead` is the item it draws, `ri` its place in the level. */
export function cardReader(x: LevelFacts, lead: WalkStep, ri: number) {
  const { goal, finishOf, look, caps, named, until, nextPart, rules, madeOn, ownOn, sideOf, plainLines, either, notesTo } = x;
  const inWords = (lines: readonly MiniLine[]): MiniLine[] => shownWords(x, lines);
  const ownLines = (n: EnginePolicyNode, lines: readonly MiniLine[], kept = ownOn(n)): MiniLine[] => onOwn(x, n, lines, kept);
  /** A new white base with a plan of its own. */
  const onWhite = (r: Result): boolean => r.go.k === 'newWhite';
  /** The item is set aside and the craft begins again: on a new base, or with what this part starts from made anew. */
  const anew = (r: Result): boolean => r.kind === 'restart' || startsAnew(r.go);
  // What a later part's start over makes again is made in the parts before it: it leads to the plan's first card. It
  // led to this part's own first card, which wants an item the player no longer had (2026-12-29).
  // So does the first part's own, where the base it buys again has to be cleared first (ClearBought.tsx).
  const fromFirst = (r: Result): boolean => r.go.k === 'planStart' || x.redoFromFirst;
  const mine = madeOn(lead.node);
  const linesOf = (n: EnginePolicyNode, levels = true): MiniLine[] => asMade(plainLines(n, levels), mine);
  const landed = landedHere(x, lead.node)?.[0], anyOf = landed === undefined ? '' : inRow(finishOf!.essences!.get(landed)!.map((w) => look.wanted(w).join(', ')), ' or ');
  /** A finished item's lines, the mod of the essence just used by its own name. */
  const sureOf = (lines: MiniLine[]): MiniLine[] => (landed === undefined ? lines : lines.map((l) => (l.tier === 'essence' && nameOf(l) === anyOf ? { ...l, t: `${look.wanted(landed).join(', ')}${l.mark ?? ''}` } : l)));
  // Every result of the move is drawn, rarest last: the page shows one path at a time, so it has the room.
  // They are the card's first item's own: the outcomes always follow from the item on screen, even when the card also stands
  // for similar items. Worked out as the card is drawn: a Whittling plan has a thousand cards, and each click worked out all.
  const all = resultsOf(x, lead, ri).filter((r) => r.p > 0);
  const unfilled = goal ? lacking(goal, lead.node, finishOf?.slots?.(lead.node.key)) : [];
  /** The mods still missing that only a bone gives. */
  const boneOnly = [...new Set(unfilled.flatMap((g) => g.map((x) => modWords(x.text))).filter((x) => look.desecrated?.(x)))].map((x) => named([x]));
  // A wanted mod a bone gave can be no use to the plan: it holds the item's one place for a bone's mod, which another
  // one needs, so it comes off again. The card says what the solver does with it: junk, in one result with the junk.
  const { results: rs, counted } = foldUseless(foldFinishes(all, (n) => linesOf(n, false), roomSide(lead.label) !== undefined), lead.node, (n) => (goal && boneOnly.length > 0 ? lacking(goal, n, finishOf?.slots?.(n.key)).length : 0), unfilled.length);
  /**
   * What a result does to the count in the card's heading. The solver's items also name mods past it (a Cold Resistance a
   * Flux could turn, beside the Fire already on; a group's second mod): one more or less of those is no wanted mod won or lost.
   */
  const toneIn = (r: Result): Kind => {
    const to = r.then?.node ?? r.item;
    if (!goal || r.kind === 'done' || r.kind === 'restart' || to.isGoal || isStartOver(to)) return r.kind;
    const more = unfilled.length - lacking(goal, to, finishOf?.slots?.(to.key)).length;
    return more > 0 ? 'progress' : more < 0 ? 'setback' : r.kind === 'progress' || r.kind === 'setback' ? 'onward' : r.kind;
  };
  // A move's results add up to 1: "unlisted" is whatever the listed ones don't cover (rounding only).
  const unlisted = Math.max(0, 1 - rs.reduce((t, r) => t + r.p, 0));
  // The player's own item: the real roll of each mod still the pasted one, not the numbers asked for (ownKept.ts).
  const mineOn = ownOn(lead.node);
  const ownLeft = (r: Result): ReadonlySet<string> => (look.own ? keptAfter(mineOn, lead.node, r.fin?.node ?? r.item, by(r).label, rules) : NONE);
  const owned = (lines: readonly MiniLine[], r?: Result): MiniLine[] => {
    if (!look.own || mineOn.size === 0) return [...lines];
    const real = (kept: ReadonlySet<string>) => ownLines(lead.node, lines, kept);
    const was = real(mineOn), now = r ? real(ownLeft(r)) : was;
    return lines.map((l, i) => (l.removed ? was : now)[i]!);
  };
  /** A mod's words as the one line that stands for it and those it can't be told from ("Fire or Lightning"). */
  const eitherOf = (l: MiniLine): MiniLine => {
    const x = l.k === 'want' && l.id !== undefined ? either.get(l.id) : undefined;
    return x?.ones.includes(nameOf(l)) && x.all !== nameOf(l) ? { ...l, t: `${x.all}${l.mark ?? ''}` } : l;
  };
  /** A mod that came off, in the words the card draws it in. */
  const yours = (t: string): string => { const was = linesOf(lead.node, false); return ownWords(inWords(was.map(eitherOf)), inWords(owned(was).map(eitherOf)))(t); };
  /** The item before a bone, as its notes compare it with what each result leaves (`boneEnd`): both in the words the card draws. */
  const wasOn = (): MiniLine[] => inWords(linesOf(lead.node, false).map(eitherOf));
  /** The item a result leaves you with, drawn the same way as the item you started from. */
  // A Desecration's wanted mod is desecrated, though a finished item as the solver stores it no longer
  // says so (nothing after the finish depends on it): mark the wanted mod the move added.
  // Behind Hinekora's Lock a result is the orb's or the other move's: each is read by the move that makes it.
  const locks = lockMoves(lead);
  const by = (r: Result): Move => (!locks ? lead : r.by === 'shown' ? locks.orb : locks.other);
  const desecratesBy = (r: Result): boolean => /Desecrat/i.test(by(r).label);
  // On a full item the bone takes a random mod off first (fullBone.tsx).
  const roomBy = (r: Result) => roomSide(by(r).label);
  // Whether an item this row finishes holds a desecrated mod: the next part's plan differs if so.
  const spentBy = (r: Result): boolean => desecratesBy(r) || !!lead.node.desecratedTarget || !!lead.node.desecratedJunk;
  const before = linesOf(lead.node);
  // An Orb of Alchemy replaces every mod: none of the old ones is the same mod after it, however alike they read.
  const diffOf = (o: { readonly lines: MiniLine[] }, r: Result, did?: Did): MiniLine[] => {
    const alch = /^Alch/i.test(by(r).label), reforge = isReforge(by(r).label);
    const [was, now] = pairUp(linesOf(lead.node, false), o.lines, eitherOf);
    const lines = alch ? bySide([...now.map((l) => ({ ...l, added: true })), ...was.map((l) => ({ ...l, removed: true }))])
      : bySide(newAtLevel(changedLines(was, now, reforge), saysLevel(lead) ? did : undefined));
    if (!alch && !reforge && !lines.some((l) => l.added || l.removed)) {
      const swap = levelSwap(before, lines), to = r.item;
      // The two names the other way round, not a junk mod that landed at another level.
      const turned = marksTurned(lead.node, to);
      const again = /Chaos/i.test(by(r).use) && turned && !swap.some((l) => l.added) ? landedAgain(swap) : undefined;
      return again ? bySide(again) : swap;
    }
    // A finish holds every mod the part wants, so a low roll still on it blocks none: junk, as the next part's card says.
    return r.kind !== 'done' || r.then ? lines : lines.map((l) => leftover(l, true));
  };
  const outcome = (r: Result): { rarity: EnginePolicyNode['rarity']; lines: MiniLine[]; base?: string } => {
    const o = outcomeOf(r);
    return desecratesBy(r) && !o.lines.some((l) => l.desecrated)
      ? { ...o, lines: changedLines(before, o.lines).flatMap(({ added, ...l }) => (l.removed ? [] : added && l.k === 'want' ? { ...l, desecrated: true } : l)) }
      : o;
  };
  /** The item as a roll leaves it, read from the roll's words: the item before, plus what landed, minus what came off. */
  const rolled = (r: Result): { rarity: EnginePolicyNode['rarity']; lines: MiniLine[] } => {
      const lines = [...linesOf(lead.node, false)];
      const named1 = (m: string) => named([m]);
      const [landed, low, lost, lowLost] = [landedTexts(r.did, 'want'), landedTexts(r.did, 'low'), removedTexts(r.did, 'want'), removedTexts(r.did, 'low')].map((x) => x.map(modWords));
      for (const m of until) if (landed!.includes(m) || low!.includes(m)) lines.push({ t: low!.includes(m) ? lowLine(look, m, named) : named1(m), k: low!.includes(m) ? 'low' : 'want', side: sideOf.get(m) });
      for (const c of r.did.changes) {
        if (c.on !== 'lands' || !c.side) continue;
        const { side } = c, later = look.later === side;
        for (let k = 0; k < (c.n ?? 1); k++) lines.push({ t: later ? partWords(side, nextPart) : `Junk ${side}`, k: 'junk', side, ...(later ? { later: true } : {}) });
      }
      // A removal takes its line off the item.
      const drop = (pred: (l: MiniLine) => boolean) => { const i = lines.findIndex(pred); if (i >= 0) lines.splice(i, 1); };
      for (const c of r.did.changes) if (c.on === 'removed' && c.side) for (let k = 0; k < (c.n ?? 1); k++) drop((l) => l.k === 'junk' && l.side === c.side && (!c.bone || l.desecrated === true));
      for (const m of lost!) drop((l) => l.k === 'want' && nameOf(l) === named1(m));
      for (const m of lowLost!) drop((l) => l.t === lowLine(look, m, named));
      // A Chaos Orb takes a mod off as it adds one, and its words name only what landed: a side the roll
      // overfills lost one of its own mods to it. A low roll of the mod that landed is the one it replaced
      // (one mod per family); otherwise a junk mod, never a wanted one. It once drew 4 prefixes on a
      // 3-prefix item, and the "no slot left" reason read a slot count below zero and threw.
      // A bone on a full item does the same.
      if (/Chaos/i.test(by(r).use) || roomBy(r)) {
        for (const side of ['prefix', 'suffix'] as const) {
          const cap = capOn(caps, side, lead.node);
          if (lines.filter((l) => l.side === side).length <= cap) continue;
          const loose = (l: MiniLine) => l.side === side && (l.k === 'junk' || l.k === 'low') && !l.crafted;
          const lowOf = new Set(until.filter((m) => sideOf.get(m) === side && landed!.includes(m)).map((m) => lowLine(look, m, named)));
          const same = lines.findIndex((l) => loose(l) && l.k === 'low' && [...lowOf].some((t) => t === l.t));
          const junk = lines.findIndex((l) => loose(l) && l.k === 'junk');
          const i = same >= 0 ? same : junk >= 0 ? junk : lines.findIndex(loose);
          if (i >= 0) lines.splice(i, 1);
        }
      }
      return { rarity: lead.node.rarity === 'normal' ? 'magic' : lead.node.rarity === 'magic' && lines.length > 2 ? 'rare' : lead.node.rarity, lines: bySide(lines) };
  };
  /**
   * The wanted mods an item has a low roll of that this card's has not. By the names the cards give them: with the Fire of an
   * "any 2 of" group gone, the solver calls a low Lightning a low Fire, and the card said a Fire had landed low (2026-12-29).
   * An Orb of Alchemy keeps none of its mods, so whatever is low after one landed with it. So did a low roll that took the
   * place of the same one: a bone on a full item took a low Movement Speed off and landed another, and the start over gave
   * no reason (2026-12-30).
   */
  const lowLanded = (to: EnginePolicyNode, r: Result): PolicyMod[] => {
    const nameOf = (x: PolicyMod): string => `${x.type} ${named([modWords(x.text)])}`;
    const gone = diffOf(outcome(r), r).filter((l) => l.removed && l.k === 'low').map((l) => l.t);
    const had = /^Alch/i.test(by(r).label) ? [] : lead.node.blocked.filter((x) => {
      const i = gone.indexOf(lowLine(look, modWords(x.text), named, x.type));
      if (i >= 0) gone.splice(i, 1);
      return i < 0;
    }).map(nameOf);
    return to.blocked.filter((x) => { const i = had.indexOf(nameOf(x)); if (i >= 0) had.splice(i, 1); return i < 0; });
  };
  /**
   * Why a roll leaves the item stuck, when it is plain to see: it filled a side a wanted mod still needs. Said only
   * when this roll did that (it was said of sides that were full before it, 2026-12-29), and only of the slots left.
   * `held`: also of a side full before it.
   */
  const roomWhy = (r: Result, held = false): string => {
    const to = r.item;
    if (!goal || to.isGoal || isStartOver(to)) return '';
    // An Orb of Alchemy keeps none of the item's mods: a side it leaves full, it filled (an amulet's one prefix, 2026-12-30).
    const was = /^Alch/i.test(by(r).label) ? [] : linesOf(lead.node, false), now = outcome(r).lines;
    // A low roll of the mod itself is its own reason, said in its own words.
    const low = lowLanded(to, r);
    const lacks = lacking(goal, to, finishOf?.slots?.(to.key)).filter((g) => !g.some((x) => low.some((y) => sameMod(x, y))));
    // A Bloodvial puts its mod on in place of a junk suffix, never on an item with a fractured or a desecrated mod (`bloodmarkOutcomes`): it
    // needs no free slot, and a card said two mods had one slot left above "Next: Bloodvial of Sevira on a junk suffix" (2027-01-01).
    const vial = !to.desecratedJunk && !to.desecratedTarget && !now.some((l) => l.fractured) && now.some((l) => l.side === 'suffix' && l.k !== 'want');
    for (const side of ['prefix', 'suffix'] as const) {
      const used = (ls: readonly MiniLine[]) => ls.filter((l) => l.side === side).length;
      const want = lacks.filter((g) => g.every((x) => x.type === side) && !(vial && g.every((x) => x.id !== undefined && isBloodforged(x.id))));
      const cap = capOn(caps, side, to);
      const free = cap - used(now);
      if ((!held && used(now) <= used(was)) || free >= want.length) continue;
      // Named where it is one: with two missing it named the first, as if the other still fitted (2026-12-30).
      if (free <= 0 && want.length > 1) return `No ${side} slot left for ${numberWord(want.length)} mods. `;
      if (free <= 0) return `${phrase(`No ${side} slot left for {mod}.`, { mod: namedOn(want[0]!, look, named) })} `;
      // Some bases hold four or five of a side: "Only two slots left for three mods" was said of four with three free (2026-12-31).
      return `Only ${numberWord(free)} ${side} slot${free === 1 ? '' : 's'} left for ${numberWord(want.length)} mods. `;
    }
    return '';
  };
  const outcomeOf = (r: Result): { rarity: EnginePolicyNode['rarity']; lines: MiniLine[]; base?: string } => {
    // A roll that ruins the item is drawn as it lands, so the reader sees why it is given up; a plain
    // miss ("didn't hit it") is the new white base it sends you to.
    if (anew(r)) {
      // The item the roll leaves you holding, exactly as the solver has it; the card says to set it aside.
      // (A roll that lands straight on the white base itself has no other item to draw.)
      // One the plan tries one more orb on first is the same item: worked out from the roll's words it missed a mod this level
      // does not aim for by name, a group's other one, and was drawn with nothing new (2026-12-30).
      if (!isStartOver(r.item)) return { rarity: r.item.rarity, lines: linesOf(r.item, ruinedAlike(lead.node, r.item)) };
      if (landsOrLoses(r.did)) return rolled(r);
      return { rarity: 'normal', lines: [], base: `New white ${look.base}` };
    }
    // A result that needs one more move before its next item is drawn as it lands, before that move.
    // Whenever the solver's own next item is known, draw that: it is exactly what the roll leaves you holding.
    // A finished item as the solver stores it carries no junk (it only checks the wanted mods), so it is
    // drawn as the item before the move plus what the move added: the wanted mod it landed, or "Any mod".
    if (r.fin) return { rarity: r.fin.node.rarity, lines: sureOf(linesOf(r.fin.node, false)) };
    // A plan saved with no table at all: the item before, and what the roll is said to have done to it.
    if (r.item.isGoal && !r.then) return rolled(r);
    return { rarity: r.item.rarity, lines: linesOf(r.item, !r.then && notesTo(r)) };
  };
  // The state whose move finishes the part: this card's, or after a follow-up move ("then Orb of Annulment,
  // done") the item the roll left. The next part opens on the item it finishes as.
  const finishedFrom = (r: Result): string => (r.then ? r.item.key : lead.node.key);
  /** What is left to pay from a result: a finish first, one that needs a Flux after one that doesn't. */
  const leftOf = (r: Result): number => (r.kind === 'done' ? (r.fin?.flux ? -0.5 : -1) : (r.then?.node ?? r.item).expectedCost ?? Infinity);
  /** The reroll lines of a full item's bone, by the item it leaves (realFinish.ts `bars`). */
  const lines = /Omen of Abyssal Echoes/.test(lead.label + (lead.node.lockElse ?? '')) ? finishOf?.bars?.(lead.node.key) : undefined;
  /**
   * Whether the plan rerolls three offers of which this is the best (the Omen of Abyssal Echoes): it costs more to
   * finish from than the plan's line. Undefined with no line to read, or one on both sides of it.
   */
  const thrownBy = (r: Result): boolean | undefined => {
    if (finishOf?.recosted) return undefined;
    const to = r.item;
    const done = r.kind === 'done' && !r.then;
    const cost = done ? r.fin?.node.expectedCost ?? 0 : to.expectedCost;
    const at = lead.node.rerollAbove !== undefined ? barsFor(lead.node, done ? r.fin?.node ?? to : to) : lines?.get(done ? r.fin?.key ?? '' : to.key);
    if (cost === undefined || !at?.length) return undefined;
    const over = new Set(at.map((x) => cost > x));
    return over.size === 1 ? [...over][0] : undefined;
  };
  const boneEnd = (r: Result): BoneEnd => ({ lines: inWords(outcome(r).lines.map(eitherOf)), done: r.kind === 'done' && !r.then, left: leftOf(r), thrown: thrownBy(r), over: r.kind === 'restart' || onWhite(r) });
  /** The results of the same move. */
  const mates = (r: Result): Result[] => rs.filter((x) => x.by === r.by);
  const keeps = (r: WhyResult) => keptOf(wasOn(), boneEnd(r as Result));
  /** The wanted mod a result landed below its tier, or whose family it blocked. */
  const lowOn = (r: Result): { readonly words: string; readonly said: string; readonly side?: 'prefix' | 'suffix' } | undefined => {
    const to = r.item;
    if (!isStartOver(to)) {
      // Not a low roll of a mod the item holds, its essence's copy: "Fire Resistance landed below your tier" beside the Fire
      // Resistance asked for, when it was the Cold that went (2026-12-29). The line drawn says "blocks yours" by the same rule.
      const lacks = goal ? lacking(goal, to, finishOf?.slots?.(to.key)) : undefined;
      const x = lowLanded(to, r).find((y) => blocksWanted(y, lacks, look.families) || finishOf?.blocks?.(to.key, y) === true);
      return x && { words: modWords(x.text), said: namedOn([x], look, named), side: x.type };
    }
    const m = landedTexts(r.did, 'low').map(modWords).find((w) => until.includes(w));
    return m === undefined ? undefined : { words: m, said: named([m]) };
  };
  /** The roll in words where no item is drawn beside them (the recipe view). `shown`: the item's lines as the card marks them. */
  const rowSaid = (r: Result, shown: readonly MiniLine[]): string => rowWords(r.did, shown, { name: namedBetween(x, lead.node, r), look, cameOff: yours, levels: saysLevel(lead), nextPart });
  /** `rowSaid` of the item the result leaves, as the recipe says it: the map's words. */
  const said = (r: Result): string => { const o = outcome(r); return rowSaid(r, o.base ? o.lines : diffOf(o, r, r.did)); };
  /** Where the result's link, and a click anywhere on its item, takes you. */
  const dest = (r: Result): Dest | undefined => {
    if (r.kind === 'done') return { k: !x.more ? 'finished' : x.lockIn ? 'lockIn' : 'nextPart' };
    if (onWhite(r)) return { k: 'newWhite' };
    if (anew(r)) return { k: 'startOver', first: fromFirst(r) };
    if (r.toRow !== undefined && r.toRow !== ri) return { k: 'card', row: r.toRow };
    // The same item again: this card, played once more. A click here did nothing, as if the plan were stuck (2026-12-27).
    if (r.toRow === ri || r.go.k === 'again') return { k: 'again' };
    if (r.toSpot) return { k: 'spot', spot: r.toSpot };
    return r.go.k === 'level' ? { k: 'level', n: r.go.n } : undefined;
  };
  return {
    results: rs, counted, unfilled, boneOnly, unlisted, locks,
    linesOf, ownLines, inWords, owned, ownLeft, yours, eitherOf, wasOn, by, roomBy, spentBy, diffOf, outcome, toneIn, rowSaid, said,
    onWhite, anew, fromFirst, roomWhy, lowOn, finishedFrom, leftOf, thrownBy, boneEnd, mates, keeps, dest,
  };
}

/**
 * Two mods the solver can't tell apart are one line while one of them is on the item ("Fire or Lightning") and two by name
 * once both are. A roll that lands or takes the second read as three changes, so both items name them the first way there.
 */
const pairUp = (was: MiniLine[], now: MiniLine[], eitherOf: (l: MiniLine) => MiniLine): [MiniLine[], MiniLine[]] => {
  const asOne = (ls: readonly MiniLine[], id: string | undefined) => ls.some((l) => l.k === 'want' && l.id === id && eitherOf(l) === l);
  const as = (ls: MiniLine[], other: readonly MiniLine[]) => ls.map((l) => { const x = eitherOf(l); return x !== l && asOne(other, l.id) ? x : l; });
  return [as(was, now), as(now, was)];
};

/** Junk is told apart by its level on a Whittling card: NEW goes on the line at the level the roll landed it. */
const newAtLevel = (lines: MiniLine[], did: Did | undefined): MiniLine[] => {
  const m = did?.changes.find((c) => c.level)?.level;
  const i = m ? lines.findIndex((l) => l.added && l.k === 'junk') : -1;
  if (!m || i < 0) return lines;
  const says = (l: MiniLine): boolean => l.t.includes(m.under ? `under modifier level ${m.at}` : `modifier level ${m.at}+`);
  const j = says(lines[i]!) ? -1 : lines.findIndex((l) => !l.added && !l.desecrated && l.k === 'junk' && l.side === lines[i]!.side && says(l));
  return j < 0 ? lines : lines.map((l, k) => (k === j ? { ...l, added: true } : k === i ? { ...l, added: false } : l));
};

/**
 * On a Whittling card, a roll that swaps one junk mod for another at another level reads as the same mods: the line whose
 * level is new is NEW, and the one it took the place of is removed. Nothing was marked on it (2026-12-29).
 */
const levelSwap = (was: readonly MiniLine[], now: MiniLine[]): MiniLine[] => {
  // A mod left for the next part keeps its level beside its name (`note`).
  const words = (l: MiniLine): string => (l.note ? `${l.t} (${l.note})` : l.t);
  const left = [...was];
  const lines = now.map((l) => {
    const i = left.findIndex((x) => words(x) === words(l) && x.k === l.k && x.side === l.side && !x.desecrated === !l.desecrated);
    if (i < 0) return { ...l, added: true };
    left.splice(i, 1);
    return l;
  });
  const level = / \([^()]*modifier level[^()]*\)$/, gone = left[0], came = lines.filter((l) => l.added);
  if (left.length !== 1 || came.length !== 1 || !level.test(words(gone!)) || !level.test(words(came[0]!))) return now;
  const { note: _n, ...old } = gone!;
  return bySide([...lines, { ...old, t: old.t.replace(level, ''), removed: true }]);
};

/** Prefixes first, then suffixes, as the game lists them. */
export const bySide = (lines: MiniLine[]): MiniLine[] => [...lines].sort((a, b) => (a.side === b.side ? 0 : a.side === 'prefix' ? -1 : b.side === 'prefix' ? 1 : 0));

/** A mod's name with who put it there. */
const marked = (name: string, mark: MiniLine['mark']): Pick<MiniLine, 't' | 'mark'> => (mark === undefined ? { t: name } : { t: `${name}${mark}`, mark });
/** What a mod an essence, an Alloy or a liquid emotion put on says after its words. */
const madeBy = (look: ItemLook, x: PolicyMod): NonNullable<MiniLine['mark']> => (look.notEssence?.(modWords(x.text)) ? ' (crafted)' : ' (essence)');

/** What the cards call each mod of an item. */
export function namesReader(look: Pick<ItemLook, 'wanted' | 'bothSides'>, named: (w: readonly string[]) => string, finishOf: FinishOf | undefined) {
  const twins = finishOf?.twins;
  /** The mods the solver can't tell from this one, where the item doesn't hold them all: it says "Fire or Lightning". */
  const eitherIn = (n: EnginePolicyNode, x: PolicyMod): boolean => {
    const like = twins?.get(modWords(x.text));
    const all = like ? n.present.filter((y) => !y.essence && like.includes(modWords(y.text))) : [];
    return !!like && !(all.length >= like.length && markedAlike(n, all));
  };
  /** A mod's words. One the solver keeps as "Fire or Lightning" (realFinish.ts `twins`) is that, unless they are all here. */
  const nameIn = (n: EnginePolicyNode, x: PolicyMod): string => {
    // An essence's mod is certain: the one the plan's essence makes, never "Fire or Lightning" (`essences`).
    if (x.essence) return inRow(essenceWords(x).map((w) => inRow(look.wanted(w, x.type), ', ')), ' or ');
    const both = look.bothSides?.(modWords(x.text)) ? look.wanted(modWords(x.text), x.type).join(', ') : named([modWords(x.text)]);
    return twins?.has(modWords(x.text)) && !eitherIn(n, x) ? look.wanted(modWords(x.text)).join(', ') : both;
  };
  const essenceWords = (x: PolicyMod): readonly string[] => finishOf?.essences?.get(modWords(x.text)) ?? [modWords(x.text)];
  return { nameIn, eitherIn, essenceWords };
}

/** An item's mods as a player reads them: wanted mods by name, anything else as "Junk prefix" / "Junk suffix". */
export function linesReader(look: ItemLook, named: (w: readonly string[]) => string, nextPart: number, finishOf: FinishOf | undefined, goal?: EnginePolicyNode, keepsLow = false) {
  const twins = finishOf?.twins, { nameIn, eitherIn, essenceWords } = namesReader(look, named, finishOf);
  /**
   * Which mod it is: the solver's own (`PolicyMod.id`; by its words in a plan saved before it had one), where it keeps two as one either
   * of them, and an emotion's apart from the same mod rolled. A low roll is another mod than a good one, whatever takes its place.
   * An okay mod (okayMods.ts) stands for any of its side and the solver counts them, so its number says nothing: the bone's was mod 3 on
   * one item and mod 2 on the next, and a Chaos Orb was drawn taking two mods off and landing two (2026-12-31).
   */
  const idOf = (x: PolicyMod, low = false): string => {
    if (x.okay) return `okay ${x.type}`;
    const w = modWords(x.text), both = x.essence ? undefined : twins?.get(w);
    return `${low ? 'low ' : ''}${both ? classId(both) : x.id ?? (x.essence ? `made ${w}` : w)}`;
  };
  // `levels`: say where each junk mod sits against the Whittling line. Off only where the card stands for
  // several states the solver tells apart by junk level, or for an item drawn from another state's lines.
  /** The mod that a mod in the way is a second copy of (`copiedBy`), by name. */
  const copyName = (n: EnginePolicyNode, x: PolicyMod): string | undefined => { const of = copiedBy(n, x); return of && nameIn(n, of); };
  return (n: EnginePolicyNode, levels = true): MiniLine[] => { const lacks = n.blocked.length && goal ? lacking(goal, n, finishOf?.slots?.(n.key)) : undefined; return bySide([
    ...n.present.map((x): MiniLine => isSpare(n, x, look, essenceWords(x)) ? { id: idOf(x), t: spareLine(nameIn(n, x), n.present.some((y) => !y.essence && y.type === x.type && alikeWords(y.text, essenceWords(x)[0]!) && eitherIn(n, y))), k: 'junk', side: x.type, spare: nameIn(n, x),
      ...(isCarved(n, x) ? { desecrated: true } : {}), ...(isLocked(n, x) ? { fractured: true } : {}) } : ({ id: `${isCrafted(n, x) ? 'crafted ' : ''}${idOf(x)}`, ...marked(nameIn(n, x), isCrafted(n, x) ? ' (crafted)' : x.essence ? madeBy(look, x) : undefined), k: 'want' as const, side: x.type,
      // An essence's mod prints like the rolled one it may sit beside: tagged by where it came from, never by the
      // rolled mod's tier ("S1" on a Greater Essence's Cold Resistance beside a rolled tier 3 one, 2026-12-10).
      ...(x.essence ? { tier: 'essence' as const, ...(finishOf?.essences?.has(modWords(x.text)) ? { stands: look.wanted(modWords(x.text)).join(', ') } : {}) } : x.tier !== undefined ? { tier: look.tier?.(modWords(x.text), x.tier, x.type) ?? x.tier } : {}), ...(x.extra ? { extra: true } : {}),
      ...(isCarved(n, x) || look.desecrated?.(modWords(x.text)) ? { desecrated: true } : {}),
      ...(isLocked(n, x) || look.fractured?.(modWords(x.text), x.type) ? { fractured: true } : {}) })),
    // A Desecration can land a wanted mod below its tier: that low roll is the item's desecrated mod (green),
    // and the reason a plan reaches for the Omen of Light (a player's report, 2026-11-20).
    ...n.blocked.map((x, i) => ({ id: idOf(x, true), t: lowLine(look, modWords(x.text), named, x.type), k: 'low' as const, side: x.type, ...(!look.anyTier?.(modWords(x.text), x.type) && (blocksWanted(x, lacks, look.families) || finishOf?.blocks?.(n.key, x) === true) ? { blocks: true } : {}), ...(levels ? { note: lowRollNotes(n, look, keepsLow)[i] } : {}), ...(isCarved(n, x) ? { desecrated: true } : {}), ...(isLocked(n, x) ? { fractured: true } : {}) })),
    ...junkLines(n, 'prefix', levels ? levelNotes(n, 'prefix', look) : [], look.later === 'prefix' ? nextPart : 0, copyName, idOf, finishOf?.wayOf),
    ...junkLines(n, 'suffix', levels ? levelNotes(n, 'suffix', look) : [], look.later === 'suffix' ? nextPart : 0, copyName, idOf, finishOf?.wayOf),
    ...lockedOn(n, look),
    // A jewel's crafted mod from Potent Liquid Contempt: it takes a slot on its side and opens one on the other,
    // and it comes fractured (comesFractured.ts): nothing takes it off, so it is drawn locked.
    ...(n.allowedMod ? [{ t: allowedWords(n.allowedMod), k: 'junk' as const, side: n.allowedMod, crafted: true, fractured: true }] : []),
    // The Mark's side is not tracked (the bone's side is free either way), so it is drawn without one.
    ...(n.abyssMark ? [{ t: MARK_LINE, k: 'junk' as const, crafted: true }] : []),
    ...(n.craftedJunk ? [{ t: craftedJunkWords(n.craftedJunk), k: 'junk' as const, side: n.craftedJunk, crafted: true }] : []),
  ]); };
}

/** One side's junk lines: the mods in the way first, by name, then plain junk, each with its level note. */
function junkLines(n: EnginePolicyNode, side: 'prefix' | 'suffix', notes: readonly string[], later: number, copyName: (n: EnginePolicyNode, x: PolicyMod) => string | undefined, idOf: (x: PolicyMod) => string, wayOf?: FinishOf['wayOf']): MiniLine[] {
  // A split craft's first step aims for one side only: a mod on the other side may be one you want, and the next
  // step works on that side. Calling it junk read as if a fire resistance you asked for were thrown away (2026-12-09).
  const word = later ? partWords(side, later) : side === 'prefix' ? 'Junk prefix' : 'Junk suffix';
  const inWay = (n.obstacles ?? []).filter((x) => x.type === side);
  const obstacles = inWay.length;
  // A Fracturing Orb can lock a mod in the way too: the solver names that one, where plain junk is only a side.
  const locked = (i: number): boolean => { const x = inWay[i]; return x !== undefined && isLocked(n, x); };
  const all = obstacles + (side === 'prefix' ? n.junkPrefixes : n.junkSuffixes);
  const facts = inWay.map((x) => wayOf?.(n.key, x));
  // The bone's junk is the one in the way where the plan says so, else the last plain one.
  const bones = facts.findIndex((f) => f?.carved), carved = bones >= 0 ? bones : all - 1;
  return Array.from({ length: all }, (_, i) => {
    // A fractured junk mod never leaves, so no note on where Whittling puts it.
    const note = i >= obstacles && !(n.fracturedJunk === side && i === obstacles) ? notes[i - obstacles] : undefined;
    const copy = i < obstacles ? copyName(n, inWay[i]!) : undefined, way = i < obstacles && copy === undefined ? inWay[i]! : undefined;
    return {
      t: copy !== undefined ? spareLine(copy) : way ? inWayLine(way.text) : note && !later ? `${word} (${note})` : word, k: 'junk' as const, side,
      ...(i < obstacles ? { id: idOf(copy !== undefined && inWay[i]!.id === undefined ? { ...inWay[i]!, essence: true } : inWay[i]!) } : {}), ...(copy !== undefined ? { spare: copy } : {}), ...(way ? { inWay: true, ...(facts[i]?.blocks ? { blocks: true } : {}) } : {}),
      ...(later && i >= obstacles ? { later: true } : {}), ...(note && later ? { note } : {}),
      ...(n.desecratedJunk === side && i === carved ? { desecrated: true } : {}),
      ...((n.fracturedJunk === side && i === obstacles) || locked(i) ? { fractured: true } : {}),
    };
  });
}
