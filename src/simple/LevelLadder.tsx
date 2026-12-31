// The plan as a ladder, top to bottom. A level is how many of the wanted mods the item holds. Inside a level,
// each sub-level (1.1, 1.2…) is one STEP CARD: the item as it is, the move to use on it, and what can happen,
// drawn on the card itself — one list of results with their chances and where each leaves you, and a thin
// strip along the card's edge as wide as each chance. A level's first card is the item the level before
// left you; the ladder ends on the finished item. States off the main route that take the same move fold
// into one card ("Same move for 16 similar items").
import { magicLimits } from '../../packages/engine/src/item.ts';
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import type { EnginePolicyNode } from '../lib/engineTypes.ts';
import type { Level, WalkStep } from './words.ts';
import { aimsIn, besideBone, chanceWords, effectOf, isStartOver, lockEffect, modWords, wrongLock } from './words.ts';
import { capOn, cardOf, cardOfLines, lockedOn, type Caps, type ItemLook } from './StateStrip.tsx';
import { ItemCard } from './ItemCard.tsx';
import { useI18n } from './I18n.tsx';
import { BuyButton, BuyPanel, useBuyAgain } from './BuyInstead.tsx';
import { UnwantedWords, saysUnwanted } from './unwantedWords.ts';
import { HINEKORA_LOCK } from '../lib/stateWords.ts';
import { boneNote, canCome, gainedOf, neverKept, boneResultWords, junkHere, rerollWhy, roomSide } from './fullBone.tsx';
import { LockGroup, canMeet, lockHeads, omensOff, type Move } from './lockGroups.tsx';
import { againSaid, CatalystSteps, catalystsOf, moveName, nextBestName, wantedCount } from './cardWords.tsx';
import { MiniCard, type MiniLine } from './MiniCard.tsx';
import { keepsLowRolls } from './keyLevels.ts';
import type { FractureChecks } from './useFracture.ts';
import { alikeIn, keptAfter, keptOn, neverLost, NONE, ownAt, ownInText, ownLook, walkKept, type Kept, type KeptRules, type OwnPath } from './ownKept.ts';
import { orbLostAfter, type FractureVerdict } from './fracture.ts';
import { jumpTo } from './jump.ts';
import { LateCard } from './LateCard.tsx';
import { Why, touchOnly } from './Why.tsx';
import { chanceWhy, finishTitle, moveWhy, toFinish, type PartName } from './why.ts';
import { actionWords } from './words.ts';
import { PLAN_GOTO, inOverlay, type LockPlace, type PlanGoto } from '../overlay/overlayEvents.ts';
import { OverlayStep, changedLines, toneOf } from '../overlay/OverlayStep.tsx';

import { bySide, cardReader, eitherNames, linesReader, onOwn, shownWords, type LevelFacts, type Result } from './cardResults.ts';
import type { CardRow as Row } from './cardRows.ts';
import { PART_ENTER, asNamed, asOkay, goalOf, holding, lessTwins, type PartEnter } from './partEnter.ts';
import { AND, type Junk } from './carry.ts';
import { landsLow, swappedSide, type After } from './cardFacts.ts';
import { ladderIndex, levelIndex } from './ladderIndex.ts';
import { tickKey, useRecipe, type RecipeLevel } from './recipeContext.ts';
import { LockInBand, lockCards, type LockItem } from './LockIn.tsx';
import { STEP, visitSteps } from './visitSteps.ts';
import type { FinishOf } from './realFinish.ts';
import { aimWords, fillsSide, lineWords, lowLine } from './lowRoll.ts';
import { aimsOf, keepNote, lacking } from './resultNotes.tsx';
import { asMade, essenceMods, lostOf, stillHolding } from './essenceCarried.ts';
import { ClearFirst, StartWhite, WholeKept } from './ladderContext.ts';

/** Inside the in-game overlay app the step card is drawn small (OverlayStep.tsx). */
const OVERLAY = inOverlay();

const WHY_TIP = 'poecs.whyTip.v1';

/** Up to how many cards the fold for other results names its count. */
const FIX_COUNT_SHOWN = 20;

/**
 * Which of a move's results a card draws at once, and which sit behind "Show more". Drawn: the three likeliest,
 * every result as likely as the third (an Annulment on four mods has four 25% results, and none of them is
 * "rarer"), every result of 5% or more, and every result that gets you a wanted mod, however rare. The rest are
 * one click away, each with its own next step. `results` is sorted likeliest first.
 */
export function splitResults<R extends { readonly p: number; readonly kind: string }>(results: readonly R[]): { shown: R[]; hidden: R[] } {
  const third = results[2]?.p ?? 0;
  const drawn = (r: R, i: number): boolean => i < 3 || r.p >= third - 1e-9 || r.p >= 0.05 || r.kind === 'done' || r.kind === 'progress';
  return { shown: results.filter(drawn), hidden: results.filter((r, i) => !drawn(r, i)) };
}

/** An item's slots at a glance: a box per prefix, a bar, a box per suffix. Filled blue for a mod you want,
 *  orange for one below its tier, grey for one you didn't ask for, empty for a free slot. The same picture
 *  sits on each card and on every result that leads to it, so a result can be matched to its card by eye. */
export function Shape({ node, caps, look }: { node: EnginePolicyNode; caps: Caps; look?: ItemLook | undefined }) {
  const side = (t: 'prefix' | 'suffix') => {
    const cells: string[] = [
      ...node.present.filter((x) => x.type === t).map(() => 'want'),
      ...node.blocked.filter((x) => x.type === t).map(() => 'low'),
      ...(node.obstacles ?? []).filter((x) => x.type === t).map(() => 'junk'),
      ...Array.from({ length: t === 'prefix' ? node.junkPrefixes : node.junkSuffixes }, () => 'junk'),
      ...(look ? lockedOn(node, look) : []).filter((x) => x.side === t).map((x) => x.k),
    ];
    while (cells.length < capOn(caps, t, node)) cells.push('empty');
    return cells;
  };
  const words = (cells: string[]) => `${cells.filter((c) => c === 'want').length} wanted, ${cells.filter((c) => c === 'junk' || c === 'low').length} other, ${cells.filter((c) => c === 'empty').length} free`;
  const pre = side('prefix'), suf = side('suffix');
  return (
    <span className="shape" role="img" aria-label={`Prefixes: ${words(pre)}. Suffixes: ${words(suf)}.`}>
      {pre.map((c, i) => <span key={`p${i}`} className={`shape-c shape-${c}`} />)}
      <span className="shape-bar" />
      {suf.map((c, i) => <span key={`s${i}`} className={`shape-c shape-${c}`} />)}
    </span>
  );
}

export function LevelLadder({ levels, steps, caps, look, icons, money, together = (xs) => xs.map(money), estimate, goal, idPrefix = 'lv', more = false, fracture, redo, tip: tipHere = true, stage = 0, plan = 0, finishOf, onNeed, notYours }: {
  /**
   * Said on the first card while it is not drawn from the item the player finished the part before with, and whether the plan
   * starts over with theirs: said only above the ladder, it was off the screen the jump scrolls to (2026-12-30).
   */
  notYours?: { readonly text: string; readonly over: boolean } | undefined;
  /** Asks for a card for each of these items of a plan past the cap (`Walk.add`): the ladder is drawn again with them. */
  onNeed?: ((keys: readonly string[]) => void) | undefined;
  /** The item each finishing move really leaves (realFinish.ts); absent, it is worked out from the plan's drawing. */
  finishOf?: FinishOf | undefined;
  /** Which part of the craft this ladder draws, and which of its plans: the in-game overlay moves it by these. */
  stage?: number;
  plan?: number;
  /** Show the "hover or hold to see why" tip here: only on a craft's first part, so a two-part craft shows it once. */
  tip?: boolean;
  /** "Fracture here?" verdicts by state key, from useFractureChecks. */
  fracture?: FractureChecks;
  /**
   * What starting over means on a step that does not start on a white base ("redo step 1"): its start over
   * makes the item it starts from again, at the price the step's cost counts. Absent: a new white base.
   */
  redo?: string | undefined;
  /** Another part of the craft follows this one: its end links on instead of saying the item is finished. */
  more?: boolean;
  levels: readonly Level[];
  /** A finished item, drawn at the bottom as the craft's end. */
  goal?: EnginePolicyNode;
  steps: readonly WalkStep[];
  idPrefix?: string;
  caps: Caps;
  look: ItemLook;
  icons: (label: string) => ReactNode;
  money: (exalts: number) => string;
  /** Costs read side by side, all in one unit (money.ts `moneyTogether`). */
  together?: (exalts: readonly number[]) => readonly string[];
  estimate: boolean;
}) {
  const unwanted = useContext(UnwantedWords);
  /** A mod as it reads with the numbers you asked for: "(75–89)% increased Spell Damage". */
  const named = (words: readonly string[]): string => [...new Set(words.flatMap((w) => finishOf?.twins?.get(w) ?? [w]).map((w) => look.wanted(w).join(', ')))].join(' or ');
  const { levelOfStep, spotOfStep, itemAt, stepAt, notedSpots, moveAt, twinOf, lastNo, lastRows } = ladderIndex(levels, steps, look, named);
  // What the cards and their numbers count: an "any 1 of" group once.
  const total = goal ? wantedCount(goal.present, look) : (levels.at(-1)?.have ?? 0) + 1;
  // The part this ladder draws, and the one after it, as their headings number them (stageSpec.ts `partOf`).
  const nextPart = look.nextPart ?? stage + 2;
  // One card at a time: the ladder opens on its first card, and a result clicked replaces the card with the one
  // it leads to. Every card visited is kept in order, once (`reach`), and Back and Forward walk that path;
  // a click on to a new card drops the cards ahead of it. The whole ladder, every card at once, is one button
  // away. A big craft has hundreds of cards, so only one is drawn until then.
  // Drawn as a recipe (RecipeLayout.tsx): every card at once, always.
  const recipe = useRecipe();
  const { moved } = recipe;
  const keptWhole = useContext(WholeKept);
  const [ownWhole, setOwnWhole] = useState(() => keptWhole?.get() ?? false);
  const setWhole = (v: boolean) => { keptWhole?.set(v); setOwnWhole(v); };
  const whole = recipe.on || ownWhole;
  // The "hover or hold to see why" tip shows until closed once.
  const [tip, setTip] = useState(() => { try { return localStorage.getItem(WHY_TIP) !== '1'; } catch { return true; } });
  // A later part starts on what the part before made: only that part's cards know which mods are still the pasted ones.
  const atStart: Kept = look.ownLater ? NONE : 'all';
  const [nav, setNav] = useState<Nav>(() => firstNav(atStart));
  // A path walked on another plan, or from another paste, says nothing of this one's item (ownKept.ts).
  const [walked, setWalked] = useState(steps);
  if (walked !== steps) {
    setWalked(steps);
    // The same plan with a card added past the cap (`onNeed`) keeps its path.
    const grown = steps.length > walked.length && steps.at(-1)?.late === true && steps[0]!.node === walked[0]?.node;
    if (!grown) setNav({ ...nav, own: ownAt([], 0, atStart, nav.hist.length) });
  }
  const cur = nav.hist[nav.at];
  // The finished item a "See your finished item" led from: that one is drawn at the end, its other mods with it.
  const [ended, setEnded] = useState<EnginePolicyNode | undefined>(undefined);
  // …or, where the part before finished it with this part's mods already on, the item's own lines (`cardOfLines`).
  const [endLines, setEndLines] = useState<readonly MiniLine[] | undefined>(undefined);
  const onEnd = (item?: EnginePolicyNode): void => { setEnded(item); setEndLines(undefined); };
  const box = useRef<HTMLOListElement>(null);
  // What an essence made on the item the part before finished (essenceCarried.ts), and which of it the path so far lost.
  const keepsLow = useMemo(() => keepsLowRolls(steps.map((x) => x.node)), [steps]);
  const linesOfNode = linesReader(look, named, nextPart, finishOf, goal, keepsLow);
  const [made, setMade] = useState<readonly MiniLine[]>([]);
  const [gone, setGone] = useState<readonly MiniLine[]>([]);
  const holders = useMemo(() => new Map(made.map((m) => [m, stillHolding(steps, m, (n) => linesOfNode(n, false))])),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `linesOfNode` is a fresh function that says the same each draw
    [made, steps]);
  const madeOn = (n: EnginePolicyNode): MiniLine[] => made.filter((m) => holders.get(m)!.has(n.key) && (whole || !gone.includes(m)));
  const lostAt = (sp: Spot): MiniLine[] => { const n = sp === undefined ? undefined : itemAt.get(sp); return n ? lostOf(linesOfNode(n, false), made) : []; };
  // The player's own item: which of its mods the card on screen still holds as they were pasted (ownKept.ts).
  const rules: KeptRules = { fixed: (t) => look.fractured?.(modWords(t)) === true && look.ownLater?.(modWords(t)) !== false, alike: alikeIn(look, finishOf), made: (t) => look.own?.(modWords(t))?.made };
  const pasted = look.own !== undefined;
  const never = useMemo(() => (pasted && !look.ownLater ? neverLost(steps, rules) : NONE),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `rules` and `look` are fresh each draw and say the same
    [steps, finishOf, pasted]);
  const ownOn = (n: EnginePolicyNode): ReadonlySet<string> => {
    const kept = whole ? (n.isStart ? atStart : NONE) : nav.own[nav.at] ?? NONE;
    return keptOn(kept === 'all' ? kept : new Set([...kept, ...never]), n, rules);
  };
  const ownAfter = (to: Spot): Kept => (to === undefined ? atStart : whole || !pasted ? NONE
    : walkKept(nav.own[nav.at] ?? NONE, stepAt.get(cur ?? firstNo.replace('.', '-')), to === DONE ? (n) => n.isGoal : (n) => steps.some((st) => st.node.key === n.key && spotOfStep.get(st.n) === to), rules));
  // Drawn before the jump scrolls to it (flushSync), so the card is on the page to scroll to.
  const show = (n: Nav, lost: readonly MiniLine[] = []) => flushSync(() => { setNav(n); if (made.length) setGone(lost); });
  // The step change effects (polish.css): the new card slides in from the side it comes from, its outcomes appear in
  // turn, the orb pulses on Forward; the finished item's gold light passes once per plan. Never on the first draw.
  const seen = useRef({ at: nav.at, hist: nav.hist, goal: false });
  useLayoutEffect(() => {
    const was = seen.current;
    seen.current = { at: nav.at, hist: nav.hist, goal: was.goal };
    const el = box.current;
    if (!el || (was.at === nav.at && was.hist === nav.hist)) return;
    el.classList.remove('fx-fwd', 'fx-back', 'fx-goal');
    void el.offsetWidth; // restart the animation
    el.classList.add(nav.at >= was.at ? 'fx-fwd' : 'fx-back');
    if (nav.hist[nav.at] === DONE && !was.goal) { el.classList.add('fx-goal'); seen.current.goal = true; }
  }, [nav]);
  /** Scroll to the card the ladder now shows, and light it up. */
  const jumpHere = () => {
    const el = box.current?.querySelector<HTMLElement>('.lv-one');
    if (el) jumpTo(el);
  };
  const goAt = (at: number) => { if (at !== nav.at) { recipe.moved(stage); visitSteps.reach(STEP.followed); show({ ...nav, at }, nav.hist.slice(0, at + 1).flatMap(lostAt)); jumpHere(); } };
  // The card number of a place in the history, as the player reads it: "1.2", or "Done".
  const firstNo = (() => {
    const L0 = levels[0];
    if (!L0) return '1.1';
    const here = steps.filter((st) => L0.holds(st.node));
    const first = (here.find((x) => x.onRoute) ?? here[0])?.node;
    return `${(first ? wantedCount(first.present, look) : L0.have) + 1}.1`;
  })();
  // Nothing to roll on the item this part opens on (every mod left is one of those that are fine): its one card is the finished item.
  const onlyDone = levels.length === 0 && !(look.lockIn && more);
  const numOf = (sp: Spot): string => (onlyDone || sp === DONE ? (more ? `Part ${nextPart - 1} done` : 'Done') : sp === undefined ? firstNo : sp.replace('-', '.'));
  const trail: Trail = {
    whole,
    cur,
    to: (to) => { recipe.moved(stage); const n = reach(nav, to, firstNo.replace('.', '-'), false, ownAfter(to)); if (n !== nav) { visitSteps.reach(STEP.followed); show(n, to === undefined ? [] : [...gone, ...lostAt(to)]); } },
    // The same card again may hold new rolls, but never of a fractured mod: "+42% (fractured)" turned into "+(41–45)%" (2026-12-29).
    again: () => {
      visitSteps.reach(STEP.followed);
      const st = stepAt.get(cur ?? firstNo.replace('.', '-'));
      const kept = st && pasted ? keptAfter(nav.own[nav.at] ?? NONE, st.node, st.node, st.label, rules) : NONE;
      show({ hist: [...nav.hist], at: nav.at, own: ownAt(nav.own, nav.at, kept, nav.hist.length) }, gone);
    },
    nav: (where) => (
      <>
        <StepNav where={where} nav={nav} label={numOf} go={goAt} />
        {where === 'top' && nav.at === 0 && notYours && (
          <div className="fl-over lv-notyours">
            <span className="fl-over-why">{notYours.text}</span>
            {notYours.over && redo && <button type="button" className="fl-over-go" onClick={() => { flushSync(() => { window.dispatchEvent(new Event(RESTART)); }); goStart(); }}>↺ {startWords(redo)}</button>}
          </div>
        )}
      </>
    ),
  };
  // Every state's card, filled in as the bands draw: where the in-game overlay sends this ladder when the player
  // copies an item (overlayEvents.ts). Kept in a ref so the listener below reads the plan drawn last.
  const spots = new Map<string, Spot>();
  const spotsRef = useRef(spots);
  const first = firstNo.replace('.', '-');
  /** The card `to` on the path walked, the nearest one behind first: a jump there is Back or Forward (the PLAN_GOTO below). */
  const walkedAt = (to: Spot): number => { const path = nav.hist.map((s) => s ?? first), i = path.slice(0, nav.at + 1).lastIndexOf(to ?? first); return i >= 0 ? i : path.indexOf(to ?? first); };
  const at = useRef({ stage, plan, whole, recipe: recipe.on, first, idPrefix, total, atStart, goal, onlyDone, steps, look, onNeed, walkedAt, goAt, made });
  useLayoutEffect(() => { spotsRef.current = spots; at.current = { stage, plan, whole, recipe: recipe.on, first, idPrefix, total, atStart, goal, onlyDone, steps, look, onNeed, walkedAt, goAt, made }; });
  /** Open the lock-in card of an item the overlay read (below, once its cards are known). */
  const openLock = useRef<((l: LockPlace) => void) | undefined>(undefined);
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<PlanGoto>).detail;
      if (d.stage !== at.current.stage || d.plan !== at.current.plan) return;
      if (d.lock && openLock.current) { moved(at.current.stage); openLock.current(d.lock); return; }
      // An item past the cap has no card until someone reaches it: the overlay said "Your item is on this card" over the card
      // before, with another item and another orb (2026-12-30).
      if (!d.goal && !spotsRef.current.has(d.key) && at.current.onNeed) flushSync(() => at.current.onNeed!([d.key]));
      const to: Spot | null = d.goal ? (at.current.onlyDone ? undefined : DONE) : spotsRef.current.get(d.key) ?? null;
      if (to === null) return;
      moved(at.current.stage);
      // As a recipe every card is on the page: mark the one you are on and scroll to it.
      if (at.current.recipe) {
        flushSync(() => setNav((n) => reach(n, to, at.current.first)));
        const el = to === DONE ? box.current?.querySelector<HTMLElement>('.lv-done') : document.getElementById(`${at.current.idPrefix}-${to ?? at.current.first}`);
        if (el) jumpCard(el);
        return;
      }
      if (at.current.whole) flushSync(() => setOwnWhole(false));
      // "Open step 3.1" on the map: a card already walked is gone back to as by its number on the path. The pasted item's own card read
      // "+(80–99) to maximum Life" over the player's +105 (2026-12-30).
      const back = d.look ? at.current.walkedAt(to) : -1;
      if (back >= 0) at.current.goAt(back);
      else {
        // An item to buy was never the one part 1 finished with an Essence: its rolled Life read "(essence)" (2026-12-30).
        if (!d.look && d.text === undefined) flushSync(() => setGone(at.current.made));
        flushSync(() => setNav((n) => reach(n, to, at.current.first, false, ownInText(d.text, d.goal ? at.current.goal : at.current.steps.find((st) => st.node.key === d.key)?.node, at.current.look))));
      }
      const el = box.current?.querySelector<HTMLElement>('.lv-one');
      if (el) jumpTo(el);
    };
    window.addEventListener(PLAN_GOTO, on);
    return () => window.removeEventListener(PLAN_GOTO, on);
  }, [moved]);
  // The part before finished an item: open the card that holds it (PART_ENTER). A layout effect, so a ladder drawn
  // by that part's PART_DONE (step 2's plan for an item with the Desecration used) listens before the event comes.
  const entry = useRef({ steps, spotOfStep, whole, recipe: recipe.on, goal });
  const linesRef = useRef(linesOfNode);
  const lookRef = useRef(look), namedRef = useRef(named), finishRef = useRef(finishOf);
  useLayoutEffect(() => { entry.current = { steps, spotOfStep, whole, recipe: recipe.on, goal }; linesRef.current = linesOfNode; lookRef.current = look; namedRef.current = named; finishRef.current = finishOf; });
  useLayoutEffect(() => {
    const on = (e: Event) => {
      const sent = (e as CustomEvent<PartEnter>).detail;
      if (sent.from !== at.current.stage - 1 || e.defaultPrevented) return;
      const { steps: all, spotOfStep: spotOf, whole: w, recipe: rec, goal: end } = entry.current;
      // In this part's own words: every wanted mod its cards name, once.
      const names = [...new Map(all.flatMap((st) => st.node.present).map((x) => [`${x.type}${x.text}`, x])).values()].map((x): MiniLine => ({ t: namedRef.current([modWords(x.text)]), k: 'want', side: x.type }));
      // A low roll the player named, as this part's cards say it: "low Fire or Lightning" where they count the same.
      const { low } = sent;
      const came = low ? sent.lines.map((l) => (l.k === 'low' && l.blocks && l.side === low.side ? { ...l, t: lowLine(lookRef.current, low.text, namedRef.current, low.side) } : l)) : sent.lines;
      const own = asOkay(asNamed(came, finishRef.current?.twins, (w) => lookRef.current.wanted(w).join(', '), namedRef.current), names);
      const d = { ...sent, lines: lessTwins(own, end ? linesRef.current(end, false) : []) };
      const mine = essenceMods(d.lines);
      const hit = holding(all, d, (n) => asMade(linesRef.current(n, false), mine));
      // The group each wanted mod belongs to, by the words the cards draw it with.
      const slots = new Map(all.flatMap((st) => st.node.present.flatMap((x) => { const s = lookRef.current.slotOf?.(modWords(x.text)); return s ? [[namedRef.current([modWords(x.text)]), s] as const] : []; })));
      const reached = goalOf(d, at.current.total, (t) => slots.get(t));
      const cards = new Set(spotOf.values());
      const to: Spot = typeof hit !== 'number' ? spotOf.get(hit.n) : reached === 'done' ? DONE : cards.has(`${reached}-1`) ? `${reached}-1` : at.current.first;
      if (to === undefined) return;
      e.preventDefault();
      moved(at.current.stage);
      // Only where this part is drawn from that very item: with no plan from it, its cards are for another one.
      flushSync(() => { setMade(typeof hit !== 'number' || to === DONE ? mine : []); setGone([]); });
      if (to === DONE) {
        const mods = [...all.flatMap((st) => st.node.present), ...(end?.present ?? [])];
        const tierOf = (l: MiniLine): MiniLine['tier'] => {
          const x = l.k === 'want' && l.side ? mods.find((y) => y.type === l.side && y.tier && lookRef.current.wanted(modWords(y.text), l.side).join(', ') === l.t) : undefined;
          return x?.tier ? lookRef.current.tier?.(modWords(x.text), x.tier, l.side) ?? x.tier : undefined;
        };
        // In the names the part before drew them with: this part calls Fire and Lightning one mod.
        const lines = lessTwins(sent.lines, end ? linesRef.current(end, false) : []).map((l) => { const tier = l.tier ?? tierOf(l); return tier ? { ...l, tier } : l; });
        flushSync(() => { setEnded(undefined); setEndLines(lines); });
      } else if (at.current.onlyDone) flushSync(() => setEndLines(undefined));
      if (w || rec) {
        flushSync(() => setNav((n) => reach(n, to, at.current.first, true)));
        const el = to === DONE ? box.current?.querySelector<HTMLElement>('.lv-done') : document.getElementById(`${at.current.idPrefix}-${to}`);
        if (el) jumpCard(el);
        return;
      }
      flushSync(() => setNav((n) => reach(n, at.current.onlyDone ? undefined : to, at.current.first, true, new Set(d.own))));
      const el = box.current?.querySelector<HTMLElement>('.lv-one');
      if (el) jumpTo(el);
    };
    window.addEventListener(PART_ENTER, on);
    return () => window.removeEventListener(PART_ENTER, on);
  }, [moved]);
  // A new base from any part of the craft starts the whole plan again: every ladder goes back to its first card.
  useEffect(() => {
    const on = () => setNav((n) => reach(n, undefined, at.current.first, false, at.current.atStart));
    window.addEventListener(RESTART, on);
    return () => window.removeEventListener(RESTART, on);
  }, []);
  // A new plan (another order, a new solve) may not have the card the ladder was on: open it on its first card.
  useLayoutEffect(() => {
    if (!whole && cur !== DONE && !box.current?.querySelector('.fl-step')) setNav(firstNav(at.current.atStart));
  }, [whole, cur, levels, steps]);
  // Fracture first's step 0: after the roll, the lock-in's cards (LockIn.tsx), numbered on from the roll's, drawn from
  // the item the roll finished as (the plan's own ending until a result is clicked).
  const [lockItem, setLockItem] = useState<LockItem | null>(null);
  // A plan past the cap: every result of the card on screen gets a card before it is drawn. Without one it named a single move
  // and the card after several ("Next, use Desecrate, then go to 3.115"), so the desecrated mod was gone there with no card that
  // took it off (a player's report, 2026-12-30).
  useLayoutEffect(() => {
    const on = whole || !onNeed ? undefined : stepAt.get(cur ?? firstNo.replace('.', '-'));
    if (!on) return;
    const known = new Set(steps.map((st) => st.node.key));
    const need = [on.nextNode, ...on.otherwise.map((o) => o.node)].flatMap((n) => (n?.action && !n.isGoal && !isStartOver(n) && !known.has(n.key) && !twinOf(n) ? [n.key] : []));
    if (need.length > 0) onNeed!(need);
  });
  const lockIn = look.lockIn && more ? look.lockIn : undefined;
  const lockName = lockIn ? named([lockIn.mod]) : '';
  // Until a result is clicked: the items the roll's cards really finish as, likeliest first. The plan's own drawing of a
  // finished item holds none of its other mods, so a card said "3 Exalted Orbs" where 1 or 2 fill the item (2026-12-29).
  const lockEnds = useMemo(() => {
    const finish = (a: After): boolean => a.end.k === 'done' && a.move === undefined;
    return steps.flatMap((st) => {
      const p = (finish(st.after) ? st.chance : 0) + st.otherwise.reduce((a, o) => a + (finish(o.after) ? o.chance : 0), 0);
      return p > 0 ? (finishOf?.(st.node.key) ?? []).map((f) => ({ node: f.node, w: p * f.share * st.node.visitRate })) : [];
    }).sort((a, b) => b.w - a.w);
  }, [steps, finishOf]);
  // One the orbs still have to fill, where the roll can end on one: with a full item drawn the whole plan and the recipe had no such card.
  const lockEnd = lockIn && !lockItem ? (lockEnds.find(({ node: n }) => linesOfNode(n, false).length < 4) ?? lockEnds[0])?.node ?? goal : undefined;
  const lockDefault: LockItem | null = lockEnd ? { rarity: lockEnd.rarity, lines: linesOfNode(lockEnd, false) } : null;
  const lockSpread = lockEnds.map(({ node: n }) => ({ rarity: n.rarity, mods: linesOfNode(n, false).length }));
  const lockFrom = lockItem ?? lockDefault;
  const locks = lockIn && lockFrom ? lockCards(lockFrom, (l) => l.k === 'want' && l.t.startsWith(lockName), lockItem ? undefined : lockSpread, magicLimits(caps)) : [];
  // A bought base already holds the mod, so there is no roll: the lock-in's first card is where the step opens.
  const lockSpots = locks.map((_, i) => `${lastNo}-${lastRows + 1 + i}`);
  const toLock = (spot: string) => {
    trail.to(spot);
    const el = box.current?.querySelector<HTMLElement>('.lv-one') ?? document.getElementById(`${idPrefix}-${spot}`);
    if (el) jumpCard(el);
  };
  const startLock = lockIn ? (item: LockItem) => {
    const spot = `${lastNo}-${lastRows + 1}`;
    // Another item than last time may skip the top-up, so the lock-in cards visited for that one are not kept ahead.
    flushSync(() => { setLockItem(item); setNav(reach(nav, spot, firstNo.replace('.', '-'), true)); });
    toLock(spot);
  } : undefined;
  useLayoutEffect(() => {
    openLock.current = lockIn && goal ? ({ jp, js, locked }) => {
      const lines = linesOfNode({ ...goal, rarity: 'rare', junkPrefixes: jp, junkSuffixes: js }, false);
      // Locked: its card is the one after the Fracturing Orb's, and there is nothing to top up before that.
      const spot = `${lastNo}-${lastRows + (locked ? 2 : 1)}`;
      flushSync(() => { setLockItem({ rarity: 'rare', lines, ...(locked ? { locked: true as const } : {}) }); setNav((n) => reach(n, spot, firstNo.replace('.', '-'), true)); });
      const el = box.current?.querySelector<HTMLElement>('.lv-one') ?? document.getElementById(`${idPrefix}-${spot}`);
      if (el) jumpCard(el);
    } : undefined;
  });
  const showDone = (whole || cur === DONE || onlyDone) && !lockIn;
  return (
    <>
    {!recipe.on && !onlyDone && (
      <p className="lv-mode">
        <span>{whole ? 'Every step of the plan.' : 'Click what you got to see the next step.'}</span>
        <button className="sc-link" aria-pressed={whole} onClick={() => setWhole(!whole)}>{whole ? 'Show one step at a time' : 'Show the whole plan'}</button>
      </p>
    )}
    {tipHere && tip && (
      <p className="why-tip">
        <span>Tip: {touchOnly() ? 'hold your finger on' : 'rest your mouse on'} a move or a chance underlined with dots to see why the plan does it.</span>
        <button type="button" className="sc-link" aria-label="Close tip" onClick={() => { setTip(false); try { localStorage.setItem(WHY_TIP, '1'); } catch { /* private mode: the tip just shows again */ } }}>×</button>
      </p>
    )}
    <p className="mc-key"><span className="mc-prefix"><span className="mc-tag">P</span>Prefix</span><span className="mc-suffix"><span className="mc-tag">S</span>Suffix</span>{saysUnwanted(unwanted, undefined) && <span className="mc-junk-key">Unwanted = crossed out, or below your tier</span>}{!(unwanted.prefix && unwanted.suffix) && <span className="mc-junk-key">Junk = a mod you didn’t ask for</span>}<span className="mc-fractured">Gold = fractured (locked for good)</span><span className="mc-desecrated">Green = desecrated (one per item)</span></p>
    <ol className="lv" ref={box}>
      {levels.map((L, li) => (
        <LevelBand key={L.have} goal={goal} madeOn={madeOn} ownOn={ownOn} rules={rules} part={stage} buy={plan === 0} idp={idPrefix} spots={spots} trail={trail} more={more} fracture={fracture} redo={redo} finishOf={finishOf} onEnd={onEnd} L={L} li={li} last={li === levels.length - 1} all={steps} total={total} named={named} lockIn={startLock} lockFirst={`${lastNo}.${lastRows + 1}`}
          levelOfStep={levelOfStep} spotOfStep={spotOfStep} notedSpots={notedSpots} twinOf={twinOf} keepsLow={keepsLow} moveAt={moveAt} nextPart={nextPart} caps={caps} look={look} icons={icons} money={money} together={together} estimate={estimate} />
      ))}
      {lockIn && locks.length > 0 && (
        <LockInBand cards={locks} spots={lockSpots} cur={cur ?? (levels.length === 0 ? lockSpots[0] : undefined)} whole={whole} no={lastNo} idp={idPrefix} look={look} caps={caps} icons={icons} part={stage} level={levels.length}
          nav={trail.nav} to={toLock} lockName={lockName} next={nextPart} success={lockIn.success} bought={lockIn.bought === true}
          toStart={() => { flushSync(() => { window.dispatchEvent(new Event(RESTART)); }); goStart(); }}
          onDone={(item) => goLevel(total + 1, false, undefined, { from: stage, ...item })} />
      )}
      {showDone && <li className="lv-level">
        <div className={`lv-box lv-done${whole ? '' : ' lv-one'}`}>
          {!whole && trail.nav('top')}
          <header className="lv-head">
            <span className="lv-tag lv-tag-done">{more ? `Part ${nextPart - 1} done` : 'Done'}</span>
            <b className="lv-title">{more ? `Your ${look.base} so far` : `Your finished ${look.base}`}</b>
            <span className="lv-meta">{`${total} of ${total} wanted mods${more ? ' for this part' : ''}`}</span>
          </header>
          {more && (
            <p className="lv-next">
              Keep this item. <button className="sc-link" onClick={() => { if (!toShown(box.current)) goLevel(total + 1); }}>{`Go on to part ${nextPart} ↓`}</button>
            </p>
          )}
          {goal && <div className="lv-goal"><ItemCard item={endLines ? cardOfLines(goal, endLines, caps, ownLook(look, NONE)) : cardOf(ended ?? goal, caps, ownLook(look, ownOn(ended ?? goal)), made.filter((m) => !gone.includes(m)))} /></div>}
          {!whole && trail.nav('bottom')}
        </div>
      </li>}
    </ol>
    </>
  );
}

/** A card, by `${level}-${row}` ("2-3" is card 2.3); `undefined` is the ladder's first card, DONE its end. */
type Spot = string | undefined;
const DONE = 'done';
/** The cards visited, oldest first, and which one is on screen. */
type Nav = OwnPath;
const firstNav = (own: Kept): Nav => ({ hist: [undefined], at: 0, own: [own] });

/**
 * The path after a result leads to card `to`. A card already on the path is gone back to, where it was, with the cards
 * after it still ahead (Forward): a plan loops, and adding the card once more each time gave "1.2 → 1.3 → 1.2 → 1.3",
 * where Back only walked the loop again (the maintainer's report, 2026-12-27). `first`: the first card's own number, for
 * a result that names it. `fresh`: the cards are about to be drawn for another item, so those ahead are dropped. `own`:
 * what the item there still holds of the pasted one; a jump from elsewhere (the overlay, an item bought for
 * that very card) can't say.
 */
function reach(n: Nav, to: Spot, first: string, fresh = false, own: Kept = NONE): Nav {
  const i = n.hist.slice(0, n.at + 1).map((s) => s ?? first).lastIndexOf(to ?? first);
  if (i < 0) return { hist: [...n.hist.slice(0, n.at + 1), to], at: n.at + 1, own: ownAt(n.own, n.at + 1, own, n.at + 2) };
  if (fresh) return { hist: n.hist.slice(0, i + 1), at: i, own: ownAt(n.own, i, own, i + 1) };
  return i === n.at && (own === n.own[i] || (own === NONE && n.own[i] === 'all')) ? n : { hist: n.hist, at: i, own: ownAt(n.own, i, own, n.hist.length) };
}

/** The button that goes back to the plan's first card, in an earlier part. */
const startWords = (redo: string | undefined): string => (/^buy /.test(redo ?? '') ? 'Start over on a new base' : 'Start over at 1.1');

/** Which cards the ladder draws: all of them, or the one card the player is on. */
interface Trail {
  readonly whole: boolean;
  readonly cur: Spot;
  /** Show card `to` next, after the one on screen. */
  readonly to: (to: Spot) => void;
  /** The roll left the item on this same card: draw it again, so the click is answered. */
  readonly again: () => void;
  /** Back, Forward and the path so far, drawn inside the card on screen. */
  readonly nav: (where: 'top' | 'bottom') => ReactNode;
}

/** Back and Forward, big, inside the card, with the cards visited between them; repeated under the card on a phone. */
function StepNav({ where, nav, label, go }: { where: 'top' | 'bottom'; nav: Nav; label: (s: Spot) => string; go: (at: number) => void }) {
  const canBack = nav.at > 0, canFwd = nav.at < nav.hist.length - 1;
  // A long path shows its last few cards, so the bar stays one line.
  const from = Math.max(0, nav.hist.length - 8);
  return (
    <nav className={`lv-stepnav lv-stepnav-${where}`} aria-label={where === 'top' ? 'Step navigation' : 'Step navigation, bottom'}>
      <button className="lv-big" disabled={!canBack} onClick={() => go(nav.at - 1)}>← Back</button>
      {where === 'top' ? (
        <ol className="lv-path" aria-label="Your path">
          {from > 0 && <li className="lv-path-more">…</li>}
          {nav.hist.slice(from).map((sp, k) => {
            const i = from + k;
            return (
              <li key={i}>
                <button className={`lv-crumb${i === nav.at ? ' lv-crumb-now' : i > nav.at ? ' lv-crumb-ahead' : ''}`}
                  aria-current={i === nav.at ? 'step' : undefined} onClick={() => go(i)}>{label(sp)}</button>
              </li>
            );
          })}
        </ol>
      ) : <span className="lv-path-now">{nav.hist[nav.at] === DONE ? '' : 'Step '}{label(nav.hist[nav.at])}</span>}
      <button className="lv-big" disabled={!canFwd} onClick={() => go(nav.at + 1)}>Forward →</button>
    </nav>
  );
}

/** Sent when a result starts the craft again on a new base: every part of the plan goes back to its first card. */
export const RESTART = 'plan:restart';
const CHEAPER_ANEW = 'Starting over is cheaper than fixing this item.';
/** The same where a mod the finished item can't keep got locked: the plan never worked out what going on would cost (2026-12-30). */
const LOCKED_ELSE = 'Another mod got locked. The plan starts over from here.';
/** The reason alone, for a level whose start over says nothing of what is cheaper: a wrong mod got locked. */
const firstLock = (from: EnginePolicyNode, to: EnginePolicyNode | undefined): string => (wrongLock(to) && !wrongLock(from) ? LOCKED_ELSE : '');
/** `from`: the item the move is used on, as an owned item may have been locked wrong before the plan began. */
const anewWords = (from: EnginePolicyNode, to: EnginePolicyNode | undefined): string => firstLock(from, to) || CHEAPER_ANEW;
/** What to take for that start: a white base, or what the plan makes or buys again (`REDO_WORDS`, stageSpec.ts). */
const againWords = (redo: string, base: string): string => (/^redo parts? 1/.test(redo) ? `Take a new white ${base}.` : `${redo.charAt(0).toUpperCase()}${redo.slice(1)}.`);

function LevelBand({ goal, madeOn, ownOn, rules, moveAt, nextPart, finishOf, onEnd, part, buy, idp, spots, trail, more, fracture, redo, L, li, last, all, total, named, levelOfStep, spotOfStep, notedSpots, twinOf, keepsLow, caps, look, icons, money, together, estimate, lockIn, lockFirst }: {
  /** The mods an essence made in the part before that an item still holds (essenceCarried.ts). */
  madeOn: (n: EnginePolicyNode) => MiniLine[]; ownOn: (n: EnginePolicyNode) => ReadonlySet<string>; rules: KeptRules;
  moveAt: ReadonlyMap<string, string>; nextPart: number;
  goal: EnginePolicyNode | undefined; finishOf: FinishOf | undefined; onEnd: (item: EnginePolicyNode | undefined) => void;
  part: number; idp: string;
  /** The plan drawn is the stage's own solve (no case of it): its cards may offer "Buy this item instead" (BuyInstead.tsx). */
  buy: boolean; spots: Map<string, Spot>; trail: Trail; more: boolean; fracture: FractureChecks | undefined; redo: string | undefined; L: Level; li: number; last: boolean; all: readonly WalkStep[]; total: number; named: (w: readonly string[]) => string;
  /** Fracture first's step 0: a finish goes on to the lock-in's cards (LockIn.tsx), from the item it finished as. */
  lockIn?: ((item: LockItem) => void) | undefined; lockFirst?: string;
  levelOfStep: (n: number) => number;
  spotOfStep: ReadonlyMap<number, string>; notedSpots: ReadonlySet<string>; twinOf: (n: EnginePolicyNode) => WalkStep | undefined; keepsLow: boolean;
  caps: Caps; look: ItemLook; icons: (label: string) => ReactNode; money: (x: number) => string; together: (xs: readonly number[]) => readonly string[]; estimate: boolean;
}) {
  const recipe = useRecipe();
  const unwanted = useContext(UnwantedWords);
  const { byN, entry, held, N, rows, notesOn, notesTo, rowOf, sideOf } = levelIndex(L, li, all, look, notedSpots, goal);
  /** The low rolls the plan meets anywhere: those that can land. */
  const metLow = new Map(all.flatMap((st) => st.node.blocked.map((x) => [`${x.type}|${x.text}`, x] as const)));
  // Every wanted mod, in one pass: only this level's were filled in, so a card named another as "+X to maximum Life".

  const spot = (ri: number) => `${N(li)}-${ri + 1}`;
  rows.forEach((row, ri) => { for (const st of row.states) if (!spots.has(st.node.key)) spots.set(st.node.key, spot(ri)); });
  const cardId = (ri: number) => `${idp}-${spot(ri)}`;
  const first = li === 0;
  const visible = (ri: number): boolean => trail.whole || (trail.cur === undefined ? first && ri === 0 : trail.cur === spot(ri));
  const reveal = (_fromRow: number, to: Spot) => trail.to(to);
  const go = (fromRow: number, ri: number) => {
    reveal(fromRow, spot(ri));
    const el = document.getElementById(cardId(ri));
    if (el) jumpCard(el);
  };
  const toLevel = (fromRow: number, n: number, spent?: boolean) => { reveal(fromRow, `${n}-1`); goLevel(n, spent); };
  /** To a card in another level: that exact card, or its level's start if it is not on the page. */
  const toSpot = (fromRow: number, to: string) => {
    reveal(fromRow, to);
    const el = document.getElementById(`${idp}-${to}`);
    if (el) jumpCard(el);
    else goLevel(Number(to.split('-')[0]));
  };
  // The next part of the craft has a ladder of its own: this one stays on the card that finished the part.
  const toPart = (n: number, spent: boolean, from?: string, item?: Omit<PartEnter, 'from' | 'level'>, yours?: string, shown?: Junk) =>
    goLevel(n, spent, from, item && { from: part, ...item }, yours, shown);
  const toDone = (fromRow: number, item?: EnginePolicyNode) => {
    onEnd(item);
    const ladder = document.getElementById(cardId(fromRow))?.closest('.lv');
    reveal(fromRow, DONE);
    const el = ladder?.querySelector<HTMLElement>('.lv-done');
    if (el) jumpCard(el);
  };
  const toStart = (fromRow: number) => {
    // "Redo step 1, then back to the start of this step": only this part goes back to its first card.
    if (redo) {
      const ladder = document.getElementById(cardId(fromRow))?.closest('.lv');
      reveal(fromRow, undefined);
      const el = ladder?.querySelector<HTMLElement>('[data-level-start]');
      if (el) jumpCard(el);
      return;
    }
    toFirst();
  };
  /** The whole plan again, from its first card, whichever part of the craft this is. */
  const toFirst = () => {
    flushSync(() => { window.dispatchEvent(new Event(RESTART)); });
    goStart();
  };
  // An item bought for this step (BuyInstead.tsx): a start over buys another, back at its card.
  const { t: words, tp: countWords } = useI18n();
  const again = useBuyAgain(part);
  const buyAgain = buy ? again : null;
  // An owned item's new white base is a plan of its own: the page opens it where it can.
  const startWhite = useContext(StartWhite);
  const clears = useContext(ClearFirst) > 0;
  const firstWords = startWords(redo);
  const numOf = (r: number) => `${N(li)}.${r + 1}`;
  const plainLines = linesReader(look, named, nextPart, finishOf, goal, keepsLow);
  /** Each mod the solver can't tell from others (realFinish.ts `twins`): its own words, and the words of them all. */
  const either = eitherNames(finishOf, look, named);
  const facts: LevelFacts = {
    goal, finishOf, look, caps, named, until: L.until, more, nextPart, lockIn: lockIn !== undefined, redo, redoFromFirst: !!redo && (part > 0 || clears),
    rules, unwanted, madeOn, ownOn, li, N, levelOfStep, spotOfStep, rowOf, byN, sideOf, twinOf, notesTo, plainLines, either,
  };
  // The moves a start over leads to on items without a card here are said apart from these cards' own.
  const triedIn = L.moves.reduce((a, mv) => a + mv.times, 0), after = Math.round(L.after ?? 0);
  const tries = Math.max(1, Math.round(after > 0 ? triedIn - (L.after ?? 0) : triedIn));
  const wantNow = aimsIn(L.until, entry?.present, look.slotOf);
  const wantHeld = Math.min(total, entry ? wantedCount(entry.present, look) : held);
  // A level's own title goes by the item it opens with. Of two mods with the same words one may be on it already.
  const open = entry && goal ? lacking(goal, entry, finishOf?.slots?.(entry.key)) : undefined;
  /** This part's number, where another part follows: its cards finish that part, not the item. The roll before a Fracturing Orb finishes neither. */
  const ofPart: PartName | undefined = !more ? undefined : lockIn ? 'roll' : nextPart - 1;
  const finishing = finishTitle(ofPart);
  const goals = wantNow.length ? wantNow : (open ?? []).flat().map((x) => modWords(x.text)).filter((w) => look.bothSides?.(w));
  const title = goals.length ? `Aims for ${aimWords(goals, open, look, named)}` : finishing;
  const one = trail.whole ? undefined : rows.findIndex((_, ri) => visible(ri));
  // One card on screen: its heading is about its own item. The level's was drawn over every card of it, so a card holding
  // the Cold Resistance the level aims for said it aims for Cold, and "4 of 5" over an item with three (2026-12-29).
  const at = one === undefined ? undefined : rows[one]?.states[0]?.node;
  const lacks = at && goal ? lacking(goal, at, finishOf?.slots?.(at.key)) : undefined;
  const has = lacks ? total - lacks.length : wantHeld;
  const wants = lacks && at ? aimsOf(lacks, has < wantHeld ? [] : aimsIn(L.until, at.present, look.slotOf)) : wantNow;
  // Only what this card's move can land: a bone on the suffixes once said it aims for a prefix. A move that lands none of
  // them (an Annulment) makes room for one, so it keeps the list.
  const lands = landsOf(one === undefined ? [] : rows[one]?.states ?? [], finishOf);
  // And a mod it lacks that this move lands at least as often as those: an Exalted Orb on full suffixes said it aims for a
  // resistance, and could only add the Life the item had lost; one that lands an okay prefix 60% of the time and Movement
  // Speed 17% said it aims for Movement Speed (2026-12-29).
  const hits = wants.filter((x) => lands.has(x));
  const often = Math.max(0, ...hits.map((x) => lands.get(x)!));
  const missed = lacks ? aimsOf(lacks, []).filter((x) => !hits.includes(x) && (lands.get(x) ?? 0) > 0 && lands.get(x)! >= often) : [];
  const aims = hits.length || missed.length ? [...missed, ...hits] : wants;
  const lead = one === undefined ? undefined : rows[one]?.states[0];
  // One more of a group that has its mod already is none it lacks: with Fire Resistance held from "Fire or Cold", an Exalted Orb over a low Life could
  // land Cold and never Life, and said it aims for Life (2026-12-30).
  const none = [...lands.keys()].every((x) => { const s = look.slotOf?.(x); return s !== undefined && !lacks?.flat().some((l) => look.slotOf?.(modWords(l.text))?.slot === s.slot); });
  const fills = lead && lacks && !hits.length && !missed.length ? fillsSide(lead.label, lead.node, [lead.nextNode, ...lead.otherwise.map((o) => o.node)], lacks, (none || /^Chaos/i.test(lead.label)) && lead.chance + lead.otherwise.reduce((a, o) => a + o.chance, 0) > 1 - 1e-9) : undefined;
  // An essence makes one certain mod: that one, not the group's other mods.
  const forced = one === undefined || !at ? undefined : finishOf?.forces?.(at.key);
  const sure = forced !== undefined && lacks?.some((g) => g.length > 1 && g.some((x) => modWords(x.text) === forced)) === true;
  const heading = one === undefined ? title : sure ? `Aims for ${look.wanted(forced).join(', ')}` : fills ? (fills === 'either' ? (/^Desecrat/i.test(lead!.label) ? 'Adds a random mod' : effectOf(lead!.label)) ?? finishing : `Fill ${fills} slots`) : aims.length ? `Aims for ${aimWords(aims, lacks, look, named)}` : finishing;

  // As a recipe: the cards on the likeliest way through first, the cards for a roll that goes wrong folded under them.
  const isMain = (row: Row): boolean => row.states.some((st) => st.onRoute);
  const mainRows = rows.flatMap((row, ri) => (isMain(row) ? [ri] : []));
  const fixRows = rows.flatMap((row, ri) => (isMain(row) ? [] : [ri]));
  const moveOf = (lead: WalkStep): string => moveName(lead, look, named);
  const here = (ri: number): boolean => recipe.on && trail.cur === spot(ri) && (recipe.here ?? part) === part;
  // The recipe's step list and item panel read this level's cards from here.
  const reported: RecipeLevel | null = recipe.on ? {
    part, level: li, title,
    rows: rows.map((row, ri) => {
      const lead = row.states[0]!;
      return { id: cardId(ri), num: numOf(ri), move: moveOf(lead), main: isMain(row),
        item: { rarity: lead.node.rarity === 'normal' || lead.node.rarity === 'magic' ? lead.node.rarity : 'rare', lines: shownWords(facts, onOwn(facts, lead.node, asMade(plainLines(lead.node, notesOn(ri)), madeOn(lead.node)))) } };
    }),
  } : null;
  const reportSig = reported ? JSON.stringify(reported) : '';
  // Two parts can cost the same, and `idp` is a cost: without the part, one took the other's place in the step list.
  const reportKey = `${part}|${idp}|${li}`;
  const { report } = recipe;
  useEffect(() => {
    report(reportKey, reportSig ? JSON.parse(reportSig) as RecipeLevel : null);
    return () => report(reportKey, null);
  }, [report, reportKey, reportSig]);
  const drawRow = (row: Row, ri: number): ReactNode => {
          if (!visible(ri)) return null;
          const lead = row.states[0]!;
          const tk = tickKey(part, { num: numOf(ri), move: moveOf(lead) });
          const done = recipe.ticked.has(tk);
          // What the card says is worked out apart from how it is drawn (cardResults.ts).
          const {
            results: rs, counted, unfilled, boneOnly, unlisted, locks,
            linesOf, inWords, owned, ownLeft, yours, wasOn, by, roomBy, spentBy, diffOf, outcome, toneIn, inRow,
            onWhite, anew, fromFirst, roomWhy, lowOn, finishedFrom, leftOf, thrownBy, boneEnd, mates, keeps, dest: leadsTo,
          } = cardReader(facts, lead, ri);
          // A certain result is certain, however the other odds are worked out.
          const pct = (q: number) => `${q < 1 - 1e-9 && (estimate || row.states.length > 1) ? '≈' : ''}${chanceWords(q)}`;
          // On to the next part, at the card holding this result's item, redrawn from the state it finishes from; an
          // item with a mod "for step 2" taken as yours (`yours`, its id) is redrawn from that state with the mod read as
          // wanted (carry.ts `taking`): it used to keep step 2's usual drawing and open a card with other mods (2026-12-17).
          // The next part starts at goal total + 1 from any level: a move that adds two mods (Omen of Greater Exaltation)
          // finishes a level short of the last, where N(li) + 1 named this part's own last goal (2026-12-10).
          // Which of the move's finishes this result is (a Perfect Essence takes a prefix or a suffix off): its junk per side.
          const onToNext = (r: Result, lines?: readonly MiniLine[], yours?: string, low?: NonNullable<PartEnter['low']>) => {
            const o = outcome(r);
            const junk = (side: 'prefix' | 'suffix') => o.lines.filter((l) => l.k !== 'want' && !l.removed && !l.locked && l.side === side).length;
            toPart(total + 1, spentBy(r), finishedFrom(r), { rarity: o.rarity, lines: lines ?? o.lines, own: [...ownLeft(r)], ...(low ? { low } : {}) }, yours, { jp: junk('prefix'), js: junk('suffix'), ...(r.fin && r.fin.share < 1 ? { end: r.fin.key } : {}), ...(low ? { low: [low.id] } : {}) });
          };
          /**
           * A step that aims for one side draws a mod landing on the other as "for part 2": it may be one you want.
           * The next part counts it then, so each of your mods for that side links on with the item holding it
           * (a player's ask, 2026-12-10: an Augment in step 1 landed a suffix they wanted, and the cards called it junk).
           */
          const yoursToo = (r: Result): ReactNode => {
            const o = outcome(r);
            const side = o.lines.find((l) => l.later)?.side;
            const mods = (look.laterMods ?? []).filter((m) => m.side === side);
            if (!side || mods.length === 0) return null;
            const laterName = (m: string): string => (look.bothSides?.(m) ? look.wanted(m, side).join(', ') : named([m]));
            const marked = o.lines.flatMap((l, i) => (l.later && !l.removed && l.side === side ? [i] : []));
            const swap = (m: string, n: number): MiniLine[] => o.lines.map((l, j) => (marked.slice(0, n).includes(j) ? { t: laterName(m), k: 'want' as const, side } : l));
            // Okay mods all read alike, so an item can hold two of them: one link each number of them, or the next part took the second for junk.
            const links = mods.flatMap((m) => Array.from({ length: Math.max(1, Math.min(marked.length, m.upTo ?? 1)) }, (_, i) => ({ m, n: i + 1 })));
            return (
              <span className="fl-yours"> {`If ${marked.length > 1 ? `one of the ${side}es` : `the ${side}`} marked “for part ${nextPart}” is one you want, go on with it:`}{' '}
                {links.map(({ m, n }, i) => <span key={`${m.text}${n}`}>{i ? ' · ' : ''}<button className="sc-link" onClick={() => onToNext(r, swap(m.text, n), m.id && Array.from({ length: n }, () => m.id).join(AND))}>{n > 1 ? `${n} okay ${side}es` : laterName(m.text)}</button></span>)}
              </span>
            );
          };
          /**
           * The same for one of them below the tier you asked for: it is junk that blocks yours, and the next part has cards for it.
           * Read as plain junk, the card it opened said "Junk prefix" and could name an orb that cannot land your mod (2026-12-30).
           */
          const lowToo = (r: Result): ReactNode => {
            const o = outcome(r);
            // Not the bone's mod: the next part tells a low roll it made from one an orb did (carry.ts `takingLow`).
            const marked = o.lines.filter((l) => l.later && !l.removed && !l.desecrated && !l.fractured);
            const at = marked[0];
            const mods = (look.laterMods ?? []).filter((m) => m.low && m.id !== undefined && m.side === at?.side);
            if (!at || mods.length === 0) return null;
            const said = (m: (typeof mods)[number]): string => lowLine(look, m.text, (w) => look.wanted(w[0]!, m.side).join(', '), m.side);
            const go = (m: (typeof mods)[number]) => onToNext(r, o.lines.map((l) => (l === at ? { t: said(m), k: 'low' as const, side: m.side, blocks: true } : l)), undefined, { id: m.id!, text: m.text, side: m.side });
            return (
              <span className="fl-yours" data-low=""> {o.lines.filter((l) => l.later && !l.removed).length > 1 ? 'If one of them is one you want but below your tier, go on with it:' : 'If it is one you want but below your tier, go on with it:'}{' '}
                {mods.map((m, i) => <span key={m.text}>{i ? ' · ' : ''}<button className="sc-link" onClick={() => go(m)}>{said(m).replace(/^Junk: /, '')}</button></span>)}
              </span>
            );
          };
          /** A result the plan answers by setting the item aside: drawn in one-step view as a start-over card. */
          const overCard = (r: Result): boolean => !recipe.on && !r.then && (!onWhite(r) || !!startWhite)
            && (anew(r));
          const next = (r: Result): ReactNode => {
            const to = nextOf(r);
            if (!roomBy(r) || recipe.on || r.kind === 'done' || overCard(r)) return to;
            return <>{boneResultWords(wasOn(), boneEnd(r), mates(r).map(boneEnd), yours)}{to}</>;
          };
          /** Where a click anywhere on a result's item takes you: the same place as its link, if it has one. */
          const dest = (r: Result): (() => void) | undefined => {
            const to = leadsTo(r);
            switch (to?.k) {
              case undefined: return undefined;
              case 'lockIn': return () => { const o = outcome(r); lockIn!({ rarity: o.rarity, lines: o.lines }); };
              case 'nextPart': return () => onToNext(r);
              case 'finished': return () => toDone(ri, r.fin?.finished);
              case 'newWhite': return startWhite;
              case 'startOver': return buyAgain ?? (to.first ? toFirst : () => toStart(ri));
              case 'card': return () => go(ri, to.row);
              case 'again': return trail.whole ? undefined : () => { trail.again(); const el = document.getElementById(cardId(ri)); if (el) jumpCard(el); };
              case 'spot': return () => toSpot(ri, to.spot);
              case 'level': return () => toLevel(ri, to.n);
            }
          };
          const nextOf = (r: Result): ReactNode => {
            // One place a result leads to, for its link and for a click on its item (`dest`).
            const press = dest(r);
            // A result the plan fixes with one more move before going on: say what that move does and why.
            // Not where the next part goes on with the resistance as it landed (`fluxLater`): its plan uses the Flux after its mods.
            const later = !r.then && r.kind === 'done' && more && !lockIn && look.fluxLater ? r.fin?.flux : undefined;
            const then = !r.then ? (r.fin?.flux && !later ? `Next, use ${r.fin.flux}, then ` : '')
              : /^Orb of Annulment$/i.test(r.then.use) && landsLow(r.did) ? 'Not good enough: remove it with an Orb of Annulment, then '
              : /^Orb of Annulment$/i.test(r.then.use) ? 'Remove a mod with an Orb of Annulment, then '
              : r.then.far ? `Next, use ${r.then.use}, then more moves, then ` : `Next, use ${r.then.use}, then `;
            // A finish that needs one more orb says so first: "Next, use Orb of Annulment, then done".
            // Fracture first's step 0: the roll is only its first part. Its finish goes on to the lock-in's cards, never
            // straight to the next goal (a player's report, 2026-12-10: "Step done! Go on to goal 2" led to a card drawing
            // the mod fractured, with no Fracturing Orb on any card).
            if (r.kind === 'done' && more && lockIn) return (
              <>{then}<b className="fl-done">{then ? 'roll done.' : 'Roll done.'}</b> Now lock it in: continue to{' '}
                <button className="sc-link" onClick={press}>{lockFirst}</button></>
            );
            if (r.kind === 'done') return more
              ? <>{then}<b className="fl-done">{then ? `part ${nextPart - 1} done.` : `Part ${nextPart - 1} done!`}</b> <button className="sc-link" onClick={press}>{`Go on to part ${nextPart}`}</button>{later && <span>{` The ${later} comes after part ${nextPart}, if you still need it.`}</span>}{yoursToo(r)}{lowToo(r)}</>
              : <>{then}<b className="fl-done">{then ? 'done!' : 'Done!'}</b> <button className="sc-link" onClick={press}>See your finished item</button></>;
            if (onWhite(r) && !startWhite) return <>{then}{then ? 'start over on a new white base. For its plan, choose ' : 'Start over on a new white base. For its plan, choose '}<b>A plain white base</b> at the top of the page.</>;
            if (onWhite(r) && !overCard(r)) return <>{then || <>{anewWords(lead.node, r.item)} </>}<button className="sc-link" onClick={press}>{then ? 'start over on a new base' : 'Start over on a new base'}</button></>;
            // In one-step view a start over keeps its card (the maintainer's pick "A", 2026-12-10): the item as the
            // roll leaves it, one line on why, and a button where the other results say where they go on.
            if (overCard(r)) {
              // Why, in the roll's own words: no slot left for a wanted mod, or a wanted mod that landed too low.
              // The low roll is read off the item: the words name the mods taken off too, and "Skill Speed removed" beside a low
              // Cold Resistance once said a mod that blocks Skill Speed had landed (2026-12-29).
              const low = lowOn(r);
              const why = roomWhy(r).trim() || (low ? (look.anyTier?.(low.words, low.side) ? `A different mod that blocks ${low.said} landed.` : `${low.said} landed below your tier.`) : '');
              // The solver takes a start over only where it costs less than any repair: an Annulment could often still save the
              // item, so never "can’t reach the goal" (2026-12-29). Each sentence is a text node of its own, translated as one.
              const white = onWhite(r);
              const first = !white && fromFirst(r);
              const bone = roomBy(r) ? boneResultWords(wasOn(), boneEnd(r), mates(r).map(boneEnd), yours).trim() : '';
              // A wanted mod the bone took off is part of the reason, beside whatever landed; a miss is said only with no other reason.
              // One okay mod off a full side for another: nothing lost and nothing missed, only still no slot. Over half of a glove's tries
              // started over from there without a reason (2026-12-30).
              const said = why ? `${/^You lost /.test(bone) ? `${bone} ` : ''}${why}` : bone || (roomBy(r) ? roomWhy(r, true).trim() : '');
              // A Forgemark marks an item with none of the wanted mods, so it is always in the first level, which never said why it was given up.
              const firstWhy = said || firstLock(lead.node, r.item);
              const cheaper = <>{said && `${said} `}{anewWords(lead.node, r.item)}</>;
              const line: ReactNode = white ? <>{cheaper} {againWords('redo part 1', look.base)} {'The button opens the plan for it, in place of this one.'}</> : buyAgain ? cheaper : first ? <>{cheaper} {againWords(redo ?? '', look.base)}</> : redo ? `${said ? `${said} ` : ''}${redo.charAt(0).toUpperCase()}${redo.slice(1)}, then come back to the start of this part.`
                : li === 0 ? <>{firstWhy && `${firstWhy} `}{`Set this item aside and take a new white ${look.base}.`}</>
                : cheaper;
              const go = white ? 'Start over on a new base' : buyAgain ? words('buy.another') : first ? firstWords : redo ? 'Back to the start' : li === 0 ? `Start over at ${N(li)}.1` : 'Start over on a new base';
              return (
                <div className="fl-over">
                  <span className="fl-over-why">{line}</span>
                  <button type="button" className="fl-over-go" onClick={(e) => { e.stopPropagation(); press?.(); }}>
                    <span aria-hidden="true">↺ </span>{go}
                  </button>
                </div>
              );
            }
            if (buyAgain && (anew(r))) {
              // The orb the plan tries on it first is named, as below.
              return <>{roomWhy(r)}{then}<button className="sc-link" onClick={press}>{then ? words('buy.anotherAfter') : words('buy.another')}</button></>;
            }
            if (redo && anew(r)) {
              // The plan tries one more orb on it first: that orb is named (it said only to start over, 2026-12-30).
              if (then) return <>{roomWhy(r)}{then}<button className="sc-link" onClick={press}>start over on a new base</button></>;
              if (fromFirst(r)) return <>{roomWhy(r)}{againWords(redo, look.base)} <button className="sc-link" onClick={press}>{firstWords}</button></>;
              const back = <button className="sc-link" onClick={press}>back to the start</button>;
              return <>{roomWhy(r)}Start over: {redo}, then {back} of this part. Its cost is in this part’s average.</>;
            }
            if (anew(r)) {
              const back = <button className="sc-link" onClick={press}>back to the start</button>;
              const why = roomWhy(r);
              if (then) return <>{why}{then}<button className="sc-link" onClick={press}>start over on a new base</button></>;
              const lock = why ? '' : firstLock(lead.node, r.item);
              return li === 0 ? <>{why}{lock && `${lock} `}Take a new white base, {back}</> : <>{why}{anewWords(lead.node, r.item)} <button className="sc-link" onClick={press}>Start over on a new base</button></>;
            }
            /** The card a result leads to: the move made there, then its number to press. A result that needs a move first names that one. */
            const onTo = (to: string): ReactNode => {
              const card = <button className="sc-link" onClick={press}>{to.replace('-', '.')}</button>;
              return then ? <>{then}go to {card}</> : <>{`Next: ${moveAt.get(to) ?? 'step'}`} {card}</>;
            };
            if (r.toRow !== undefined && r.toRow !== ri) return onTo(spot(r.toRow));
            // Back to this row: the same item, or one that looks the same (cardRows.ts), so to the player the same item.
            if (r.toRow === ri || r.go.k === 'again') {
              // After another orb "the same orb" read as that one: "Remove a mod with an Orb of Annulment, then use the same orb again" (2026-12-30).
              if (then && r.toRow === ri && !locks) return onTo(spot(ri));
              const o = outcome(r);
              const changed = diffOf(o, r).some((l) => l.added || l.removed);
              // Behind the Lock what was used may be the other move, and the Lock is gone: the whole step again.
              const again = locks ? (then ? 'do this step again with a new Lock' : 'Do this step again with a new Lock') : !then ? 'Use the same orb again' : 'use the same orb again';
              return <>{then || `${againSaid(swappedSide(r.did), by(r).label, changed)} `}{press ? <button className="sc-link" onClick={press}>{again}</button> : again}</>;
            }
            if (r.toSpot) {
              const to = r.toSpot;
              const card = <button className="sc-link" onClick={press}>{to.replace('-', '.')}</button>;
              // Back on the first goal: every wanted mod is gone, so the craft starts over, on the item in hand.
              const back = r.go.k === 'level' && r.go.back;
              if (back && to.startsWith('1-')) return <>{then}{then ? 'start over with this item: go to ' : 'Start over with this item: go to '}{card}</>;
              return back ? <>{then}{then ? 'back to ' : 'Back to '}{card}{!then && ` ${`Next: ${moveAt.get(to) ?? 'step'}`}`}</> : onTo(to);
            }
            if (r.go.k !== 'level') return null;
            const { n, back } = r.go;
            return <>{then}{back ? 'back to ' : 'on to '}<button className="sc-link" onClick={press}>{`${n}.1`}</button></>;
          };
          /**
           * What to take of the three a Desecration shows, best first, above the results: on a phone it sat under all of
           * them, after it was needed. Its odds are of what you KEEP by the plan's rule (the offer cheapest to finish from),
           * not of what is offered. Without the rule a card that keeps a junk mod "≈100%" over a T1 wanted one reads as
           * broken (a player's report, 2026-11-20): it can be cheaper, because a desecrated junk mod comes off for sure with an
           * Omen of Light and frees the item to be desecrated again, while a wanted mod in that slot uses its one Desecration up.
           */
          const keepFor = (mv: Move, keeps: boolean, of: readonly Result[]): ReactNode => {
            const side = roomSide(mv.label);
            // A mod you asked for that the plan throws back: the card says so, and what it keeps the place for.
            const wants = new Set(unfilled.flatMap((g) => g.map((x) => named([modWords(x.text)]))));
            const asked = (r: Result): string[] => diffOf(outcome(r), r, r.did).filter((l) => l.added && wants.has(l.t)).map((l) => l.t);
            const folded = counted.filter((r) => of.some((x) => x.by === r.by));
            const whyOf = (rerolled: readonly string[], useless: readonly string[]): string | undefined => {
              const junk = useless.filter((t) => wants.has(t));
              return junk.length > 0 ? junkHere(junk, boneOnly) : rerollWhy(rerolled.filter((t) => wants.has(t)), boneOnly);
            };
            const was = side ? wasOn() : [];
            const diffs = side ? [] : of.map((r) => diffOf(outcome(r), r, r.did)), got = side ? of.map((r) => gainedOf(was, boneEnd(r))) : diffs.map((d) => d.filter((l) => l.added));
            // A low roll of a mod still missing, or of any the item lacks where a Flux finishes it (one resistance rolled low beside another
            // stops the Flux), where the plan has met one: it can land.
            const short = [...unfilled.flat(), ...(of.some((r) => r.fin?.flux) ? [...metLow.values()].filter((x) => !lead.node.present.some((y) => y.text === x.text)) : [])];
            const lows = saysUnwanted(unwanted, undefined) || /Ancient/.test(mv.label) ? [] : short.filter((x) => got.flat().some((l) => l.k === 'junk' && l.side === x.type) && metLow.has(`${x.type}|${x.text}`)).map((x) => lowLine(look, modWords(x.text), named, x.type));
            const last = neverKept(got, lows, of.map((r) => boneEnd(r).over === true));
            return side
              ? <div className="fl-keep">{boneNote(side, was, of.map(boneEnd), whyOf, yours, folded.map(boneEnd), last)}</div>
              // One result, and a wanted mod: the bone always shows it, beside two others you must not keep (a boss omen, 2026-12-30).
              : keeps && (of.length > 1 || got.flat().some((l) => l.k !== 'junk')) ? (
                <div className="fl-keep">
                  {keepNote(of.map((r, i) => ({ lines: diffs[i]!, what: r.what, left: leftOf(r), thrown: thrownBy(r) })), whyOf([...new Set(of.filter((r) => thrownBy(r) === true).flatMap(asked))], [...new Set(folded.flatMap(asked))]), canCome(last, diffs))}
                  <div>The odds below are of what you end up keeping.</div>
                </div>
              ) : null;
          };
          const heads = locks && lockHeads(locks, look);
          // The in-game overlay draws the card small: the item, the orb and a tile per result to click (OverlayStep.tsx).
          if (OVERLAY && !recipe.on) {
            const use = moveOf(lead);
            return (
              <li key={row.key} id={cardId(ri)} className="fl-step" {...(ri === 0 ? { 'data-level-start': N(li) } : {})}>
                <OverlayStep num={numOf(ri)} use={use} orb={<span className="sc-icons">{icons(lead.label)}</span>}
                  from={<MiniCard rarity={lead.node.rarity} base={look.base} lines={owned(linesOf(lead.node, notesOn(ri)))} art={look.art} sockets={look.sockets} />}
                  outs={(locks ? [...rs.filter((r) => r.by === 'shown'), ...rs.filter((r) => r.by !== 'shown')] : rs).map((r, i) => {
                    const o = outcome(r);
                    const shown = o.base ? o.lines : owned(diffOf(o, r, r.did), r);
                    const lines = o.base ? o.lines : changedLines(shown);
                    return {
                      key: String(i), ...(heads ? { group: r.by === 'shown' ? heads.shown : heads.other } : {}), pct: pct(r.p), p: r.p, tone: toneOf(toneIn(r), overCard(r), shown), act: dest(r),
                      words: lines.map((l) => l.t).join(', ') || r.what,
                      label: o.base ? (/^New /.test(o.base) ? o.base : `White ${o.base}`) : o.rarity === 'normal' ? 'White' : o.rarity === 'magic' ? 'Magic' : 'Rare',
                      card: <MiniCard rarity={o.rarity} base={o.base ?? look.base} lines={lines} art={look.art} sockets={o.base ? undefined : look.sockets} />,
                    };
                  })} />
              </li>
            );
          }
          return (
            <li key={row.key} id={cardId(ri)}
              className={`fl-step${here(ri) ? ' fl-here' : ''}${recipe.on && done ? ' fl-ticked' : ''}`}
              {...(ri === 0 ? { 'data-level-start': N(li) } : {})} {...(recipe.on ? { 'data-recipe-row': numOf(ri) } : {})}>
              <div className="fl-from">
                {recipe.on && (
                  <button type="button" className="fl-tick" aria-pressed={done} onClick={() => recipe.tick(tk, !done)}
                    aria-label={`Move ${numOf(ri)}: ${done ? 'Done, click to untick' : 'Done? Tick it when you have made this move'}`}
                    title={done ? 'Done. Click to untick.' : 'Tick when you’ve made this move'}>
                    <span className="fl-tick-box" aria-hidden="true">{done ? '✓' : ''}</span>{numOf(ri)}
                    <span className="fl-tick-word">{done ? 'Done' : 'Done?'}</span>
                  </button>
                )}
                {/* One card at a time, the card's number is in its heading ("Step 1.1"): said once. */}
                {(() => {
                  const says = [trail.whole ? numOf(ri) : '', ri === 0 && held > 0 ? (li === 0 ? 'your item' : 'your item so far') : '', row.states.length > 1 ? 'or one like it' : ''].filter(Boolean);
                  return says.length > 0 && <div className="fl-num">{says.map((s, i) => <span key={s}>{i ? ` · ${s}` : trail.whole ? s : s.charAt(0).toUpperCase() + s.slice(1)}</span>)}</div>;
                })()}
                {recipe.on
                  ? <p className="fl-on">{onWords(lead.node.rarity, inWords(owned(linesOf(lead.node, notesOn(ri)))))}{here(ri) && <b className="fl-here-tag"> · you are here</b>}</p>
                  : <MiniCard rarity={lead.node.rarity} base={look.base} lines={owned(linesOf(lead.node, notesOn(ri)))} art={look.art} level={look.itemLevel} caps={caps} sockets={look.sockets} />}
                {buy && !recipe.on && <BuyButton stage={part} nodeKeys={row.states.map((st) => st.node.key)} />}
                {recipe.on && Number.isFinite(lead.node.expectedCost) && lead.node.expectedCost > 0 && (
                  <p className="fl-left">{`About ${money(lead.node.expectedCost)} more from here, on average`}</p>
                )}
              </div>
              <div className="fl-orb">
                <span className="fl-plus">+</span>
                <span className="sc-icons">{icons(lead.label)}</span>
                {(() => {
                  const use = moveOf(lead);
                  // A card standing for several look-alike items explains the one it draws.
                  // Behind Hinekora's Lock, the card names the results to use the orb on and the move to make instead.
                  const does = besideBone(lockEffect(lead, look.essence) ?? effectOf(lead.label), lead.node);
                  const text = moveWhy({ node: lead.node, use, effect: does, money: together, nextUse: (l) => nextBestName(actionWords(l), lead, look), part: ofPart });
                  const cat = catalystsOf(lead.label);
                  return <><Why text={text}><b>{cat ? cat.orb : use}</b></Why>{cat && <CatalystSteps {...cat} lock={/Hinekora/.test(lead.label)} />}{does && (!recipe.on || locks || lead.label.endsWith(HINEKORA_LOCK)) && <span className="fl-effect">{does}</span>}</>;
                })()}
                <svg viewBox="0 0 60 14" width="60" height="14" aria-hidden="true"><path d="M2 7 H54 M48 2 L55 7 L48 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </div>
              {(() => {
                const listOf = (of: readonly Result[]) => (
                <ul className="fl-outs">
                  {of.map((r, i) => {
                    const o = outcome(r);
                    const act = dest(r);
                    // What the roll took off, struck through on the result's item; a new base keeps nothing of the old.
                    // What it added is marked NEW, so the roll reads at a glance.
                    const shown = o.base ? o.lines : owned(diffOf(o, r, r.did), r);
                    // The whole result is clickable; its link stays the button a keyboard reaches, and a click on
                    // the link itself is left to the link so the jump runs once.
                    return (
                      <li key={i} className={`fl-out fl-${toneIn(r)}${act ? ' fl-go' : ''}${overCard(r) ? ' fl-over-card' : ''}`}
                        // The chance's "why" button passes a plain click on: tapping the chance still follows the result.
                        {...(act ? { onClick: (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('button:not(.why)')) act(); } } : {})}>
                        <div className="fl-pct">
                          <Why text={chanceWhy({ r, part: ofPart, kind: toneIn(r), pct: pct(r.p), keeps: !!lead.node.keepsOne, lead: lead.node, others: lead.node.keepsOne ? mates(r).filter((x) => keeps(x).lost === keeps(r).lost) : rs, keep: (x) => keeps(x).name, money: together, why: roomWhy(r).trim() || undefined })}>{pct(r.p)}</Why>
                          {overCard(r) && <span className="fl-over-tag">Start over</span>}
                          {!recipe.on && <span className="fl-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(2, r.p * 100))}%` }} /></span>}
                        </div>
                        {recipe.on
                          ? <span className="fl-what">{inRow(r, shown)}</span>
                          : <MiniCard rarity={o.rarity} base={o.base ?? look.base} lines={shown} art={look.art} level={look.itemLevel} caps={caps} sockets={o.base ? undefined : look.sockets} />}
                        <div className="fl-next">{next(r)}</div>
                      </li>
                    );
                  })}
                  {of === rs && unlisted >= 0.001 && (
                    <li className="fl-out fl-rest">
                      <div className="fl-pct">{pct(unlisted)}</div>
                      <div className="fl-next">
                        Rolls the plan doesn’t list. If you get one, count the wanted mods on your item and find the step card with as many that looks like it, or paste the item under “An item I already have” for a plan of its own.
                      </div>
                    </li>
                  )}
                </ul>
                );
                if (locks && heads) {
                  const shown = rs.filter((r) => r.by === 'shown'), other = rs.filter((r) => r.by !== 'shown');
                  // Without the plan's table a finish both moves can make is one arrow, put under the orb.
                  const [its, rest] = [shown, other].map((of) => of.map((r) => r.fin?.node ?? r.item));
                  const meets = canMeet(locks, its, rest) || (shown.some((r) => r.kind === 'done' && !r.fin) && !finishOf?.lock?.(lead.node.key));
                  const sum = (of: readonly Result[]) => (meets ? undefined : pct(of.reduce((x, r) => x + r.p, 0)));
                  return (
                    <div className="fl-peeks">
                      {shown.length > 0 && <LockGroup head={heads.shown} icon={icons(locks.orb.label)} p={sum(shown)}>{listOf(shown)}</LockGroup>}
                      {other.length > 0 && <LockGroup head={heads.other} icon={icons(locks.other.label)} p={sum(other)} off={omensOff(locks)} meets={meets} note={keepFor(locks.other, /^Desecrat/i.test(locks.other.label), other)}>{listOf(other)}</LockGroup>}
                    </div>
                  );
                }
                const keep = keepFor(lead, lead.node.keepsOne === true, rs);
                const outs = listOf(rs);
                return keep ? <div className="fl-kept">{keep}{outs}</div> : outs;
              })()}
              {(() => {
                const fx = fracture?.get(lead.node.key);
                if (!fx) return null;
                if (fx === 'checking') return <div className="fx fx-wait">Checking whether a Fracturing Orb pays off on this item…</div>;
                return fx.saves > 0 ? <FracturePanel v={fx} lost={orbLostAfter(lead)} rarity={lead.node.rarity} base={look.base} art={look.art} money={money} named={named} part={ofPart} /> : null;
              })()}
              {buy && !recipe.on && <BuyPanel stage={part} nodeKeys={row.states.map((st) => st.node.key)} always={one !== undefined} />}
            </li>
          );
  };
  if (!rows.some((_, ri) => visible(ri))) return null;
  /** A card of a list of cards: past the first few, drawn as it nears the screen. */
  const lateRow = (ri: number, at: number): ReactNode => (
    <LateCard key={rows[ri]!.key} name={rows[ri]!.key} at={at} draw={() => drawRow(rows[ri]!, ri)}
      row={{ id: cardId(ri), ...(ri === 0 ? { 'data-level-start': N(li) } : {}), ...(recipe.on ? { 'data-recipe-row': numOf(ri) } : {}) }} />
  );
  return (
    <li className="lv-level">
      <div className={`lv-box${one === undefined ? '' : ' lv-one'}`}>
        {one !== undefined && trail.nav('top')}
        <header className="lv-head">
          {one !== undefined ? <span className="lv-stepno">Step {numOf(one)}</span>
            : <span className="lv-tag">{rows.length > 1 ? `Steps ${numOf(0)}–${numOf(rows.length - 1)}` : `Step ${numOf(0)}`}</span>}
          <b className="lv-title">{heading}</b>
          <span className="lv-meta">
            <span className="lv-pips" aria-hidden="true">
              {Array.from({ length: total }, (_, i) => <span key={i} className={i < has ? 'lv-pip lv-pip-on' : 'lv-pip'} />)}
            </span>
            <span>{`${has} of ${total} wanted mods`}</span>
            {/* Counted over every card with this many wanted mods, so it says which: beside one card it read as that card's own. */}
            <span className="lv-cost">{`${rows.length > 1 ? `Steps ${numOf(0)}–${numOf(rows.length - 1)} together` : 'This step'}: ${estimate ? '≈' : 'about '}${tries} ${tries === 1 ? 'try' : 'tries'}, about ${money(L.spend)}`}{after > 0 && `, with ${estimate ? '≈' : 'about '}${after} more ${after === 1 ? 'try' : 'tries'} after a start over`}</span>
          </span>
        </header>

        <ol className="fl">
          {one !== undefined ? drawRow(rows[one]!, one) : (recipe.on ? mainRows : rows.map((_, k) => k)).map(lateRow)}
          {recipe.on && fixRows.length > 0 && (
            <li className="fl-fixes">
              <details>
                {/* A count in the hundreds frightened more than it told (2026-12-05 walkthrough): shown only while it is small. */}
                <summary>{fixRows.length <= FIX_COUNT_SHOWN ? countWords('recipe.fixes', fixRows.length) : words('recipe.otherWays')}</summary>
                <ol className="fl">{fixRows.map(lateRow)}</ol>
              </details>
            </li>
          )}
        </ol>
        {one !== undefined && trail.nav('bottom')}
      </div>
      {!last && trail.whole && (
        <div className="lv-rail">
          <span className="lv-pill">↓ {wantNow.length ? `${named(wantNow)} landed: ` : ''}this item starts <button className="sc-link" onClick={() => goLevel(N(li + 1))}>{`step ${N(li + 1)}.1`}</button></span>
        </div>
      )}
      {last && trail.whole && <div className="lv-rail"><span className="lv-pill lv-pill-done">↓ {lockIn ? 'Rolled: now lock it in' : more ? `Part ${nextPart - 1} is done` : 'Finished'}</span></div>}
    </li>
  );
}

export type { MiniLine };
export type { Result };
export { MiniCard };

/**
 * The wanted mods the results of these cards' move add, each with how often. A finish is read off the items it really leaves: the
 * plan draws them all as one, so an orb that finishes on a Cold or a Lightning Resistance aimed for Cold alone (2026-12-29).
 */
function landsOf(states: readonly WalkStep[], finishOf: FinishOf | undefined): Map<string, number> {
  const lands = new Map<string, number>();
  const count = (n: EnginePolicyNode, text: string): number => n.present.filter((x) => x.text === text).length;
  for (const st of states) {
    const fins = finishOf?.(st.node.key) ?? [];
    const ends = [{ node: st.nextNode, chance: st.chance }, ...st.otherwise].flatMap((o) => (o.node?.isGoal && fins.length ? fins.map((f) => ({ node: f.node, chance: o.chance * f.share })) : [o]));
    // An okay mod has the words of every other one, so a second is told by how many the item holds. A resistance that counts for nothing
    // there (`extra`) is no wanted mod landed: over a low Cold Resistance, which no Exalted Orb can put right, a card said it aims for Cold.
    for (const { node: n, chance } of ends) if (n && !isStartOver(n)) for (const text of new Set(n.present.flatMap((x) => (x.extra ? [] : [x.text])))) {
      if (count(n, text) > count(st.node, text)) lands.set(modWords(text), (lands.get(modWords(text)) ?? 0) + chance);
    }
  }
  return lands;
}
/** The item a recipe row starts from, in a line: "Magic: 35% increased Movement Speed, Junk suffix". */
const onWords = (rarity: EnginePolicyNode['rarity'], lines: readonly MiniLine[]): string =>
  `Your item: ${rarity === 'normal' ? 'white' : rarity}${lines.length ? `, ${lines.map(lineWords).join(', ')}` : ', no mods'}`;

/** Sent before a jump from the end of one part to the next, so the next part can show the plan for an
 *  item with the Desecration used, or not, before the page scrolls to it. */
export const PART_DONE = 'plan:part-done';
/**
 * `from`: the step-1 state whose move finished the part (carry.ts `carriedIndex` reads the finished item from it).
 * `yours`: the wanted mod (its id) the player says the mod step 1 left "for step 2" is (carry.ts `taking`); the overlay may name several (`AND`).
 * `shown`: the junk on each side of the finish the result draws: which of the move's finishes it is (`carriedIndex`).
 */
export type PartDone = { readonly spent: boolean; readonly from?: string; readonly yours?: string; readonly shown?: Junk };

/** Jump to a card: in one-step view, to the whole box it sits in, so Back and Forward on top are in view too. */
function jumpCard(el: HTMLElement): void {
  // A card for a roll that goes wrong may be folded away (recipe view): open its fold first.
  const fold = el.closest('details');
  if (fold && !fold.open) fold.open = true;
  const box = el.closest<HTMLElement>('.lv-one');
  jumpTo(box ?? el);
}

/** Scroll to the card the next part's ladder shows, one at a time: any card of it, once it follows the player's item. */
function toShown(ladder: Element | null): boolean {
  const all = [...document.querySelectorAll('ol.lv')];
  const card = ladder ? all[all.indexOf(ladder) + 1]?.querySelector<HTMLElement>('.lv-one') : null;
  if (card) jumpTo(card);
  return !!card;
}

/** A new white base starts the whole plan again: scroll to its first card, the first level on the page. */
function goStart(): void {
  const el = document.querySelector<HTMLElement>('ol.lv .fl-step');
  if (el) jumpCard(el);
}

/** Scroll to the first row of a level, wherever on the page it is (a later part of the craft has its own ladder). */
function goLevel(n: number, spent?: boolean, from?: string, enter?: Omit<PartEnter, 'level'>, yours?: string, shown?: Junk): void {
  if (spent !== undefined) {
    window.dispatchEvent(new CustomEvent<PartDone>(PART_DONE, { detail: { spent, ...(from === undefined ? {} : { from }), ...(yours === undefined ? {} : { yours }), ...(shown ? { shown } : {}) } }));
  }
  if (enter) {
    const ev = new CustomEvent<PartEnter>(PART_ENTER, { detail: { ...enter, level: n }, cancelable: true });
    window.dispatchEvent(ev);
    if (ev.defaultPrevented) return;
  }
  const el = document.querySelector<HTMLElement>(`[data-level-start="${n}"]`);
  if (el) { jumpCard(el); return; }
  // A part with no plan has no card: its box says why. The button did nothing there (2026-12-29).
  const boxes = [...document.querySelectorAll<HTMLElement>('.s-result')];
  const box = boxes.find((b, i) => i > 0 && !b.querySelector('ol.lv') && boxes[i - 1]!.querySelector('ol.lv'));
  if (enter && box) jumpTo(box, 'start');
}

/** "Fracture here?": the item with each of its four mods locked, what each leaves to pay, and the verdict. */
export function FracturePanel({ v, lost, rarity, base, art, money, named, part }: {
  /** The card's own move can leave an item the orb no longer works on. */
  lost: boolean;
  v: FractureVerdict; rarity: EnginePolicyNode['rarity']; base: string; art?: string | undefined;
  money: (x: number) => string; named: (w: readonly string[]) => string;
  /** The part of the craft its costs finish, where another part follows. */
  part?: PartName | undefined;
}) {
  const end = toFinish(part);
  const lineOf = (s: FractureVerdict['locked'][number]['slot'], locked: boolean): MiniLine => ({
    t: s.kind === 'want' ? named([modWords(s.text)]) : `Junk ${s.side}`, k: s.kind, side: s.side, ...(locked ? { fractured: true } : {}),
  });
  return (
    <div className="fx">
      <div className="fx-head">
        {/* One string a sentence: cut up by its costs, it stayed in English in every language (2026-12-30). */}
        <b>Fracture here?</b> {`A Fracturing Orb (about ${money(v.orb)}) locks one of these four mods at random, for good.`}
        {' '}<b className="fx-save">{`It saves about ${money(v.saves)} on average.`}</b>
        <p className="fx-when">{lost
          ? 'Use it instead of the move above, not after it: that move can leave fewer than four mods the orb can lock.'
          : 'Use it instead of the move above.'}</p>
      </div>
      <ul className="fx-outs">
        {v.locked.map((o, i) => (
          <li key={i} className="fl-out">
            <div className="fl-pct">25%</div>
            <MiniCard rarity={rarity} base={base} art={art} lines={bySide(v.locked.map((x, j) => lineOf(x.slot, j === i)))} />
            <div className="fl-next">{o.slot.kind === 'junk' ? 'Junk locked: ' : ''}{`then about ${money(o.cost)} ${end}`}</div>
          </li>
        ))}
      </ul>
      <p className="fx-sum">{`Without the orb: about ${money(v.asIs)} ${end}. With it: about ${money(v.withOrb)} (the orb, plus the average of the four).`}</p>
    </div>
  );
}
