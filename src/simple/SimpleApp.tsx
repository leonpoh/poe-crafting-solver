import { createContext, Fragment, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BaseStepCard, FinishCard, FluxCard } from './QualityCards.tsx';
import { qualityStart, skillStart } from './qualityCards.ts';
import { perBasePrice, runesPrice, startOverCost } from '../lib/newBase.ts';
import { runesUsed } from '../lib/runesUsed.ts';
import { plainBase } from '../lib/plainBase.ts';
import { newBases, qualityPlan, omenRaise, qualitySource, topQuality, usualQuality, type QualityPlan } from '../lib/qualityPlan.ts';
import { NewBaseQuality, QualityBox, QualityStepCard, qualityLine } from './QualityStep.tsx';
import { tierNumbers } from '../lib/modTemplate.ts';
import { raiseRange, raisedBy, reachesTier, type Raise } from './raised.ts';
import { DEFAULT_MAX_QUALITY, catalystPriceKey, catalystsToReach, maxQualityOf, omenMultiplier, qualityBonusOf, takesCatalysts } from '../../packages/engine/src/quality.ts';
import { flushSync } from 'react-dom';
import type { Engine } from '../lib/engine.ts';
import { loadEngine, listBases, priceBasis, routeFor } from '../lib/engine.ts';
import type { RouteTable } from '../../packages/optimizer/src/markovRoute.ts';
import { voidTier } from '../../packages/optimizer/src/flux.ts';
import { forgetOwnOptions, keepOwnOptions, takeOwnOptions } from './exampleOptions.ts';
import { DESECRATIONS, NEW_CRAFT_OPTIONS, gatedKey, optionsOf, weighingKey, withOrbOptions, type OrbOptions } from './orbOptions.ts';
import { finishReader, realIn } from './realFinish.ts';
import { heldDone } from './heldDone.ts';
import { echoesPriceOf, replayFrom, wholeBuys } from './wholeBuys.ts';
import { NEW_BASE, partCosts, type WithBase } from './partCosts.ts';
import { CostRows, PartCosts, type CostRow } from './PartCosts.tsx';
import { countedSlots, markedUse, wantedCount } from './cardWords.tsx';
import { carriedIndex, carriedStep, carriedValues, drawable, endingsOnce, knownEndings, nextTask, startsOf, type Ending, type Junk, type Starts } from './carry.ts';
import { knownOver, overOnce, withTrueRestart } from './trueRestart.ts';
import { onTrueTable } from './trueTable.ts';
import { lookUp, recall, remember, sendPlan } from './serverCache.ts';
import { createSolver, solve, isAppUpdated, isCancelled, type SolveHandle } from '../lib/engineClient.ts';
import { currentText, inRow } from '../lib/gameText.ts';
import { afterPreview, barPercent, parallelSolvers, runInLanes, searchFraction, stepsProgress } from './parallel.ts';
import type { SolveProgress, SolveRequest, SolveResult } from '../lib/solve.ts';
import type { EnginePolicyNode,
  EngineMarkovResult, EngineMod, EnginePlan, EngineResult, ExistingItem, ItemModInput, TargetInput,
} from '../lib/engineTypes.ts';
import { readPastedItem, itemModsFrom, type PasteRow } from '../lib/pasteItem.ts';
import { englishItemText } from '../lib/itemTextLang.ts';
import { parseItemText } from '../../packages/engine/src/parseItem.ts';
import baseArt from '../../data/simple/base_art.json';
import { tradeUrl } from '../lib/tradeLink.ts';
import { whiteBaseSearch } from '../lib/gearTrade.ts';

/** A currency item's picture (orb, omen, bone), when the art list has it. */
const currencyArt = currencyArtUrl;

/** The things a move uses, as small pictures with their names on hover. */
function Icons({ names, size = 28 }: { names: readonly string[]; size?: number }) {
  const shown = names.map((n) => ({ n, src: currencyArt(n) })).filter((x) => x.src);
  if (shown.length === 0) return null;
  return (
    <span className="s-icons" aria-hidden="true">
      {shown.map((x) => <img key={x.n} src={x.src} alt="" title={x.n} width={size} height={size} loading="lazy" />)}
    </span>
  );
}

/** A base's picture, loaded from where the community data project publishes the game's art. */
const artOf = (name: string | undefined): string | undefined => {
  const path = name ? (baseArt.art as Record<string, string>)[name] : undefined;
  return path ? `${baseArt.host}${path}` : undefined;
};
import type { Rates } from '../lib/currency.ts';
import { moneyTogether, moneyWords } from './money.ts';
import { START_OVER, describeItem } from '../lib/stateWords.ts';
import { RUNES, runePriceKey, runesFor, runesOfMods, withRunes } from '../../packages/engine/src/runes.ts';
import { runesInText } from './pastedRunes.ts';
import { ALLOWED_PREFIX_MOD, ALLOWED_SUFFIX_MOD, comesFractured, roomierBy } from '../../packages/engine/src/comesFractured.ts';
import { DEFAULT_LIMITS, limitsOf, magicLimits } from '../../packages/engine/src/item.ts';
import { familiesOf, modTierWeight } from '../../packages/engine/src/pool.ts';
import { readAgainst as readAgainstData, withoutTree } from './readAgainst.ts';
import { PlanMap } from './PlanMap.tsx';
import { ClearFirst, StartWhite, WholeKept, keptFlag } from './ladderContext.ts';
import { LevelLadder, PART_DONE, type PartDone } from './LevelLadder.tsx';
import { withOthers, type Did } from './cardFacts.ts';
import { namedBetween } from './cardResults.ts';
import { planView } from './planView.ts';
import { PLAN_GOTO, gotoCard, inOverlay, watchCopies, type PlanGoto } from '../overlay/overlayEvents.ts';
import { appOpener } from '../overlay/inApp.ts';
import { OverlayBridge } from '../overlay/OverlayBridge.tsx';
import { OldOverlayNote } from '../overlay/OldOverlayNote.tsx';

/** Inside the in-game overlay app: the page shows only the step cards, under the overlay's strip (overlayEvents.ts). */
const OVERLAY = inOverlay();
// An item the player copies while the plan still loads is kept for the strip, which shows only once it has.
if (OVERLAY) watchCopies();
import { currencyArtUrl, socketFillUrl } from './art.ts';
import { holdFractureChecks, useFractureChecks, type FractureContext } from './useFracture.ts';
import type { ItemLook } from './StateStrip.tsx';
import { lowTwin } from './lowRoll.ts';
import { laterSide } from './laterSide.ts';
import { stageCaps, stageRunes, suffixesWithout } from './stageCaps.ts';
import { stageSockets } from './sockets.ts';
import { SocketStep } from './SocketStep.tsx';
import type { MiniLine } from './MiniCard.tsx';
import { ItemCard, fillValues, type CardItem, type CardLine } from './ItemCard.tsx';
import { RecipeHead, RecipeLayout, usePlanView } from './RecipeLayout.tsx';
import { ModBrowser } from './ModBrowser.tsx';
import { ItemUnread, NoModFound } from './NothingFound.tsx';
import { openLines, stillOpen, turned, TwoWaysNote, withOther, type OpenLine } from './TwoWaysNote.tsx';
import { readableNow, usePasteLanguages, whenReadable } from './pasteLang.ts';
import { chanceWords, itemsOf, levelsOf, lowerFirst, modName, modWords, namedStep, playsFracturingOrb, recipeLines, saidOf, setBoneKind, movesOf, shoppingList, walkOf, walkthrough, withCleanItem, wordLines, LADDER_CARDS } from './words.ts';
import { desecrationBoneFor } from '../../packages/engine/src/probability.ts';
import { hiddenTwin, perfectTwinsOf, twinOf, twinsOf, twinTier, withTwins } from './essenceTwins.ts';
import { abyssMarkKeys, craftedLocked, emotionKeys, emotionSlot, notFromEssence, splitCraftedSlot, type EmotionSlot } from './craftedSlot.ts';
import { ELEMENTS, maxOf, membersOf, pseudoTargets, type Element } from './pseudo.ts';
import { budgetFor, chanceWithin, craftCosts, inTen } from './budget.ts';
import { BoughtOr, boughtWords, BuyOffers, BuyProvider, PartFold, StartCard, useBought, useBuyAgain, useRuneBought, useStartsBought } from './BuyInstead.tsx';
import { OTHERS_ON_FRACTURED, wantsForged } from './boughtBases.ts';
import { ANNUL, ClearBought } from './ClearBought.tsx';
import { boxText, FillPrice, GetFiller, useFiller } from './FillPrice.tsx';
import { bestUnit, readPrice } from './boughtBases.ts';
import { perUnit } from './PriceBox.tsx';
import { inDivine as inDiv, keptField, typedField, typedParts } from './priceField.ts';
import { PriceFieldBox } from './PriceFieldBox.tsx';
import { impossible } from './impossible.ts';
import { lockedMods, wantLocked, type LockAsk } from './lockedWanted.ts';
import { keepMods, offeredMods } from './keepMods.ts';
import { BasePicker } from './BasePicker.tsx';
import { EXAMPLES, type Example } from './examples.ts';
import { RecipeLibrary } from './RecipeLibrary.tsx';
import { AtlasView } from './AtlasView.tsx';
import { SiteNav } from './SiteNav.tsx';
import { JumpStrip } from './JumpStrip.tsx';
import { CalmSwitch } from './Calm.tsx';
import { useWaystonesOpen } from './waystoneView.ts';
import { reportSeen } from './libraryData.ts';
import { CreatorBanner } from './CreatorBanner.tsx';
import { DiscordBanner } from './DiscordBanner.tsx';
import { ProfitOnDiscord } from './ProfitOnDiscord.tsx';
import { countVisit, creatorOf } from './creatorRef.ts';
import { countReturn, isLiveSite } from './visitId.ts';
import { STEP, useVisitSteps, visitSteps } from './visitSteps.ts';
import { useFailedText } from './failedText.ts';
import { looseItem } from './looseLines.ts';
import { searchTexts } from './looseMatch.ts';
import { searchAnyLanguage } from './searchLang.ts';
import { PAGE_TITLE } from './Pitch.tsx';
import { LONG_RUN_MS, clock, playDone, primeSound } from './doneSound.ts';
import { SoundToggle } from './SoundToggle.tsx';
import { Calculating, HeldSteps, SearchBar } from './HeldPlan.tsx';
import { Walkthrough, tourSeen, type TourName } from './Walkthrough.tsx';
import { craftTargets, recipeCraft, type RecipeCraft } from './recipes.ts';
import { leaveLibrary, useLibraryOpen, useProfitView, useSavedView } from './libraryView.ts';
import { useExtensionOpen } from './extensionView.ts';
import { ToolsView } from './ToolsView.tsx';
import { TipsView } from './TipsView.tsx';
import { TIPS_HASH, openTips, useTipsOpen } from './tipsView.ts';
import { OverlayPrompt } from './OverlayPrompt.tsx';
import { jumpTo } from './jump.ts';
import { useAnswerInView } from './answerInView.ts';
import { markOverlayGot, overlayDeepLink } from './overlayDownload.ts';
import { gameTier, type GameTier } from '../lib/gameTier.ts';
import { calm } from './Calm.tsx';
import { forgetOpened, keepOpened, openedHere, type OpenedLink } from './historyEntry.ts';
import { LEFT_OUT, OPEN_FROM_PARAM, PLAN_PARAM, PLAN_PATCH_BEFORE, TODAY_PARAM, asSaved, loadPlan, savePlan, stageKey, type SharedPlan, type SharedStage } from './sharePlan.ts';
import { servedToday } from './todayPlan.ts';
import { BASE_PLACEHOLDER_DIV, CRAFT_KEY, NEW_CRAFT_SPARE, SHARE_PARAM, craftLink, decodeCraft, encodeCraft, fingerprint, linkedPayload, readStored, writeStored, type SharedCraft } from './share.ts';
import { essenceFirst, ordersToTry as chooseOrders, placesOf, type Order } from './orders.ts';
import { handOver, landsForNext, partsFit, type Part } from './handOver.ts';
import { asideOf, heldPartTwo, mayBeDearer, shapeOf, type AsideOrder } from './newBasePlans.ts';
import { fractureRoll, fractureShape, stepZeroCost, stepZeroPrices, stepZeroSpread, type StepZero } from './fractureFirst.ts';
import { savedFracture, savedRestart, stepZeroOnly, todayZero, stepTwoBeforeGroups } from './savedFracture.ts';
import { twinFinder } from './jobTwins.ts';
import { mineKey, readSaved, toggleMine } from './libraryBrowse.ts';
import { plainFirst, startTier } from './modPick.ts';
import { partOf, REDO_WORDS, type Redo, type StageSpec } from './stageSpec.ts';
import { baseRows, FindBases, type BaseRow, type FindBasesProps, type InUse } from './FindBases.tsx';
import { FractureChoice, type FractureRow, type PlanNow } from './FractureChoice.tsx';
import { plansFor } from './boughtPlans.ts';
import { StepZeroHint, StepZeroWays, type ZeroPrices } from './StepZeroWays.tsx';
import { boughtWayPlan, type BoughtWay } from './stepZeroWays.ts';
import { compareBases, type BaseResult } from './compareBases.ts';
import { assemble, withoutStartOver, redoCost, restartable, splitStepTwos, weighsRestarts, type StageJob } from './restartStep.ts';
import { ModPickRow, RarestToggle, RarityLine, RarityNote, useModChances } from './ModRarity.tsx';
import { modChance, rarestFirst } from './rarity.ts';
import type { AlsoPaid } from './buyInstead.ts';
import { isRuneLast, pickLast, runeLastApplies, suffixRuneOf } from './runeLast.ts';
import { beaten } from './planSkip.ts';
import { isLockOrder, lockLost, lockSpent, roundParts, type LockOrder } from './otherLocks.ts';
import { OKAY_TEXT, okayShare } from '../lib/okayMods.ts';
import { avoidView, keepAvoid, keptAvoid, okayTargets, roomFor, type AvoidList, type Side } from './avoidMods.ts';
import { AvoidMods, OkayCheck } from './AvoidMods.tsx';
import { NONE_CROSSED, UnwantedWords, type CrossedOut } from './unwantedWords.ts';
import { heldMods, isRow, positionsOf, tier1Positions, withoutTarget } from './positions.ts';
import { TranslationNotice, rich, useI18n } from './I18n.tsx';
import { ResultWorth } from './ResultWorth.tsx';
import { STAT_QUALITY, boxStats, modMovesStats, numbersIn, orBetter, type StatMod } from './itemStatLines.ts';
import { LANGS, type Msg } from '../lib/i18n.ts';
import { ReportBug } from './ReportBug.tsx';
import { SourceCredit } from './SourceCredit.tsx';
import { BUG_REPORT_URL, PROFIT_CRAFTS_URL, SITE_DISCORD_URL } from './community.ts';
import { leanGraph, withFields, withGraph } from '../lib/leanPlan.ts';

// ── Settings ────────────────────────────────────────────────────────────────

/**
 * No clock on a solve this tab runs. The server ignores this (it sets its own, `server/solveJob.mjs`), so it
 * only paces the solves this tab runs itself when every server worker is busy. It used to be one minute, a
 * cap that existed to spare a server; on the player's own machine it only turned big crafts into "too big to
 * work out", handed to the server that had just said it was busy. The player ends a long one with Stop.
 * Whoever runs the site can still set a cap: VITE_SOLVE_SECONDS in .env (unset = no limit).
 */
const SOLVE_SECONDS = Number(import.meta.env.VITE_SOLVE_SECONDS);
const SOLVE_MILLIS = Number.isFinite(SOLVE_SECONDS) && SOLVE_SECONDS > 0 ? SOLVE_SECONDS * 1000 : Infinity;
/** Value-iteration sweeps, as the server allows (solveJob.mjs). The solver's own 100k ran out on a 3×T1 craft
 *  in 40 s and came back a bound; 10M is hours of work, and keeps the progress bar moving on a slow craft. */
const SOLVE_SWEEPS = 10_000_000;

interface Target {
  readonly modId: string;
  readonly tierDisplay: number;
  /** A group of interchangeable mods shares a slot id; `need` is how many of them the item needs. */
  readonly slot?: number;
  readonly need?: number;
  /** A pseudo resistance (pseudo.ts): every member of its slot carries it; the slot is drawn as one line. */
  readonly pseudo?: { readonly el: Element; readonly min: number };
  /** Not named by the player: a mod left okay in "Mods you don't want" (avoidMods.ts), drawn as "Any okay prefix". */
  readonly okay?: true;
}

/** The craft as it was asked, as far as its cards name things: the mods with their tiers, the base, and the sides with mods crossed out. */
interface AskedCraft {
  readonly targets: readonly Target[]; readonly mods: ReturnType<typeof offeredMods>; readonly modById: ReadonlyMap<string, EngineMod>;
  readonly baseId: string; readonly level: number; readonly name: string | undefined; readonly crossed: CrossedOut;
}
/** The mod a fracture-first plan locks, and its step 0 (the roll's solve and the step priced from it). */
/** A plan that sockets the suffix rune last (runeLast.ts): the rune, the other runes, the limits without it, the mod left for step 3. */
interface RuneLast {
  readonly rune: string; readonly without: string[]; readonly limitsWithout: { prefixes: number; suffixes: number }; readonly last: Target;
}
/** What a fracture-first plan's steps are built from. */
interface LockedMod { readonly target: Target; readonly zero: StepZero; readonly roll: SolveRequest }
interface FractureLock extends LockedMod {
  readonly rolled: SolveResult;
  /** Read back from a saved plan (savedFracture.ts): step 0's answer as it stands, the whole step priced. */
  readonly step0?: SolveResult;
}
interface StageResult {
  readonly spec: StageSpec; readonly result: SolveResult; readonly carry?: Carry;
  /** A carried step drawn from the clean Rare step 1 is asked for (`carry`): what its later tries are counted from (`levelsOf`). */
  readonly clean?: EngineMarkovResult;
  /** A carried step that starts over, as solved: its table before each start over cost what it really does (trueRestart.ts). What is played out reads it. */
  readonly solved?: EngineMarkovResult;
  /**
   * Step 2's route from the item a step-1 card finishes as, when step 2 could not be priced from all of step 1's
   * endings (`carry` unset: some ending is no state of step 2's table). Display only: the cost stays the clean Rare's.
   */
  readonly fromEnding?: Carry['fromEnding'];
}
/** Step 2 priced from every way step 1 can end (carry.ts), rather than from a clean Rare. */
interface Carry {
  /** How often step 1 ends with its Desecration spent, and what step 2 costs then and otherwise. */
  readonly spent: number;
  readonly costSpent?: number;
  readonly costFresh?: number;
  /** How often step 1 leaves junk on the side step 2 works on. */
  readonly junk: number;
  /** The plan drawn starts from step 1's most likely ending; true when that is not the clean Rare. */
  readonly likelyDiffers: boolean;
  readonly likelySpent: boolean;
  /** Step 1's likeliest ending has no whole route to draw, so the plan drawn starts from the clean Rare. */
  readonly drawnClean?: true;
  /** The item was pasted with a desecrated mod, so `spent` counts its own mod still on it, not a Desecration step 1 used. */
  readonly ownMark?: true;
  /** `junk` is prefixes while this part aims for a suffix (a rune socketed last's part 3). */
  readonly junkPrefix?: true;
  /**
   * Step 2 drawn twice when step 1 sometimes spends the Desecration and sometimes doesn't: once from the
   * likeliest ending with it spent, once from the likeliest without. The two plans differ (one can still
   * desecrate), so the page lets the player pick the one that matches the item they hold.
   */
  readonly cases?: readonly CarryCase[];
  /**
   * Step 2's route drawn from the item a step-1 card finishes as (`carriedIndex`): what "Go on to goal N" opens,
   * so the next card holds the item the player has. `undefined` for a key that is not this plan's step 1; `null`
   * when step 2 has no whole route from that item to draw; `'done'` when that item is already step 2's finished item
   * (a mod step 1 left "for step 2" was the last one wanted). `yours`: a wanted mod's id, the mod step 1 left "for
   * step 2" read as that one (carry.ts `taking`). `shown`: which of the move's finishes (`carriedIndex`).
   */
  readonly fromEnding?: ((key: string, yours?: string, shown?: Junk) => Pick<EngineMarkovResult, 'nodes' | 'edges'> | null | undefined | 'done') & {
    /** Whether step 2's plan throws that item away: no route to draw from it, but a move to say. `exact`: see `carriedIndex`. */
    readonly over?: (key: string, yours?: string, shown?: Junk, exact?: boolean) => boolean;
  };
}
/** One way step 1 can end, and step 2's plan from there. */
interface CarryCase {
  readonly spent: boolean;
  /** How often step 1 ends this way (all endings of this kind together). */
  readonly prob: number;
  /** Step 2's plan from this case's likeliest ending, its cost the average over the case's endings. */
  readonly markov: EngineMarkovResult;
}

/**
 * Step 2 of a one-side-at-a-time craft, priced from where step 1 actually ends.
 *
 * Step 2 is solved from a clean Rare with the step-1 mods. Step 1 can instead end with its Desecration
 * spent (an item holds one desecrated mod) or with junk on the other side. Both solved tables are on the
 * page, so step 2 is read at every ending step 1 reaches, weighted by how often it ends there, and its
 * route is drawn from the most likely ending. Left as it was when either table is missing or an ending is
 * not a state of step 2's lattice.
 */
/**
 * Work out, a few rounds at a time, the endings of every big step 1 among `plans` that `carryOver` does not
 * know yet, and how often a big step 2 starts over; `then` runs after each one, to draw the plan again carried. Resolves
 * when all are known (or `keepGoing` turns false). On a white Quarterstaff with seven T1 mods this took 49 s of frozen page at once.
 */
function carryLater(plans: readonly PlanResult[], keepGoing: () => boolean, then: () => void): Promise<void> {
  const walk = async (p: PlanResult): Promise<void> => {
    let starts: Starts | undefined;
    for (const i of carriedSteps(p)) {
      const [t1, t2] = p.stages.slice(i - 1, i + 1).map((st) => (st.result.markov.bound === 'exact' ? st.result.markov.routes : undefined));
      if (!t1 || !t2) return;
      const from = starts;
      const walks = [...(knownEndings(t1, from) ? [] : [() => endingsOnce(t1, keepGoing, from)]), ...(knownOver(t2) ? [] : [() => overOnce(t2, keepGoing, nextTask)])];
      await Promise.all(walks.map(async (w) => { if (await w() && keepGoing()) then(); }));
      if (!keepGoing()) return;
      // Three steps: the middle one ends where it does from where the first leaves the item, a walk of its own.
      if (p.stages[i + 1]) starts = startsOf(t1, t2) ?? undefined;
    }
  };
  return Promise.all(plans.map(walk)).then(() => undefined);
}

/**
 * The steps of a plan carried from the one before: each but the first. Never one after fracture first's step 0: that starts from
 * the fractured Rare, not from where the roll ends. A rune socketed last (runeLast.ts) has two of them; its middle step read as if
 * the first left a clean item until 2026-12-30.
 */
const carriedSteps = (p: PlanResult): number[] => p.stages.flatMap((_, i) => (i > 0 && !p.stages[i - 1]!.spec.zero ? [i] : []));

/**
 * Step 2's route from the item a step-1 card (of table `t1`) finishes as: what "Go on to goal N" opens. `undefined`
 * for a key that is not of `t1`; `null` when step 2 has no whole route from that item.
 */
function routesFrom(eng: Engine, t1: RouteTable, s2: EngineMarkovResult): NonNullable<Carry['fromEnding']> {
  const t2 = s2.routes!;
  // Only a route is kept per item: the page asks for each as the player finishes step 1, never all at once.
  const routes = new Map<number, Pick<EngineMarkovResult, 'nodes' | 'edges'> | null>();
  const over = (key: string, yours?: string, shown?: Junk, exact?: boolean): boolean => {
    const i = carriedIndex(t1, key, t2, yours, shown, exact);
    return typeof i === 'number' && t2.actions[t2.act[i]!]?.currency === 'restart';
  };
  return Object.assign<NonNullable<Carry['fromEnding']>, { over: typeof over }>((key, yours, shown) => {
    const i = carriedIndex(t1, key, t2, yours, shown);
    if (i === undefined || i === null) return i;
    if (t2.goal[i] === 1) return 'done';
    if (!routes.has(i)) {
      const r = i === t2.restartIdx ? s2 : drawable<EngineMarkovResult>(routeFor(eng, s2, t2.keys[i]!));
      // Kept packed when big (`leanGraph`): a spread or `{ nodes: r.nodes }` would hold it unpacked for good.
      routes.set(i, r ? (r === s2 ? r : leanGraph(r)) : null);
    }
    return routes.get(i)!;
  }, { over });
}

/** Each step 2 as last carried, and the step 1 it was carried from (`carryOver`). */
const carriedKept = new WeakMap<SolveResult, { readonly eng: Engine; readonly s1: SolveResult; readonly spec: StageSpec; readonly s2: StageResult }>();

function carryOver(eng: Engine, plan: PlanResult): PlanResult {
  let stages = plan.stages;
  for (const i of carriedSteps(plan)) {
    const [a, b] = [stages[i - 1]!, stages[i]!];
    // Carried once per pair of answers: every plan on the page is read again each time any step lands, and a big one
    // takes about a second to carry, the page standing still for it.
    const was = carriedKept.get(b.result);
    const hit = was && was.eng === eng && was.s1 === a.result && was.spec === b.spec ? was.s2 : undefined;
    const s2 = hit ?? carryAfresh(eng, a, b, i > 1 ? stages[i - 2] : undefined);
    if (s2 === b) continue;
    // Left as it was, it is asked again: a big step 1's endings may only be known later (`carryLater`).
    if (!hit) carriedKept.set(b.result, { eng, s1: a.result, spec: b.spec, s2 });
    stages = stages.map((x, k) => (k === i ? s2 : x));
  }
  return stages === plan.stages ? plan : { ...plan, stages };
}

/** A step as the hand-over reads it (handOver.ts). */
const partIn = ({ spec, result }: Pick<StageResult, 'spec' | 'result'>): Part => ({ req: spec.req, title: spec.title.k, tossed: setAsideFirst(result.markov) });

/** `s2` from where `s1` really leaves the item, itself carried from `s0` where it is a middle step; `s2` as it is where that can't be read. */
function carryAfresh(eng: Engine, s1: StageResult, s2: StageResult, s0?: StageResult): StageResult {
  const m1 = s1.solved ?? s1.result.markov;
  const t1 = m1.routes;
  const t2 = s2.result.markov.routes;
  if (!t1 || !t2 || m1.bound !== 'exact' || s2.result.markov.bound !== 'exact') return s2;
  // A middle step starts where the one before leaves the item, so it ends elsewhere than from the clean Rare.
  const starts = s1.carry && s0?.result.markov.routes ? startsOf(s0.result.markov.routes, t1) ?? undefined : undefined;
  // A big step 1 has its endings worked out in turns (`carryLater`), and is carried once they are known; so has a big
  // step 2 how often it starts over.
  const over = knownOver(t2);
  const hand = over && handOver({ ...partIn(s1), routes: t1 }, { ...partIn(s2), routes: t2 }, starts, (side) => okayShare(eng, s2.spec.req, side));
  if (!over || !hand) return s2;
  // Some ending is no item step 2 can price (a step-1 essence copy beside a rolled mod of its family, 2026-12-10):
  // the cost stays the clean Rare's, but "Go on to goal N" still opens step 2 drawn from the item clicked, where it can.
  if (hand === 'unread') return { ...s2, fromEnding: routesFrom(eng, t1, s2.result.markov) };
  const { ends, at, side: other } = hand;
  // The library's cards and a shared link's preview add the plan up with this same sum (fillCore.mjs `cheapestWay`).
  const side = { bound: m1.bound, routes: t1, flux: m1.flux, starts, more: s1.carry && s1.result.markov.expectedCost - m1.expectedCost };
  const carried = carriedStep(side, s2.result.markov, hand.asOkay ? ends : undefined);
  if (!carried) return s2;
  const { cost, restart } = carried;
  // Where the plan starts over, back to where step 1 really ends: every item costs what that makes it (trueRestart.ts).
  const solved = s2.result.markov;
  const table = restart ? withTrueRestart(t2, over, restart.more, restart.redo) : t2;
  const own = table === t2 ? solved : onTrueTable(solved, table);
  const values = carriedValues(table, ends, at, s1.result.markov.flux);
  const avg = (pick: (k: number) => boolean): number | undefined => {
    let p = 0; let c = 0;
    ends.forEach((e, k) => { if (pick(k)) { p += e.prob; c += e.prob * values[k]!; } });
    return p > 0 ? c / p : undefined;
  };
  const spentAt = (k: number) => ends[k]!.flag !== 'none';
  const otherJunk = other === 'suffix' ? (e: Ending) => e.js : (e: Ending) => e.jp;
  const likely = at[0]!;
  const likelyDiffers = likely !== t2.restartIdx;
  // A route from an ending can stop short of the finished item (`drawable`): it draws no steps, so the clean
  // Rare's plan is drawn instead (the maintainer's call, 2026-11-20), and the note says so.
  const whole = drawable<EngineMarkovResult>;
  const route = likelyDiffers ? whole(routeFor(eng, own, t2.keys[likely]!)) : null;
  const costSpent = avg(spentAt);
  const costFresh = avg((k) => !spentAt(k));
  let carry: Carry = {
    spent: ends.reduce((a, e) => a + (e.flag !== 'none' ? e.prob : 0), 0),
    ...(costSpent === undefined ? {} : { costSpent }),
    ...(costFresh === undefined ? {} : { costFresh }),
    junk: ends.reduce((a, e) => a + (otherJunk(e) > 0 ? e.prob : 0), 0),
    // Part 3 of a rune socketed last adds a suffix, and part 2 left its suffixes full: what it leaves is a prefix, not on "this side".
    ...(s2.spec.title.k === 'stage.rl3' ? { junkPrefix: true } : {}),
    likelyDiffers: route !== null, likelySpent: ends[0]!.flag !== 'none', ...(heldMarked(s1) ? { ownMark: true as const } : {}),
    ...(likelyDiffers && route === null ? { drawnClean: true } : {}),
  };
  // Step 2's plan from one of step 1's endings. A playout (what to buy, the spread of costs) was played
  // from the clean Rare, so it is kept only for a plan drawn from there.
  const from = (k: number, value: number): EngineMarkovResult | null => {
    const i = at[k]!;
    const base = own;
    // `withFields`/`withGraph`, never a spread: a spread reads the graph and keeps it unpacked (`leanPlan.ts`).
    if (i === t2.restartIdx) return withFields(base, { expectedCost: value });
    const r = whole(routeFor(eng, base, t2.keys[i]!));
    if (!r) return null;
    return withGraph(base, r, { expectedCost: value }, ['replay']);
  };
  const caseOf = (spent: boolean, value: number | undefined): CarryCase | null => {
    const k = ends.findIndex((e) => (e.flag !== 'none') === spent);
    const prob = ends.reduce((a, e) => a + ((e.flag !== 'none') === spent ? e.prob : 0), 0);
    const m = k >= 0 && value !== undefined && prob >= 0.005 ? from(k, value) : null;
    return m ? { spent, prob, markov: m } : null;
  };
  carry = { ...carry, fromEnding: routesFrom(eng, t1, own) };
  const both = [caseOf(true, costSpent), caseOf(false, costFresh)];
  if (both[0] && both[1]) carry = { ...carry, cases: both as CarryCase[] };
  const from2 = s2.spec.req.kind === 'lab' ? s2.spec.req.from : undefined;
  const place = from2 && ('item' in from2 ? from2.item : from2);
  const replay = replayFrom(eng.data, solved, t2, ends, at, s1.result.markov.flux, cost, restart, place && echoesPriceOf(eng.prices, eng.data, place));
  const patch = { expectedCost: cost, ...(replay ? { replay } : {}) };
  const markov = route ? withGraph(own, route, patch) : withFields(own, patch);
  return { ...s2, result: { ...s2.result, markov }, carry, clean: own, ...(table === t2 ? {} : { solved }) };
}

/** The orders in English, for the problem report the maintainer reads; the page says them in its language (`order.*`). */
const ORDER_WORDS: Record<Order, string> = {
  whole: 'All at once', prefixes: 'Prefixes first', suffixes: 'Suffixes first', fracture: 'Fracture first',
  runeLastPrefixes: 'Prefixes first, rune socketed last', runeLastSuffixes: 'Suffixes first, rune socketed last',
};
/**
 * One way of doing the craft, solved: its stages in order. `superseded`: a step 2 solved first and replaced by a
 * cheaper one that can start over (restartStep.ts), kept so a shared plan still answers every step the craft asks.
 */
interface PlanResult { readonly order: Order; readonly stages: readonly StageResult[]; readonly superseded?: readonly SharedStage[] }

/** What a solved order costs on average: every stage's best plan added up; Infinity when a stage has none. */
function planTotal(p: PlanResult): { cost: number; floor: boolean; ceiling: boolean } {
  let cost = 0;
  let floor = false;
  let upper = false;
  for (const st of p.stages) {
    const m = st.result.markov;
    if (!m.applicable || !m.feasible || !Number.isFinite(m.expectedCost)) return { cost: Infinity, floor, ceiling: false };
    cost += m.expectedCost;
    if (m.bound === 'lower') floor = true;
    if (m.bound === 'upper') upper = true;
  }
  // As the headline reads it (Total): one part a floor makes the sum a floor; otherwise any part a ceiling makes it one.
  return { cost, floor, ceiling: !floor && upper };
}

/** From this many wanted mods at tier 1, the popup is titled a big craft and can't be turned off (the maintainer's call, 2026-12-03). */
const BIG_CRAFT_TIER1 = 6;
/** Set to '0' when the player ticked "Don't ask again" on the popup before a small craft. */
const ASK_RUN_KEY = 'poe2htc.simple.askRun.v1';
/**
 * How long a craft takes to work out, by how many wanted mods ask for tier 1: a ROUGH ESTIMATE, the maintainer's call
 * (2026-12-03), and said so in the popup. Anchors: a white wand with 2 tier 1 mods took about a minute; a white Shrine
 * Sceptre with 6 took 15 minutes (the maintainer's PC) to 25 (headless Chromium, 4 cores) to its first plan; a white
 * Quarterstaff with 7 took 25 to 45 minutes (2026-11-19 to 11-22).
 */
const SOLVE_TIME_BY_TIER1 = ['seconds', 'seconds', 'minute', 'some', 'ten', 'twenty', 'thirty', 'hour'] as const;
/** The fewest tier 1 mods for which the held card says how long a craft this size usually takes ("a few minutes"). */
const USUAL_FROM_TIER1 = 3;
function solveTimeKey(tier1: number): string {
  return `run.time.${SOLVE_TIME_BY_TIER1[Math.min(tier1, SOLVE_TIME_BY_TIER1.length - 1)]!}`;
}
/** How many wanted mods ask for tier 1 (the best tier), a group counted by how many of them the item needs. */
const bigCraftTier1 = tier1Positions;
/** The estimate's words for no tier 1 mod and for one; more are counted. */
const ESTIMATE: Readonly<Record<number, string>> = { 0: 'run.estimateNone', 1: 'run.estimateOne' };
/** A tier as a report writes it: nothing is better than tier 1. */
const orBetterWords = (tier: number): string => (tier === 1 ? '1' : `${tier} or better`);
/** A saved plan to show for this craft. */
interface Preset { readonly id: string; readonly plan: SharedPlan; readonly today?: boolean;
  /** Set once the page reads its price boxes at the plan's own day's rates (`run`): told whether the plan was shown. */
  readonly atItsRates?: (shown: boolean) => void }

/** The cheapest plan shown; `extra`: what a plan costs besides its steps that another may not (its bases' quality). */
function cheapest(plans: readonly PlanResult[], extra: (p: PlanResult) => number = () => 0): PlanResult | undefined {
  const cost = new Map(plans.map((p) => [p, planTotal(p).cost + extra(p)]));
  return [...plans].sort((a, b) => cost.get(a)! - cost.get(b)!)[0];
}

// ── Reading pasted text ─────────────────────────────────────────────────────

/** Read a paste; if it has no item header, read its lines against the chosen base (readAgainst.ts). */
const readAgainst = (eng: Engine, text: string, baseId: string, level: number, runes: readonly string[]) => readAgainstData(eng.data, text, baseId, level, runes);
/** The pasted item the player starts from, once its text names a base. */
const readStart = (eng: Engine, text: string, baseId: string, level: number, runes: readonly string[]) =>
  (text.trim() && (readPastedItem(eng.data, text) || looseItem(eng.data, englishItemText(text)).baseName !== undefined) ? readAgainst(eng, text, baseId, level, runes) : null);


/** "Boots_dex_int" → "Boots · Evasion + Energy Shield"; real game names are kept. */
const ATTR: Record<string, string> = { str: 'Armour', dex: 'Evasion', int: 'Energy Shield' };
const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
/**
 * The picker's words for a base. A ring or amulet whose implicit moves its slots (a Dusk Amulet holds four
 * prefixes and two suffixes, `apply_limits.mjs`) is named by its category and its slots, so it sorts beside
 * the plain row and says why it is a row of its own: "Amulets · 4 prefixes + 2 suffixes (Dusk)".
 */
function pickerLabel(b: { id: string; name: string }, eng: Engine): string {
  const raw = eng.data.bases.get(b.id);
  if (raw?.limits && raw.category !== 'Jewels' && raw.id !== raw.category) {
    const kind = raw.category.replace(/s$/, '');
    const names = (raw.bases ?? []).map((n) => n.replace(new RegExp(` ${kind}$`), '')).join(', ');
    return `${raw.category} · ${plural(raw.limits.prefixes, 'prefix', 'prefixes')} + ${plural(raw.limits.suffixes, 'suffix', 'suffixes')} (${names})`;
  }
  return baseLabel(b.id, b.name);
}
function baseLabel(id: string, name: string): string {
  if (name !== id.replace(/_/g, ' ')) {
    const names = name.split(', ');
    return names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : name;
  }
  const parts = id.split('_');
  const attrs = parts.filter((p) => ATTR[p]);
  const kind = parts.filter((p) => !ATTR[p]).join(' ').replace('OneHand', 'One-Hand').replace('TwoHand', 'Two-Hand');
  return attrs.length ? `${kind} · ${attrs.map((a) => ATTR[a]).join(' + ')}` : kind;
}

// ── The app ─────────────────────────────────────────────────────────────────

export function SimpleApp() {
  const { t } = useI18n();
  const [eng, setEng] = useState<Engine | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  useEffect(() => { loadEngine().then(setEng, (e: unknown) => setLoadError(String(e))); }, []);
  if (loadError) return <div className="s-page"><p className="s-error">{t('load.error', { error: loadError })}</p></div>;
  if (!eng) return <div className="s-page"><p className="s-muted">{t('load.loading')}</p></div>;
  return <Planner eng={eng} />;
}

/** How the mod search names where a mod comes from (its catalog key); a plain rolled one says nothing. */
const SOURCE_TAG: Partial<Record<EngineMod['source'], string>> = {
  desecrated: 'tag.desecrated', perfect: 'tag.perfect', alloy: 'tag.alloy',
};

function Planner({ eng }: { eng: Engine }) {
  const T = useI18n();
  // `t` names a target throughout this component, so its words are always `T.t` here.
  const bases = useMemo(() => listBases(eng.data), [eng]);
  const sheetRates: Rates = useMemo(() => priceBasis(eng).rates ?? {}, [eng]);
  const sheetAsOf = useMemo(() => priceBasis(eng).asOf?.slice(0, 10), [eng]);
  /** A shared plan on screen (sharePlan.ts): its id, and the prices it was worked out on, which it is shown at. */
  const [shown, setShown] = useState<{ id: string; asOf?: string; rates: Rates } | null>(null);
  /** The saved plan this one was opened from, shown as saved or at today's prices: what My crafts opens again. */
  const [openedPlan, setOpenedPlan] = useState<string | undefined>(undefined);
  const rates: Rates = shown ? shown.rates : sheetRates;
  const divine = rates.divine ?? 0;
  // The rates a typed trade price is read with (PriceCheck.tsx: divine orbs), and the sheet's other orbs.
  const fillerOn = useFiller();
  const listingRates = useMemo(() => ({ ...rates, orbs: eng.prices.currency }), [rates, eng]);
  const pricesAsOf = shown ? shown.asOf : sheetAsOf;
  const league = useMemo(() => priceBasis(eng).league, [eng]);

  // The craft this page opens on: a shared link's (`?c=`), else the one this device last had, else a blank one.
  const [opened] = useState(() => {
    // The link in the address bar, else the one this history entry was opened from (Forward, or a refresh).
    const code = linkedPayload();
    const [plan, from] = [linkedPayload(window.location.search, PLAN_PARAM), linkedPayload(window.location.search, OPEN_FROM_PARAM)];
    const link: OpenedLink | null = code === null ? (window.location.hash.length > 1 ? null : openedHere())
      : { c: code, ...(plan ? { plan } : {}), ...(from ? { from } : {}), ...(linkedPayload(window.location.search, TODAY_PARAM) === '1' ? { today: true as const } : {}) };
    if (link) return { from: 'link' as const, link, read: decodeCraft(link.c, eng.data), planId: link.plan ?? null, today: !!link.today };
    const kept = readStored(CRAFT_KEY);
    return { from: 'kept' as const, link: null, read: kept ? decodeCraft(kept, eng.data) : null, planId: null, today: false };
  });
  const init: SharedCraft | undefined = opened.read?.craft;
  /** What the page says about the craft it opened: a shared one, and any mods the link named that are gone. */
  const [openNote, setOpenNote] = useState<Msg[] | null>(() => {
    if (opened.from !== 'link') return null;
    if (!opened.read) return [{ k: 'open.unreadable' }];
    const n = opened.read.dropped;
    // Opened from the library or My crafts (RecipeLibrary's links carry `from`): say so, not "a shared craft".
    const from = opened.link.from;
    return [{ k: from === 'library' ? 'open.library' : from === 'mine' ? 'open.mine' : 'open.shared' }, ...(n ? [{ k: 'open.dropped', n }] : [])];
  });

  const [startMode, setStartMode] = useState<'white' | 'paste'>(init?.startMode ?? 'white');
  const [baseId, setBaseId] = useState(init?.baseId ?? 'Boots_dex_int');
  const [level, setLevel] = useState(init?.level ?? 82);
  /** The item level box as typed: it may be empty or half-typed while the player edits it. */
  const [levelText, setLevelText] = useState(String(init?.level ?? 82));
  const [startText, setStartText] = useState(init?.startText ?? '');
  const [targetText, setTargetText] = useState('');
  /** The game base a pasted target names ("Runeforged Cryptic Leggings"), shown on its cards. */
  const [pastedBase, setPastedBase] = useState<{ id: string; name: string } | null>(
    init?.baseName ? { id: init.baseId, name: init.baseName } : null);
  /** The mods the player named. What is planned (`targets`) adds the mods left okay for the other slots (avoidMods.ts). */
  const [named, setTargets] = useState<Target[]>(() => (init?.targets ?? []).map((t) => ({ ...t })));
  /** The pasted item's fractured mods the page added to the list by itself (lockedWanted.ts). */
  const [lockedAdded, setLockedAdded] = useState<readonly string[]>([]);
  /** Lines of the pasted target no mod of this base (with its runes) matches at that value. */
  const [unread, setUnread] = useState<string[]>([]);
  const [twoWays, setTwoWays] = useState<OpenLine[]>([]);
  /** What the last base picked could not take over from the one before (keepMods.ts), until the next craft. */
  const [notKept, setNotKept] = useState<{ readonly mods: readonly Target[]; readonly runes: readonly string[] } | null>(null);
  const [runes, setRunes] = useState<string[]>(() => [...(init?.runes ?? [])]);
  // A kept or shared craft's box as the player left it: the box starts at the placeholder, so an empty one was
  // emptied on purpose (a base they own) and stays empty rather than putting 1 divine back into every cost.
  const [basePrice, setBasePrice] = useState(() => (init ? keptField(init.baseDiv, init.baseTyped) : inDiv(BASE_PLACEHOLDER_DIV)));
  const [spare, setSpare] = useState(init?.spare ?? NEW_CRAFT_SPARE);
  /** "Anything except mods I don't want" (avoidMods.ts): the list and the base it is for, null while another choice is on. */
  const [avoidOn, setAvoidOn] = useState<{ readonly base: string; readonly list: AvoidList } | null>(init?.avoid ? { base: init.baseId, list: init.avoid } : null);
  const [split, setSplit] = useState<'auto' | 'prefixes' | 'suffixes'>(init?.split ?? 'auto');
  // The extra options (orbOptions.ts): off for a new craft, as saved for a kept or shared one.
  const [fracture, setFracture] = useState(init?.fracture ?? NEW_CRAFT_OPTIONS.fracture);
  const [whittle, setWhittle] = useState(init?.whittle ?? NEW_CRAFT_OPTIONS.whittle);
  const orbOpts: OrbOptions = { fracture, whittle };
  /** "Quality you want" as typed; empty: the usual one (qualityPlan.ts `usualQuality`). */
  const [quality, setQuality] = useState(init?.quality === undefined ? '' : String(init.quality));
  /** The wanted mods' numbers are also given with that quality on. */
  const [countQuality, setCountQuality] = useState(true);
  const [search, setSearch] = useState('');

  /** The search under way: its bar, when it started (the held card's clock) and how long a craft this size usually takes. */
  const [running, setRunning] = useState<{ stage: number; of: number; p: SolveProgress | null; since: number; usual: string | null } | null>(null);
  /** The step being worked on, in words (HeldPlan.tsx's "Now:"), and how many steps are done of how many. */
  const [runNow, setRunNow] = useState<readonly Msg[]>([]);
  const [runCount, setRunCount] = useState<Msg | null>(null);
  const [plans, setPlans] = useState<PlanResult[]>([]);
  // The walkthrough (Walkthrough.tsx). `intro` starts by itself on a first visit to the plain page: never over a
  // shared plan, a library link or a creator's link, whose visitor came to see a plan. `follow` once a plan that can
  // be crafted along is on screen.
  const [tour, setTour] = useState<TourName | null>(() =>
    opened.from !== 'link' && !creatorOf(window.location.search) && window.location.hash === '' && !tourSeen('intro') ? 'intro' : null);
  // A listed creator's link (creatorRef.ts): read before the link is taken out of the address bar, counted once.
  const [creator] = useState(() => ({ who: creatorOf(window.location.search), craft: linkedPayload() !== null }));
  /** The page opened on the library, Waystones or another of its pages (`#library`), not on the form. */
  const [landedElsewhere] = useState(() => window.location.hash.length > 1);
  const [creatorHidden, setCreatorHidden] = useState(false);
  useEffect(() => (creator.who ? countVisit(creator.who, creator.craft) : undefined), [creator]);
  // Returning visitors (visitId.ts): this browser's random id, once a day, on the real site only.
  useEffect(() => (isLiveSite(window.location.hostname) ? countReturn() : undefined), []);
  /** The words before the progress bar, said in the page's language when drawn. */
  const [runLabel, setRunLabel] = useState<readonly Msg[]>([]);
  /** The second round is running (restartStep.ts): the plan on screen is final unless a step 2 that can start over beats it. */
  const [checking, setChecking] = useState(false);
  /** Further mods a fracture-first plan could lock are still being priced (otherLocks.ts). */
  const [checkingLocks, setCheckingLocks] = useState(false);
  /** Every step of the first round is back: the plan on screen is final as it stands (the second round can only
   *  swap in a cheaper step 2, and "putting the steps together" only re-reads it), so it can be shared. */
  const [firstRoundDone, setFirstRoundDone] = useState(false);
  /** Every round of the search is over (only "putting the steps together" may be left): until then the steps are held
   *  back (HeldPlan.tsx), since the first plan found can cost far more than the one the search ends on. */
  const [settled, setSettled] = useState(true);
  // While a craft is worked out here, closing or refreshing the tab throws the unfinished steps away: the browser
  // asks first ("Leave site?", in its own words). Not in the overlay, whose window closes with the game.
  const working = !!running && !OVERLAY;
  useEffect(() => {
    if (!working) return undefined;
    const ask = (e: BeforeUnloadEvent): void => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [working]);
  /** The player pressed Stop while the search still ran: the plan on screen is the best found so far, not the final one. */
  const [stoppedEarly, setStoppedEarly] = useState(false);
  const [solveError, setSolveError] = useState<Msg | string | null>(null);
  /** What the shown results were worked out for: the craft's inputs, the item cards, and the first base's price. */
  const [solved, setSolved] = useState<{ key: string; start: CardItem; end: CardItem; firstBase: number | undefined; owned: boolean;
    /** Where a pasted item's plan starts when it is set aside (newBasePlans.ts). */
    white: { readonly start: CardItem; readonly base: number | undefined };
    /** What the cards name their mods and base from: the craft as it was asked, whatever is changed after. */
    asked: AskedCraft } | null>(null);
  /** Where this run's answers came from: already checked on the server (another player's browser solved it
   *  first), or worked out on this computer, whose white-base plans go up to be checked and shared. */
  const [source, setSource] = useState<{ cached: number; here: number } | null>(null);
  /** The player's budget (optional): the results say how often the craft finishes within it. */
  const [budget, setBudget] = useState(() => keptField(init?.budgetDiv ?? '', init?.budgetTyped));
  const resultsRef = useRef<HTMLElement | null>(null);
  const handle = useRef<Pick<SolveHandle, 'cancel'> | null>(null);
  const stopped = useRef(false);
  const runIdRef = useRef(0);
  /** The craft's link code as of the last render, for the library's count (`reportSeen`): `run` is declared above it. */
  const craftCodeRef = useRef('');

  // The item you start from, when pasted.
  // An item copied off a site or typed out counts too, once it names its base (looseLines.ts).
  // Read with the runes the item names, as the target is, so a rune's own mods (Chronomancy…) are read.
  const readable = usePasteLanguages(startText, targetText);
  const startReading = useMemo(() => (startMode === 'paste' ? readStart(eng, startText, baseId, level, runes) : null),
  // eslint-disable-next-line react-hooks/exhaustive-deps -- readable: another language's words have loaded (pasteLang.ts)
  [eng, startMode, startText, baseId, level, runes, readable]);
  const effectiveBase = startMode === 'paste' && startReading?.baseId ? startReading.baseId : baseId;
  const effectiveLevel = startMode === 'paste' && startReading?.level ? startReading.level : level;

  /** The plan from a bought base the player put on screen (FindBases.tsx), for the craft `key` was worked out for. */
  const [using, setUsing] = useState<{ readonly key: string; readonly which: InUse; readonly plan: PlanResult; readonly first: number; readonly start: CardItem;
    /** Step 0's item bought on step 0 itself (StepZeroWays.tsx), at this price, in the plan with this lock. */
    readonly zero?: { readonly way: BoughtWay; readonly price: number } } | null>(null);
  /** The prices typed on step 0, for the craft and lock they were typed for. */
  const [zeroTyped, setZeroTyped] = useState<{ readonly key: string; readonly prices: ZeroPrices }>({ key: '', prices: {} });
  /** The craft "Start from a bought base?" was opened for from step 0, which otherwise stands in for it. */
  const [otherBases, setOtherBases] = useState('');

  useAnswerInView(!!running && !settled, plans.length > 0, resultsRef);
  // Step 2 priced from where step 1 ends, recomputed whenever a stage lands (the server finishes some later).
  const shownPlans = useMemo(() => plans.map((p) => carryOver(eng, p)), [eng, plans]);
  const compared = shownPlans.filter((p) => !p.stages.some((s) => s.result.markov.reason === LEFT_OUT));
  // The search offers the base's desecrated mods too (Spirit Reservation Efficiency on a helmet, say):
  // the planners reach them with a Desecration and a boss omen, and a pasted target already reads them.
  // Perfect-essence mods likewise (Mark of the Abyssal Lord, 30% Movement Speed on boots): the planners
  // place one with a Perfect Essence on a Rare, which removes a random mod as it adds its own.
  // And the Altered Collarbone's Genesis Tree mods (amulets, rings, belts), labelled with their bone: the
  // solver plans them with that bone, at an assumed weight (apply_altered.mjs).
  // And the Bloodforged suffixes a Bloodvial makes (1.0's Reforging Bench), labelled with their vial.
  const mods = useMemo(() => offeredMods(eng.data, effectiveBase, runes), [eng, effectiveBase, runes]);
  setBoneKind(desecrationBoneFor(eng.data.bases.get(effectiveBase)?.category ?? ''));
  /** A jewel: nobody publishes its roll weights, so every one is taken as equal (`assumedWeights`). */
  const jewel = eng.data.bases.get(effectiveBase)?.category === 'Jewels';
  /** A ring or belt the Genesis Tree grew (`apply_genesis.mjs`): its tree mods' odds are estimates, said on screen. */
  const genesis = eng.data.bases.get(effectiveBase)?.genesis;
  const genesisBelt = eng.data.bases.get(effectiveBase)?.category === 'Belts';
  const modById = useMemo(() => new Map([...mods.prefixes, ...mods.suffixes].map((m) => [m.id, m])), [mods]);
  /** How rare each listed mod is at any tier, on a clean item of this base, level and runes (rarity.ts). */
  const allMods = useMemo(() => [...mods.prefixes, ...mods.suffixes], [mods]);
  const chances = useModChances(eng.data, effectiveBase, effectiveLevel, runes, allMods);
  const [rarest, setRarest] = useState(false);
  /** What the "Fracture here?" checks need: the base's mods, a target's text, and the orb's price. */
  const fractureCtx: FractureContext = useMemo(() => {
    const orb = (eng.prices.currency as Record<string, number | undefined>)['fracturing'];
    return { mods, textOf: (id: string) => modById.get(id)?.text ?? eng.data.mods.get(id)?.text ?? '', ...(orb ? { orb } : {}) };
  }, [eng, mods, modById]);
  /** The pseudo resistances this base offers: an element some two or more of its mods give. */
  const pseudoChoices = useMemo(() => {
    const list = [...mods.prefixes, ...mods.suffixes];
    return ELEMENTS.map((el) => ({ el, members: membersOf(list, el) })).filter((x) => x.members.length >= 2);
  }, [mods]);
  const pseudoMembers = (el: Element) => pseudoChoices.find((x) => x.el === el)?.members ?? [];
  /** A pseudo target's slot, rebuilt for a new number: each member at the tiers that reach it. */
  const pseudoSlot = (el: Element, min: number, slot: number): Target[] =>
    pseudoTargets(pseudoMembers(el), min).map((t) => ({ ...t, slot, need: 1, pseudo: { el, min } }));
  const addPseudo = (el: Element): void => {
    if (named.some((t) => t.pseudo?.el === el)) return;
    const max = maxOf(pseudoMembers(el));
    const slot = Math.max(0, ...named.map((t) => t.slot ?? 0)) + 1;
    setTargets([...named, ...pseudoSlot(el, Math.min(el === 'Chaos' ? 20 : 30, max), slot)]);
  };
  const setPseudoMin = (slot: number, el: Element, min: number): void => {
    const max = maxOf(pseudoMembers(el));
    const next = pseudoSlot(el, Math.max(1, Math.min(min, max)), slot);
    const at = named.findIndex((t) => t.slot === slot);
    const rest = named.filter((t) => t.slot !== slot);
    setTargets([...rest.slice(0, at), ...next, ...rest.slice(at)]);
  };
  /** A mod's words as the page shows them (`modName`), and one tier's numbers, with the quality on where `raised`. `modText` is the key the plan's texts are matched by. */
  const nameOf = (id: string): string => { const m = modById.get(id) ?? eng.data.mods.get(id); return m?.text ? modName(m) : id; };
  const rangeOf = (m: EngineMod, x: EngineMod['tiers'][number], raised = 0): string =>
    tierNumbers(x.text ?? m.text, x.values.map((v) => raiseRange(v, raised)), (a, b) => T.t('range.pair', { a, b }));
  const modText = (id: string): string => modWords(modById.get(id)?.text ?? eng.data.mods.get(id)?.text ?? id);
  const sideOf = (id: string): 'prefix' | 'suffix' | undefined => modById.get(id)?.type ?? eng.data.mods.get(id)?.type;
  /** Wanted mods as one line of text each: a total resistance by its number. */
  const leftWords = (list: readonly Target[]): string[] => list.map((t) => (t.pseudo ? `${T.t('group.atLeast')} ${t.pseudo.min}% ${t.pseudo.el} Resistance` : nameOf(t.modId)));
  const fitRunes = useMemo(() => {
    const b = eng.data.bases.get(effectiveBase);
    return b ? runesFor(b) : [];
  }, [eng, effectiveBase]);

  // Read the target paste into target rows (and runes it names).
  /** What lockedWanted.ts asks of the page: the mods it lists for the item's base, and whether a list can be made at all. */
  const lockAsk = (r: ReturnType<typeof readStart>): LockAsk => {
    const id = r?.baseId ?? baseId;
    const { prefixes, suffixes } = offeredMods(eng.data, id, runes);
    const all = [...prefixes, ...suffixes];
    return { mods: all, possible: (list) => impossible({ data: eng.data, prices: eng.prices, baseId: id, level: r?.level ?? level, runes, mods: all, targets: list, textOf: modText }) === undefined };
  };
  /** The player pastes, or edits, the item they start from: its fractured mods are wanted, as nothing takes them off. */
  const pasteText = useRef(startText);
  const takeLocks = (text: string): void => {
    const r = readStart(eng, text, baseId, level, runes);
    const next = wantLocked(named, lockedAdded, r, lockAsk(r));
    if (next.targets !== named) setTargets(next.targets);
    setLockedAdded(next.added);
  };
  // As the page is by then: a mod added while another language's words were loading went again when they came (2026-12-31).
  const takeLocksNow = useRef(takeLocks);
  useEffect(() => { takeLocksNow.current = takeLocks; });
  const changeStart = (text: string): void => {
    setStartText(text);
    pasteText.current = text;
    whenReadable(text, () => {
      // Another language's words can load after the next paste.
      if (pasteText.current === text) takeLocksNow.current(text);
    });
  };
  const readTarget = (text: string): void => {
    // Read here, not taken from the last render: the words that let the held item be read may have loaded since (2027-01-01).
    const held = startMode === 'paste' ? readStart(eng, startText, baseId, level, runes) : null;
    const onBase = held?.baseId ?? baseId, atLevel = held?.level ?? level;
    // A plain item held can't become one the Genesis Tree grew: a wanted copy's tree mods are then said to be unread.
    const heldPlain = held?.baseId !== undefined && eng.data.bases.get(onBase)?.genesis === undefined;
    const r = readAgainstData(heldPlain ? withoutTree(eng.data) : eng.data, text, onBase, atLevel, runes);
    if (!r) { visitSteps.problem('unread'); setSolveError({ k: 'err.notItem' }); return; }
    setSolveError(null);
    setNotKept(null);
    if (r.baseId && startMode === 'white' && r.baseId !== baseId) setBaseId(r.baseId);
    // Only a paste with its own item header names a base. Bare mod lines are read against a stand-in name,
    // so they keep the base the player picked.
    if (readPastedItem(eng.data, text)) setPastedBase(r.baseId && r.baseName ? { id: r.baseId, name: r.baseName } : null);
    // Runes ticked here stay ticked where the text can't say what is socketed (bare lines), or holds a mod only one of them gives.
    const said = runesInText(text, eng.data.bases.get(r.baseId ?? onBase));
    const header = readPastedItem(eng.data, text) !== null;
    const needed = runesOfMods(eng.data.mods, r.rows.flatMap((row) => row.modId ?? row.assumed?.modId ?? []));
    const socketed = [...new Set([...said, ...runes.filter((id) => !header || needed.includes(id))])];
    setRunes(socketed);
    // A line the text leaves open (two mods print it alike) still becomes a target, as its first
    // candidate (`PasteRow.assumed`): the player sees it in the list and can swap it.
    // Potent Liquid Contempt's "+1 allowed" mod is a means, not a target: no plan aims for it, so it is said to be unread.
    const wanted = r.rows.filter((row) => row.modId === undefined || (row.modId !== ALLOWED_SUFFIX_MOD && row.modId !== ALLOWED_PREFIX_MOD));
    const settled = wanted.filter((row) => row.assumed);
    // An essence mod that also rolls is listed (and kept) as the rolled one; the solve asks for either.
    // Looked for on the base the paste brings along: on the one picked before, a ring's Essence Life found no rolled one (2027-01-01).
    const on = offeredMods(eng.data, startMode === 'white' && r.baseId ? r.baseId : onBase, socketed);
    const list = [...on.prefixes, ...on.suffixes];
    const asTarget = (row: PasteRow): { modId: string; tierDisplay: number } => {
      const t = { modId: row.assumed!.modId, tierDisplay: row.tierDisplay ?? row.assumed!.best };
      const mod = list.find((m) => m.id === t.modId);
      const twin = mod?.source === 'essence' ? twinOf(mod, list) : undefined;
      const tier = mod && twin ? twinTier(mod, t.tierDisplay, twin) : undefined;
      return twin && tier !== undefined ? { modId: twin.id, tierDisplay: tier } : t;
    };
    const asked: Target[] = settled.map(asTarget);
    setTwoWays(openLines(r.twoWays, asTarget));
    // The item it is made from keeps its fractured mods, whether or not the pasted target has them.
    const withLocks = startMode === 'paste' ? wantLocked(asked, [], held, lockAsk(held)) : { targets: asked, added: [] };
    setTargets(withLocks.targets); setLockedAdded(withLocks.added);
    // Say which lines were not read, rather than leave them off the list in silence.
    setUnread([...r.unresolved, ...r.rows.filter((row) => !row.assumed || !wanted.includes(row)).map((row) => row.lines.join(' / '))]);
  };
  // As the page is by then, as `takeLocksNow`.
  const readTargetNow = useRef(readTarget);
  useEffect(() => { readTargetNow.current = readTarget; });

  const [picked, setPicked] = useState<string[]>([]);
  const groupable = picked.length >= 2 && new Set(picked.map((id) => sideOf(id))).size === 1;
  const groupPicked = (): void => {
    const slot = Math.max(0, ...named.map((t) => t.slot ?? 0)) + 1;
    // Only the ticked LONE rows (the only rows with a box): the same mod inside a pseudo resistance stays there (`isRow`).
    setTargets(named.map((t) => (t.slot === undefined && picked.includes(t.modId) ? { ...t, slot, need: 1 } : t)));
    setPicked([]);
  };
  /** The table's rows: lone mods in order, each group once where its first member sits. */
  const targetRows: ({ kind: 'lone'; t: Target } | { kind: 'group'; slot: number; need: number; members: Target[] })[] = [];
  for (const t of named) {
    if (t.slot === undefined) { targetRows.push({ kind: 'lone', t }); continue; }
    if (targetRows.some((r) => r.kind === 'group' && r.slot === t.slot)) continue;
    const members = named.filter((x) => x.slot === t.slot);
    targetRows.push({ kind: 'group', slot: t.slot, need: Math.min(members.length, t.need ?? 1), members });
  }
  // By row, never by mod alone: a lone mod may also sit in a pseudo resistance at its own tier (`isRow`).
  const setTarget = (row: Target, patch: Partial<Target>) => setTargets(named.map((x) => (isRow(x, row) ? { ...x, ...patch } : x)));
  const removeTarget = (row: Target) => {
    setTargets(withoutTarget(named, row.modId, { slot: row.slot }));
    setPicked(picked.filter((id) => id !== row.modId));
  };
  const locks = lockedMods(startReading, [...mods.prefixes, ...mods.suffixes]);
  const isLocked = (id: string): boolean => locks.some((l) => l.modId === id);
  /** The fractured mods of the pasted item the player doesn't ask for: the plan counts them as junk that never comes off. */
  const notAsked = locks.filter((l) => !named.some((t) => l.same.includes(t.modId)));
  /** One target's row. A plain function, not a component, so a re-render never remounts its controls. */
  const targetRow = (t: Target) => {
    const mod = modById.get(t.modId);
    const tier = mod?.tiers.find((x) => x.display === t.tierDisplay);
    const engineMod = eng.data.mods.get(t.modId);
    const raised = countQuality && raise && engineMod && tier ? raisedBy(engineMod, raise) : undefined;
    // A lower tier with the quality on that reads like a better one without it is easier to land.
    const reaches = raised && mod ? reachesTier(mod.tiers, t.tierDisplay, raise!.quality) : undefined;
    return (
      <tr key={t.modId}>
        <td className={sideOf(t.modId) === 'suffix' ? 'mc-suffix' : 'mc-prefix'}>
          {t.slot === undefined && (
            <input type="checkbox" className="s-pick-box" aria-label={T.t('s2.tickAria', { mod: nameOf(t.modId) })}
              checked={picked.includes(t.modId)} onChange={(e) => setPicked(e.target.checked ? [...picked, t.modId] : picked.filter((x) => x !== t.modId))} />
          )}
          {nameOf(t.modId)}
          {mod && <RarityLine data={eng.data} baseId={effectiveBase} level={effectiveLevel} runes={runes} mod={mod} tierDisplay={t.tierDisplay} />}
          {isLocked(t.modId) && <div className="s-fine" data-testid="locked-wanted"><b className="s-locked">{T.t('locked.on')}</b> {T.t(lockedAdded.includes(t.modId) ? 'locked.added' : 'locked.stays')}</div>}
        </td>
        <td className="s-muted">{sideOf(t.modId) && T.t(`side.${sideOf(t.modId)}`)}</td>
        <td>
          {mod ? (
            <select value={t.tierDisplay} onChange={(e) => setTarget(t, { tierDisplay: Number(e.target.value) })}>
              {mod.tiers.map((tier) => <option key={tier.display} value={tier.display}>{tier.display === mod.tiers.length ? T.t('tier.any', { range: rangeOf(mod, tier) }) : T.t(tier.display === 1 ? 'tier.best' : 'tier.orBetter', { tier: tier.display, range: rangeOf(mod, tier) })}</option>)}
            </select>
          ) : <span className="s-muted">{T.t('tier.plain', { tier: t.tierDisplay })}</span>}
          {raised && <span className="qs-after" data-testid="with-quality">{T.t('quality.shows', { range: rangeOf(mod!, tier!, raise!.quality) })}</span>}
          {reaches !== undefined && <span className="qs-after">{T.t('quality.reaches', { tier: reaches, range: rangeOf(mod!, mod!.tiers.find((x) => x.display === reaches)!) })}</span>}
          {raised === false && <span className="qs-after qs-same">{T.t('quality.notType', { type: raise!.type })}</span>}
        </td>
        <td><button className="s-x" aria-label={T.t('s2.removeAria', { mod: nameOf(t.modId) })} onClick={() => removeTarget(t)}>{T.t('common.remove')}</button></td>
      </tr>
    );
  };
  const baseLimits = useMemo(() => {
    const b = eng.data.bases.get(effectiveBase);
    return b ? limitsOf(withRunes(b, runes)) : DEFAULT_LIMITS;
  }, [eng, effectiveBase, runes]);
  // A held jewel with Potent Liquid Contempt's "+1 allowed" mod holds one more on that side than its base does.
  const limits = useMemo(() => (startMode === 'paste' && startReading ? roomierBy(baseLimits, startReading.rows.map((r) => r.modId ?? '')) : baseLimits),
    [baseLimits, startMode, startReading]);

  // "Anything except mods I don't want": the slots the named mods leave open are filled from the mods left okay, asked
  // of the solver as one group per side ("any 3 of these 9", avoidMods.ts). The form lists the named mods only.
  const avoid = useMemo(() => (avoidOn === null ? null
    : avoidOn.base === effectiveBase ? avoidOn.list : keptAvoid(effectiveBase, (id) => eng.data.mods.get(id)?.tiers.length)), [avoidOn, effectiveBase, eng]);
  const setAvoid = (list: AvoidList): void => { setAvoidOn({ base: effectiveBase, list }); keepAvoid(effectiveBase, list); };
  const avoiding = useMemo(() => {
    if (!avoid) return null;
    const chanceAt = (m: EngineMod, tier: number) => modChance(eng.data, effectiveBase, effectiveLevel, runes, m, tier);
    const view = avoidView(eng.data, avoid, rarestFirst([...mods.prefixes, ...mods.suffixes], (m) => chances.get(m.id)).reverse(), named,
      (m, tier) => chanceAt(m, tier).kind === 'chance');
    const open = (side: Side): number => Math.max(0, limits[side === 'prefix' ? 'prefixes' : 'suffixes'] - positionsOf(named.filter((t) => sideOf(t.modId) === side)));
    const slots = { prefix: open('prefix'), suffix: open('suffix') };
    /** One new mod from a plain Exalted Orb on this side: how often it is okay (each mod's own chance, summed). */
    const odds = (side: Side): number | undefined => {
      const p = (m: EngineMod, tier: number): number => { const c = chanceAt(m, tier); return c.kind === 'chance' ? c.p : 0; };
      const rolled = view.rows.filter((r) => r.side === side && !r.desecrated);
      const all = rolled.reduce((x, r) => x + p(r.mod, r.mod.tiers.length), 0);
      return slots[side] > 0 && all > 0 ? Math.min(1, rolled.reduce((x, r) => x + (r.okay ? p(r.mod, r.tier) : 0), 0) / all) : undefined;
    };
    return { view, slots, odds: { prefix: odds('prefix'), suffix: odds('suffix') }, short: (['prefix', 'suffix'] as const).find((x) => !view.free[x] && roomFor(eng.data, view, x) < slots[x]) };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- sideOf reads `modById` and `eng`, both here
  }, [avoid, eng, effectiveBase, effectiveLevel, runes, mods, modById, chances, named, limits]);
  const targets: Target[] = useMemo(() => (avoiding ? [...named, ...okayTargets(avoiding.view, avoiding.slots, Math.max(0, ...named.map((t) => t.slot ?? 0)) + 1)] : named), [avoiding, named]);
  const prefixT = targets.filter((t) => sideOf(t.modId) === 'prefix');
  const suffixT = targets.filter((t) => sideOf(t.modId) === 'suffix');
  // Every wanted mod is planned, an Altered Collarbone's otherworldly ones included (since 2026-12-01).
  const planT = targets;
  const planPrefixT = prefixT;
  const planSuffixT = suffixT;

  const startItem: ExistingItem | null = useMemo(() => {
    if (startMode !== 'paste' || !startReading?.baseId || !startReading.rarity) return null;
    // Lines the text leaves open go on at their stated assumption (the card says so), not dropped.
    const held = itemModsFrom(startReading, baseLimits, { assume: true });
    return { baseId: startReading.baseId, level: startReading.level ?? level, rarity: startReading.rarity,
      prefixes: held.prefixes, suffixes: held.suffixes, ...(runes.length ? { runes } : {}) };
  }, [startMode, startReading, level, baseLimits, runes]);
  // "An item I already have" with no item read: the plan would start from a white base without a word, as it did until
  // 2026-12-29. An item that can't be crafted on (`problems`) says why when Find is pressed.
  const heldMissing: Msg | undefined = startMode === 'paste' && !startItem && !startReading?.problems.length
    ? { k: startText.trim() ? 'run.itemUnread' : 'run.needItem' } : undefined;
  const noStart = heldMissing !== undefined;
  /** Why the wanted mods can't be on one item (impossible.ts), said beside them, before anything is worked out. */
  const cannot = useMemo(() => (noStart ? undefined
    : impossible({ data: eng.data, prices: eng.prices, baseId: effectiveBase, level: effectiveLevel, runes, mods: allMods, targets: named, held: startItem, textOf: modText })),
  // eslint-disable-next-line react-hooks/exhaustive-deps -- modText changes with the mods and the language
  [eng, effectiveBase, effectiveLevel, runes, allMods, named, startItem, noStart, T]);

  // Socketing the suffix rune last (runeLast.ts): from a white base, where the wanted suffixes need its slot. The
  // mod left for step 3 is the wanted suffix most likely to land, on its own (no group, not a pseudo mod).
  const runeLast = useMemo((): RuneLast | null => {
    const rune = suffixRuneOf(runes);
    const b = eng.data.bases.get(effectiveBase);
    if (!rune || !b || startItem) return null;
    const without = runes.filter((id) => id !== rune);
    const limitsWithout = limitsOf(withRunes(b, without));
    const candidates = planSuffixT.filter((t) => t.slot === undefined && !t.pseudo && (modById.get(t.modId) ?? eng.data.mods.get(t.modId))?.source === 'normal');
    if (!runeLastApplies({ fromWhite: true, rune, prefixPositions: positionsOf(planPrefixT), suffixPositions: positionsOf(planSuffixT), limitsWithout, candidates: candidates.length })) return null;
    const last = pickLast(candidates, (t) => {
      const m = modById.get(t.modId);
      const c = m ? modChance(eng.data, effectiveBase, effectiveLevel, runes, m, t.tierDisplay) : undefined;
      return c?.kind === 'chance' ? c.p : undefined;
    });
    return last ? { rune, without, limitsWithout, last } : null;
  }, [eng, effectiveBase, effectiveLevel, runes, startItem, planPrefixT, planSuffixT, modById]);

  // The price boxes in exalted orbs (`readPrice`: "0,5" and "0.5" alike); undefined when empty or not a price.
  const unitRates = perUnit(listingRates);
  const baseEx = readPrice(basePrice, unitRates) ?? undefined;
  const budgetEx = readPrice(budget, unitRates) ?? undefined;


  // The policy solver, as on every effort preset of the main app (searchEffort.ts): it ends on a proof
  // rather than a tolerance, and it is the one that seeds a bone craft from its plan without bones.
  // Measured 2026-11-17: boots, three Tier 1 mods from white, 15.9 s on the value solver, 0.6 s on this.
  // The Fracturing Orb is weighed on every solve here (the maintainer's call, 2026-11-18): the gate in
  // markovFracture.ts skips the second solve on any craft the orb cannot pay on, so those cost no time.
  const effort = { maxMillis: SOLVE_MILLIS, maxNodes: 200, maxSweeps: SOLVE_SWEEPS, solver: 'policy' as const, fractureOrb: true };
  // The step planners' fixed routes go through every way of filling a group, minutes for "any 3 of 9 okay mods", and
  // the page shows them only for a craft solved in one step: left out where the player listed the mods they don't want.
  const solveEffort = avoid ? { ...effort, stepRoutes: false } : effort;

  const baseText = (id: string): string => {
    const b = bases.find((x) => x.id === id);
    return b ? baseLabel(b.id, b.name) : id;
  };
  // The base search's hint names a ring or amulet row with its own slots by those slots, as the old list did.
  const pickerKind = (id: string): string => {
    const b = bases.find((x) => x.id === id);
    return b ? pickerLabel(b, eng) : id;
  };

  // A target names a base family, not one base; its picture is a plain member of that family.
  // A held item is that member: the target card shows the player's own base, not the family's first one.
  const familyNames = eng.data.bases.get(effectiveBase)?.bases ?? [];
  // The catalyst quality the pasted item already has, of one type ("Quality (Fire Modifiers): +20%").
  const pastedQuality = startText.trim() ? parseItemText(englishItemText(startText)) : null;
  const heldQuality = (id: string): number | undefined => (pastedQuality?.qualityCatalyst === id ? pastedQuality.quality : undefined);
  const heldBase = startItem && startReading?.baseName && familyNames.includes(startReading.baseName) ? startReading.baseName : undefined;
  /** The one base the craft is on, when the page knows it (a held item, a pasted target, a recipe's base): the price
   *  check searches that base only, never the whole family. */
  const exactBase = heldBase ?? (pastedBase?.id === effectiveBase ? pastedBase.name : undefined);
  const sampleBase = exactBase ?? plainBase(familyNames);
  // How far catalysts raise this ring's or amulet's quality (a Breach Ring's 40%, a held mod's +20%), for the
  // Omen of Catalysing Exaltation. Sent only where it is not the default 20%, so other crafts' requests are unchanged.
  const catalystBase = eng.data.bases.get(effectiveBase);
  const maxQuality = catalystBase && takesCatalysts(catalystBase)
    ? maxQualityOf(sampleBase, startItem ? [...startItem.prefixes, ...startItem.suffixes].map((m) => m.modId) : [])
    : undefined;
  const qualityReq = maxQuality !== undefined && maxQuality !== DEFAULT_MAX_QUALITY ? { maxQuality } : {};
  // A white base of that kind goes as far as the base does, without the held item's mods.
  const whiteMax = maxQuality === undefined ? undefined : maxQualityOf(sampleBase, []);
  const whiteQualityReq = whiteMax !== undefined && whiteMax !== DEFAULT_MAX_QUALITY ? { maxQuality: whiteMax } : {};
  // The item's quality (qualityPlan.ts): what raises it, how far this item goes, and what the craft aims for. A plan's
  // own answer never depends on it, so typing one re-counts the cost on screen and solves nothing again.
  const heldIds = startItem ? [...startItem.prefixes, ...startItem.suffixes].map((m) => m.modId) : [];
  /** The pasted item's crafted mod, where it is fractured: its one crafted place is taken for good. */
  const lockedCrafted = startItem ? craftedLocked([...startItem.prefixes, ...startItem.suffixes], (id) => eng.data.mods.get(id)?.source, limits.crafted) : [];
  const qSource = catalystBase ? qualitySource(catalystBase.category, named.map((t) => eng.data.mods.get(t.modId)?.tags ?? []), eng.prices.currency) : undefined;
  const qualityBase = maxQualityOf(sampleBase, heldIds);
  const qualityLimit = maxQualityOf(sampleBase, [...heldIds, ...named.map((t) => t.modId)]);
  const usual = qSource ? usualQuality(qSource, qualityLimit) : 0;
  const heldNow = !startItem || !qSource ? 0 : qSource.catalyst ? heldQuality(qSource.catalyst.id) ?? 0
    : pastedQuality?.qualityCatalyst === undefined ? pastedQuality?.quality ?? 0 : 0;
  /** The finished item's quality: the one wanted, as far as it goes, and never less than a held item has. */
  const endQuality = qSource ? Math.max(heldNow, Math.min(quality === '' ? usual : Number(quality), topQuality(qualityLimit))) : 0;
  /** The mods a ring's or an amulet's quality raises, and by how much. */
  const raise: Raise | undefined = qSource?.catalyst && endQuality > 0 ? { tag: qSource.catalyst.tag, type: qSource.catalyst.type, quality: endQuality } : undefined;
  /**
   * What each new white base takes before its mods, for the solver to weigh a start over by (solve.ts `perBase`): the usual
   * quality, so typing another one re-counts the cost and solves nothing again.
   */
  const perBaseN = qSource ? catalystsToReach(effectiveLevel, 0, Math.min(usual, qualityBase)) : 0;
  const perBaseReq = qSource && perBaseN > 0 ? { perBase: { key: qSource.priceKey, n: perBaseN } } : {};
  /** What a plan's quality takes and costs: every white base it uses is raised, before its mods. */
  const qualityOf = (p: PlanResult): QualityPlan | undefined => {
    const steps = p.stages.map((st) => st.result.markov);
    // An item set aside at once is never raised: the first base raised is the new one it makes way for.
    const tossed = tossesHeld(p.stages);
    // A white base's plan never held the item: every start over it counts is a base thrown away.
    const less = tossed && !p.stages[0]?.spec.aside ? 1 : 0;
    const omen = omenRaise(steps, !!p.stages[0]?.spec.zero);
    const over = newBases(steps, !!p.stages[0]?.spec.zero);
    return qualityPlan(qSource, { want: endQuality, baseLimit: qualityBase, limit: qualityLimit, level: effectiveLevel, held: tossed ? 0 : heldNow,
      heldForOmen: tossed || typeof omen !== 'object' ? 0 : heldQuality(omen.catalyst.id),
      again: Math.max(0, over - less), omen, inSteps: { price: inStepsOf(p), times: over } }, eng.prices.currency);
  };
  /** What one start over of a plan's steps pays for its new base's quality; nothing in a plan saved before 2026-12-30. */
  const inStepsOf = (p: PlanResult): number => perBasePrice(p.stages.map((st) => st.spec.req).find((r) => r.kind === 'lab' && r.perBase), eng.prices.currency);
  /** What a plan's quality adds to its steps' costs: less than nothing where the player wants none and its start overs count the usual one. */
  const qualityCost = (p: PlanResult): number => qualityOf(p)?.toAdd
    ?? 0 - inStepsOf(p) * newBases(p.stages.map((st) => st.result.markov), !!p.stages[0]?.spec.zero);
  /** The runes one item needs; every new white base needs them again (newBase.ts). */
  const runeCosts = [...new Set(runes)].map((id) => ({ id, cost: eng.prices.currency[runePriceKey(id)] }))
    .filter((r): r is { id: string; cost: number } => typeof r.cost === 'number' && r.cost > 0);
  /** What a white base's plan pays at the start that a pasted item's does not: its first base, and the runes the item had. */
  const asideCost = (baseEx ?? 0) + runesPrice(runes, eng.prices.currency);
  /**
   * The runes a pasted item still needs: the ones ticked that its text doesn't show, no mod on it came from, and whose extra
   * suffix it doesn't hold. Counted as already in it until 2026-12-30, so a wanted Kolr's Hunt mod read 177 ex too cheap.
   */
  const heldRunes = startItem ? new Set([...runesInText(startText, eng.data.bases.get(effectiveBase)), ...runesOfMods(eng.data.mods, heldIds),
    ...(startItem.suffixes.length > baseLimits.suffixes ? [suffixRuneOf(runes) ?? ''] : [])]) : undefined;
  const heldNeeds = heldRunes ? runeCosts.filter((r) => !heldRunes.has(r.id)) : [];
  /** What a plan costs besides its steps that another may not. */
  const besides = (p: PlanResult): number => qualityCost(p) + (p.stages[0]?.spec.aside ? asideCost : heldNeeds.reduce((a, r) => a + r.cost, 0));
  const qualityNow = qualityPlan(qSource, { want: endQuality, baseLimit: qualityBase, limit: qualityLimit, level: effectiveLevel, held: heldNow, again: 0, omen: false }, eng.prices.currency);
  // The Essence of the Breach's "+20% to Maximum Quality": a wanted mod like any other, which the box can add.
  const essenceMod = catalystBase && takesCatalysts(catalystBase) ? [...modById.values()].find((m) => qualityBonusOf(m.id) > 0) : undefined;
  const essenceOn = essenceMod !== undefined && named.some((t) => t.modId === essenceMod.id);
  const essenceWay = essenceMod && !heldIds.includes(essenceMod.id) ? {
    on: essenceOn, limit: qualityBase + qualityBonusOf(essenceMod.id), room: positionsOf(named.filter((t) => sideOf(t.modId) === 'prefix')) < limits.prefixes,
    set: (on: boolean) => {
      if (on !== essenceOn) setTargets(on ? [...named, { modId: essenceMod.id, tierDisplay: 1 }] : named.filter((t) => t.modId !== essenceMod.id));
    },
  } : undefined;

  /** The quality an item box is worked out at: the craft's own on a weapon or an armour, else the usual 20%. */
  const statQuality = qSource && !qSource.catalyst ? endQuality : STAT_QUALITY;
  /** An item box's own numbers (damage, attacks per second, DPS, defences) for a base and the mods on it. */
  const cardStats = (baseName: string | undefined, list: readonly StatMod[], leftOut = false, at = statQuality) => boxStats(eng.data, T.t, baseName, list, leftOut, at);

  const startCard: CardItem | null = useMemo(() => {
    if (!startReading) return null;
    const lines: CardLine[] = [
      ...startReading.skipped.map((g) => ({ lines: g.lines, kind: g.kind })),
      ...startReading.rows.map((r) => {
        // What the plan goes ahead on (`PasteRow.assumed`), so the card shows the tier it planned with.
        const a = r.assumed;
        const note = a === undefined ? T.t('card.notRead')
          : r.modId === undefined ? T.t('card.firstOf')
          : r.tierDisplay === undefined ? T.t('card.lowest')
          : r.sanctified ? T.t('card.nearest')
          : r.sharesLine ? T.t('card.sharesLine')
          : undefined;
        return {
          lines: r.lines,
          ...(a ? { side: a.side, tier: gameTier(eng.data, a.modId, a.tierDisplay) } : {}),
          ...(r.fractured ? { fractured: true } : {}),
          ...(r.desecrated ? { desecrated: true } : {}),
          ...(note ? { note } : {}),
        };
      }),
      ...startReading.unresolved.map((u) => ({ lines: [u], kind: 'unread' as const, note: T.t('card.notRead') })),
    ];
    const names = parseItemText(englishItemText(startText))?.nameLines ?? [];
    // The rolls the paste shows, read off each line; a line the game summed from two mods (`sharesLine`) is read
    // as each mod's tier instead, since its number is not either mod's own.
    const rows = startReading.rows;
    const held: StatMod[] = rows.flatMap((r, i) => {
      const a = r.assumed;
      if (!a) return [];
      const summed = r.sharesLine || rows[i + 1]?.sharesLine === true;
      return [{ modId: a.modId, tierDisplay: a.tierDisplay, ...(summed ? {} : { values: numbersIn(r.lines) }) }];
    });
    const stats = boxStats(eng.data, T.t, startReading.baseName, held, false, statQuality);
    return {
      rarity: startReading.rarity ?? 'rare',
      ...(names.length > 1 ? { name: names[0]! } : {}),
      base: startReading.baseName || T.t('card.unknownBase'),
      ...(artOf(startReading.baseName) ? { art: artOf(startReading.baseName)! } : {}),
      ...(stats ? { stats } : {}),
      lines,
    };
  }, [startReading, startText, eng.data, T, statQuality]);

  // A search for this white base on the trade site, for the player to read and type the price back. It names
  // the base the card shows (a planner base is a family: "Boots · Dex + Int" covers Bladed, Daggerfoot… Shoes),
  // so the listings are that base and not every pair of boots.
  // Never a Corrupted one: no currency touches it (`whiteBaseSearch`).
  const whiteSearch = whiteBaseSearch(eng.data, effectiveBase, effectiveLevel, sampleBase);
  const baseTrade = league && whiteSearch ? tradeUrl({ league, ...whiteSearch }) : undefined;
  // The base's own implicit lines are added by the item box itself (`withImplicits`), on this card and every other.
  const whiteStats = cardStats(sampleBase, []);
  const whiteCard: CardItem = {
    rarity: 'normal',
    base: sampleBase ?? baseText(effectiveBase),
    ...(artOf(sampleBase) ? { art: artOf(sampleBase)! } : {}),
    ...(whiteStats ? { stats: whiteStats } : {}),
    slots: { prefixes: 0, maxPrefixes: limits.prefixes, suffixes: 0, maxSuffixes: limits.suffixes },
    lines: [],
  };
  /** Slots the target fills on a side: each mod one, a group of interchangeable mods its `need`. */
  const slotsUsed = (list: readonly Target[], max: number): number => {
    const groups = new Map<number, number>();
    let n = 0;
    for (const t of list) { if (t.slot === undefined) n++; else groups.set(t.slot, t.need ?? 1); }
    for (const need of groups.values()) n += need;
    return Math.min(n, max);
  };
  // The Perfect Essence this craft would use: the one whose guaranteed mod is among the targets.
  const perfectEssence = targets.map((t) => eng.data.mods.get(t.modId)).find((m) => m?.source === 'perfect_essence')?.tiers[0]?.name;
  /**
   * The mods of a group the solver keeps as one because an item can hold only one of them ("X% increased Flask Life Recovery
   * rate or X% increased Flask Mana Recovery rate", engineMap.ts `positionLabel`): each one's own words. They were read as no
   * mod asked for, so every card said "X%" (2026-12-29).
   */
  const partsOf = (text: string, words: readonly string[]): readonly string[] | undefined => {
    const all = words.filter((w, i, ws) => w !== '' && ws.indexOf(w) === i);
    const own = all.includes(text) ? [] : all.filter((w) => ` or ${text} or `.includes(` or ${w} or `));
    return own.length > 1 && own.reduce((n, w) => n + w.length, 4 * (own.length - 1)) === text.length ? own : undefined;
  };
  // The results of an earlier search keep its mods, tiers and base while the player changes the craft above them: with a mod taken off,
  // the greyed-out cards said "Aims for X% increased Physical Damage" (2026-12-30).
  const nowAsked: AskedCraft = { targets, mods, modById, baseId: effectiveBase, level: effectiveLevel, name: sampleBase,
    crossed: avoiding ? { prefix: !avoiding.view.free.prefix, suffix: !avoiding.view.free.suffix } : NONE_CROSSED };
  const asked = solved?.asked ?? nowAsked;
  const askedName = asked.baseId === effectiveBase ? sampleBase : asked.name;
  /**
   * The rolled mod that stands in for each Perfect Essence or Alloy mod asked for ("30% increased Movement Speed" is the rolled "#%
   * increased Movement Speed" at 30%), at the lowest tier that reaches it. It is no target of the player's, so the cards of a craft that
   * asked for the Perfect Essence's called a rolled one "X% increased Movement Speed" (2026-12-30).
   */
  const rolledFor: readonly Target[] = asked.targets.flatMap((x) => {
    const m = asked.modById.get(x.modId);
    if (m?.source !== 'perfect' && m?.source !== 'alloy') return [];
    return perfectTwinsOf(m, [...asked.mods.prefixes, ...asked.mods.suffixes]).flatMap((r) => { const tier = twinTier(m, x.tierDisplay, r); return tier === undefined ? [] : [{ ...x, modId: r.id, tierDisplay: tier }]; });
  });
  const eitherOf = (text: string): readonly string[] | undefined => partsOf(text, [...asked.targets, ...rolledFor].map((x) => modWords(asked.modById.get(x.modId)?.text ?? '')));
  const familyOf = new Map<string, readonly string[]>();
  /** The words of the Essence mods that are a rolled one (essenceTwins.ts). */
  const essencesOf = (m: EngineMod): readonly string[] => twinsOf(m, [...asked.mods.prefixes, ...asked.mods.suffixes]).map((x) => modWords(x.text));
  /** The mod asked for by a mod's words, and its side where a prefix and a suffix share them (Rarity of Items found). */
  const askedOf = (text: string, side?: 'prefix' | 'suffix'): Target | undefined => {
    const all = asked.targets.filter((x) => modWords(asked.modById.get(x.modId)?.text ?? '') === text);
    // An Essence's copy of it can print a number it rolls: "Adds # to # Lightning Damage" beside the rolled "Adds 1 to #". Where
    // two of its levels do both, the solver names the two as one, "… or …".
    const made = all.length > 0 ? undefined : asked.targets.find((x) => {
      const m = asked.modById.get(x.modId), ess = m?.source === 'normal' ? essencesOf(m) : [];
      return ess.includes(text) || (ess.length > 1 && partsOf(text, [modWords(m!.text), ...ess]) !== undefined);
    });
    return all.find((x) => side !== undefined && sideOf(x.modId) === side) ?? all[0] ?? made ?? rolledFor.find((x) => modWords(asked.modById.get(x.modId)?.text ?? '') === text);
  };
  const otherMade = notFromEssence([...asked.modById.values()], eng.data.bases.get(asked.baseId)?.emotions);
  /** How a step's item cards draw the item: this base, and each wanted mod with its target tier's numbers. */
  const itemLook: ItemLook = {
    base: askedName ?? baseText(asked.baseId),
    itemLevel: asked.level,
    ...(artOf(askedName) ? { art: artOf(askedName)! } : {}),
    ...(perfectEssence ? { essence: (generic: string) => (generic === 'Perfect Essence' ? perfectEssence : undefined) } : {}),
    notEssence: (text: string): boolean => otherMade.has(text),
    bothSides: (text: string): boolean => new Set(asked.targets.filter((x) => modWords(asked.modById.get(x.modId)?.text ?? '') === text).map((x) => sideOf(x.modId))).size > 1,
    wanted: (text: string, side?: 'prefix' | 'suffix'): string[] => {
      const t = askedOf(text, side);
      const mod = t ? asked.modById.get(t.modId) : undefined;
      const tier = mod?.tiers.find((x) => x.display === t!.tierDisplay);
      if (mod && tier) return fillValues(tier.text ?? mod.text, tier.values);
      // A resistance a Flux finish takes in place of the one asked for (flux.ts) is no target of its own: drawn at
      // the asked one's tier, as the plan reads an elemental Flux (an estimate the Flux card states) ("+X% to Cold Resistance" before, 2026-12-10).
      const sib = [...asked.modById.values()].find((m) => RESISTANCE.test(m.id) && modWords(m.text) === text);
      // A Void Flux moves the tier: a sibling for Chaos is drawn at the lowest tier it still turns into the one asked for
      // ("+X% to Fire Resistance" before, with no word on how high it must be, 2026-12-29).
      const others = sib && !/Chaos/.test(sib.id) ? asked.targets.filter((x) => RESISTANCE.test(x.modId) && x.modId !== sib.id) : [];
      const turned = others.find((x) => !/Chaos/.test(x.modId)) ?? others[0];
      const sibTier = turned && sib?.tiers.filter((x) => (/Chaos/.test(turned.modId) ? voidTier(x.display) <= turned.tierDisplay : x.display === turned.tierDisplay))
        .reduce<(typeof sib.tiers)[number] | undefined>((a, x) => (a && a.display > x.display ? a : x), undefined);
      if (sib && sibTier) return fillValues(sibTier.text ?? sib.text, sibTier.values);
      const either = eitherOf(text);
      return either ? [inRow([...new Set(either.map((x) => itemLook.wanted(x).join(', ')))], ' or ')] : wordLines(text, asked.modById.values());
    },
    tier: (text: string, asked: number, side?: 'prefix' | 'suffix'): GameTier => {
      const t = askedOf(text, side);
      // The tier its words are drawn at, not the state's: an item an essence may have finished carries the essence's own
      // level there, so a wand's Spell Damage asked at tier 3 read P3 on the card and P1 on its result (2026-12-29).
      if (t) return gameTier(eng.data, t.modId, t.tierDisplay);
      const each = (eitherOf(text) ?? []).map((x) => itemLook.tier?.(x, asked) ?? asked);
      return each.length > 0 && each.every((x) => JSON.stringify(x) === JSON.stringify(each[0])) ? each[0]! : asked;
    },
    level: (text: string, side?: 'prefix' | 'suffix'): number | undefined => {
      const t = askedOf(text, side);
      return t ? asked.modById.get(t.modId)?.tiers.find((x) => x.display === t.tierDisplay)?.ilvl : undefined;
    },
    anyTier: (text: string, side?: 'prefix' | 'suffix'): boolean => {
      const t = askedOf(text, side);
      const mod = t && asked.modById.get(t.modId);
      return mod ? t.tierDisplay >= mod.tiers.length : eitherOf(text)?.every((x) => itemLook.anyTier?.(x)) === true;
    },
    lowTwin: (text: string): boolean => lowTwin(text, asked.targets.map((x) => modWords(asked.modById.get(x.modId)?.text ?? ''))),
    families: (text: string): readonly string[] => {
      let all = familyOf.get(text);
      if (!all) {
        const words = eitherOf(text) ?? [text];
        all = [...asked.modById.keys()].flatMap((id) => { const m = id ? eng.data.mods.get(id) : undefined; return m?.text && words.includes(modWords(m.text)) ? familiesOf(m) : []; });
        familyOf.set(text, all);
      }
      return all;
    },
    desecrated: (text: string): boolean => asked.targets.some((x) => {
      const mod = asked.modById.get(x.modId);
      return mod?.source === 'desecrated' && modWords(mod.text) === text;
    }),
  };
  /** Whether an orb can roll this mod on the step's base, at its tier or better, at the item's level. */
  const rollsHere = (t: Target, req: SolveRequest): boolean => weightFrom(t, t.tierDisplay, req) > 0;
  /** Whether an orb can also roll it below that tier. */
  const rollsLow = (t: Target, req: SolveRequest): boolean => weightFrom(t, Infinity, req) > weightFrom(t, t.tierDisplay, req);
  /**
   * The weight an orb gives a mod at `tier` or better on the step's base, at the item's level. With the runes in it: a mod only a rune lets
   * roll ("Can roll Chronomancy modifiers") landed in part 1, "for part 2", with no link to go on with it (2026-12-30).
   */
  const weightFrom = (t: Target, tier: number, req: SolveRequest): number => {
    const mod = eng.data.mods.get(t.modId);
    const base = eng.data.bases.get(effectiveBase);
    const pool = base && withRunes(base, stageRunes(req)).pools.normal;
    return mod?.source === 'normal' && !!pool && [...pool.prefixes, ...pool.suffixes].includes(t.modId)
      ? modTierWeight(mod, 0, effectiveLevel, Math.max(0, mod.tiers.length - tier)) : 0;
  };
  /**
   * A wanted mod on the pasted item, as the paste prints it; none where its line sums two mods, or was not read. Of two
   * lines of one mod the first `best` takes: a crafted +99 Life beside a rolled +97 under your tier read "+97" (2026-12-30).
   */
  const ownRoll = (text: string, side?: 'prefix' | 'suffix', best?: (m: { readonly modId: string; readonly tierDisplay: number; readonly fractured?: boolean }) => boolean): { t: string; tier?: GameTier; made: boolean } | undefined => {
    const rows = startReading?.rows ?? [];
    // By its side too: "17% increased Rarity of Items found" as a ring's suffix is not the roll of the prefix with those words.
    const fits = rows.flatMap((r, at) => (r.assumed && modWords(modById.get(r.assumed.modId)?.text ?? '') === text && (side === undefined || eng.data.mods.get(r.assumed.modId)?.type === side) ? [at] : []));
    const i = fits.find((at) => best?.(rows[at]!.assumed!) === true) ?? fits[0] ?? -1;
    const r = rows[i];
    if (!r?.assumed || r.sharesLine || rows[i + 1]?.sharesLine) return undefined;
    return { t: r.lines.join(', '), tier: gameTier(eng.data, r.assumed.modId, r.assumed.tierDisplay), made: eng.data.mods.get(r.assumed.modId)?.source === 'essence' };
  };
  const pastedLock = (text: string): boolean => [...(startItem?.prefixes ?? []), ...(startItem?.suffixes ?? [])].some((m) => m.fractured && modWords(modText(m.modId)) === text);
  /**
   * A step's look: a mod its start item holds fractured (a held item, or fracture first's steps 1 and 2), or a wanted
   * one that comes fractured, is drawn gold on every card. Those solves start already locked, so their states carry no fracture of
   * their own to mark.
   */
  const lookFor = (st: StageResult, all: readonly StageResult[] = [st]): ItemLook => {
    const req = st.spec.req;
    // Set aside at once, the pasted item is on none of its cards: they begin at the new base (`drawnFrom`).
    const tossed = setAsideFirst(st.result.markov);
    const item = tossed ? undefined : req.kind === 'item' ? req.item : 'item' in req.from ? req.from.item : undefined;
    const fractured = [...(item?.prefixes ?? []), ...(item?.suffixes ?? [])].filter((m) => m.fractured);
    // A wanted mod that comes fractured (the Essence of the Breach's) is locked from the moment it lands, and no state says so.
    const comes = req.targets.filter((t) => { const mod = eng.data.mods.get(t.modId); return mod !== undefined && comesFractured(mod); });
    const locked = new Set([...fractured, ...comes].map((m) => modText(m.modId)));
    // By side too: a ring's Rarity of Items found is a prefix and a suffix, and only one of them is the locked one.
    const lockedSides = new Set([...fractured, ...comes].map((m) => `${eng.data.mods.get(m.modId)?.type}|${modText(m.modId)}`));
    // One the step does not aim for is no mod of the solver's states: it folds it into the base (markovFromItem.ts). The
    // cards draw it from here, or an owned item's locked mod was on none of them and its side read one short (2026-12-29).
    // Potent Liquid Contempt's own mod is a state's (`allowedMod`).
    const lockedOther = fractured.filter((m) => !req.targets.some((t) => t.modId === m.modId) && m.modId !== ALLOWED_SUFFIX_MOD && m.modId !== ALLOWED_PREFIX_MOD)
      .flatMap((m): MiniLine[] => {
        const side = sideOf(m.modId);
        const mod = asked.modById.get(m.modId);
        const tier = mod?.tiers.find((x) => x.display === m.tierDisplay);
        // The pasted item's own roll, where the paste shows it: a locked mod never changes.
        const own = startItem && startReading ? ownRoll(modText(m.modId), side, (x) => x.fractured === true)?.t : undefined;
        return side ? [{ t: own ?? (mod && tier ? fillValues(tier.text ?? mod.text, tier.values).join(', ') : modText(m.modId)), k: asked.targets.some((t) => t.modId === m.modId) ? 'want' : 'junk',
          side, tier: gameTier(eng.data, m.modId, m.tierDisplay), fractured: true, locked: true }] : [];
      });
    // Step 0 of fracture first keeps none of the roll's other mods (they are annulled once the lock is in), so
    // nothing on it is "for step 2": a mod of yours there is annulled all the same.
    const zero = st.spec.zero;
    const held = fractured.map((m) => m.modId);
    const later = zero ? undefined : laterSide(req.targets.map((t) => t.modId), asked.targets.map((t) => t.modId), sideOf, held);
    // Only mods an orb can roll at this item level: one that only a bone or an essence makes never lands there by itself.
    // Nor one a part after the next is for: to the next it is junk. With a rune socketed last, part 1 offered part 3's mod as one to
    // go on with, and part 2 opened on another item's card (2026-12-30).
    const next = all[all.indexOf(st) + 1], forNext = next && landsForNext(req, next.spec.req);
    const laterMods = later ? asked.targets.filter((t) => sideOf(t.modId) === later && !held.includes(t.modId) && rollsHere(t, req) && forNext?.has(t.modId) !== false)
      // One for all the mods left okay: which one landed changes nothing in the plan (a list of 14, none of which opened a card, 2026-12-29).
      .map((t) => (t.okay ? { text: OKAY_TEXT[later], side: later, id: `${t.modId.split('/')[0]}/Okay_${later}_1`, upTo: t.need ?? 1 } : { text: modText(t.modId), side: later, id: t.modId, ...(rollsLow(t, req) ? { low: true } : {}) }))
      .filter((x, i, all) => all.findIndex((y) => y.text === x.text) === i) : [];
    // The step's runes on its item, and a rune a later step sockets (rune last: Serle's Triumph goes in at step 3).
    const sockets = stageSockets(stageRunes(req), runes, (id) => {
      const at = all.findIndex((x) => stageRunes(x.spec.req).includes(id));
      return at > all.indexOf(st) ? at + 1 : undefined;
    });
    // A rolled mod asked "or its Perfect Essence" (essenceTwins.ts) is only in the step's own list: named from there, or
    // the cards and "What to buy" said "Perfect Essence" and never which. The first part lists what every part buys, so where it
    // asks for none itself it names a later part's (2026-12-30).
    const perfectIn = (reqs: readonly SolveRequest[]): (string | undefined)[] => [...new Set(reqs.flatMap((r) => r.targets).map((t) => eng.data.mods.get(t.modId)).filter((x) => x?.source === 'perfect_essence').map((x) => x!.tiers[0]?.name))];
    const own = perfectIn([req]);
    const perfect = own.length > 0 ? own : perfectIn(all.map((x) => x.spec.req));
    const named = perfectEssence ?? (perfect.length === 1 ? perfect[0] : undefined);
    // "Any 1 of" alternatives share a slot: a card counts them once ("1 of 2 wanted mods" for a ring holding both options).
    const slots = countedSlots(req.targets, asked.targets, modText, sideOf);
    const part = partOf(st.spec.title);
    // The next part's plan, where it is drawn from this part's item, may hold the siblings a Flux turns (flux.ts): it then keeps
    // a Cold Resistance to its own end and pays the Flux there. Without them it reads that Cold as the Fire (carry.ts `fit`).
    const after = all[all.indexOf(st) + 1];
    const table = (after?.carry?.fromEnding ?? after?.fromEnding) && after.result.markov.routes;
    const fluxLater = !!table && table.positions.some((ids, p) => ids.some((id) => st.result.markov.flux?.members.includes(id))
      && !((table.obstacles.prefix | table.obstacles.suffix) & (1 << p)));
    const look: ItemLook = { ...itemLook, ...(fluxLater ? { fluxLater } : {}), ...(part === undefined ? {} : { nextPart: part + 1 }), ...(slots.size ? { slotOf: (text: string) => slots.get(text) } : {}),
      ...(startItem && startReading && !tossed && !st.spec.aside ? { own: (text: string, side?: 'prefix' | 'suffix') => ownRoll(text, side, (m) => req.targets.some((x) => x.modId === m.modId && m.tierDisplay <= x.tierDisplay)), ...(all.indexOf(st) > 0 ? { ownLater: pastedLock } : {}) } : {}), ...(named ? { essence: (generic: string) => (generic === 'Perfect Essence' ? named : undefined) } : {}), ...(lockedOther.length ? { locked: lockedOther } : {}), ...(later ? { later } : {}), ...(laterMods.length ? { laterMods } : {}), ...(sockets.length ? { sockets } : {}),
      ...(zero ? { lockIn: { mod: modText(st.spec.req.targets[0]?.modId ?? ''), success: zero.success, ...(st.spec.bought ? { bought: true } : {}) } } : {}) };
    return locked.size ? { ...look, fractured: (text: string, side?: 'prefix' | 'suffix') => (side ? lockedSides.has(`${side}|${text}`) : locked.has(text)) } : look;
  };
  /**
   * A step that sockets a rune the step before it did not have (rune last's step 3): its "Socket the rune" card,
   * drawn above the step's own cards (SocketStep.tsx), from the item the step starts with.
   */
  const socketFirstOf = (st: StageResult, all: readonly StageResult[]): ((junk: Junk) => ReactNode) | undefined => {
    const i = all.indexOf(st);
    const req = st.spec.req;
    if (i <= 0 || req.kind !== 'item') return undefined;
    const prev = all[i - 1]!.spec.req;
    const had = stageRunes(prev);
    const added = stageRunes(req).filter((id) => !had.includes(id));
    if (added.length !== 1) return undefined;
    const lines = (['prefix', 'suffix'] as const).flatMap((side) => (side === 'prefix' ? req.item.prefixes : req.item.suffixes).map((m): MiniLine => {
      const mod = modById.get(m.modId);
      const tier = mod?.tiers.find((x) => x.display === m.tierDisplay);
      return {
        t: mod && tier ? fillValues(tier.text ?? mod.text, tier.values).join(', ') : modText(m.modId), k: 'want', side,
        tier: gameTier(eng.data, m.modId, m.tierDisplay), ...(mod?.source === 'desecrated' ? { desecrated: true } : {}),
      };
    }));
    // The junk part 2 left is on the item too: this card drew it with none, above a first card that has some (2026-12-30).
    const junk = (side: 'prefix' | 'suffix', n: number): MiniLine[] => Array.from({ length: n }, () => ({ t: `Junk ${side}`, k: 'junk', side }));
    const on = (side: 'prefix' | 'suffix'): MiniLine[] => lines.filter((l) => l.side === side);
    return ({ jp, js }) => (
      <SocketStep rune={RUNES.find((r) => r.id === added[0])?.name ?? added[0]!} base={itemLook.base} art={itemLook.art}
        level={itemLook.itemLevel} lines={[...on('prefix'), ...junk('prefix', jp), ...on('suffix'), ...junk('suffix', js)]} capsBefore={stageCaps(eng.data, prev)} capsAfter={stageCaps(eng.data, req)} step={i + 1} />
    );
  };
  // The target's numbers: every wanted mod at its target tier. A mod from an "any N of" group may or may not land,
  // so it is left out, and the note says so when one would have moved a number.
  // A target below Tier 1 reads "or better" (or "any tier"), so its numbers run up to the best roll of the best tier
  // the item level rolls (`orBetter`), Tier 1 where the level reaches it.
  const counted = [...prefixT, ...suffixT].filter((t) => !t.pseudo && t.slot === undefined)
    .map((t): StatMod => orBetter(eng.data, t.modId, t.tierDisplay, effectiveLevel));
  const leftOut = [...prefixT, ...suffixT].some((t) => t.slot !== undefined && !t.pseudo && !t.okay && modMovesStats(eng.data, t));
  const targetStats = cardStats(sampleBase, counted, leftOut);
  const targetCard: CardItem = {
    // Magic holds one prefix and one suffix on most bases (`magicLimits`): there two wanted prefixes are a Rare item, and a
    // group counts the mods it needs, not every member it lists.
    rarity: slotsUsed(prefixT, limits.prefixes) > magicLimits(limits).prefixes || slotsUsed(suffixT, limits.suffixes) > magicLimits(limits).suffixes ? 'rare' : 'magic',
    goal: true,
    ...(targetStats ? { stats: targetStats } : {}),
    name: T.t('card.yourTarget'),
    base: sampleBase ?? baseText(effectiveBase),
    ...(artOf(sampleBase) ? { art: artOf(sampleBase)! } : {}),
    properties: [...(qSource && endQuality > 0 ? [qualityLine(qSource, endQuality)] : []), T.t('card.itemLevel', { level: effectiveLevel })],
    slots: { prefixes: slotsUsed(prefixT, limits.prefixes), maxPrefixes: limits.prefixes, suffixes: slotsUsed(suffixT, limits.suffixes), maxSuffixes: limits.suffixes },
    lines: [
      ...runes.map((id) => {
        const name = RUNES.find((r) => r.id === id)?.name ?? id;
        // The game's picture of a socket holding it (art.ts), never the rune's own icon: the game draws neither the
        // icon nor a plain ring there (the trade site's pictures, 2026-12-10).
        return { lines: [T.t('card.socketed', { rune: name })], kind: 'rune' as const, art: socketFillUrl(name) };
      }),
      ...[...prefixT, ...suffixT].filter((t, i, all) => (!t.pseudo && !t.okay) || all.findIndex((x) => x.slot === t.slot) === i).flatMap((t): CardLine | CardLine[] => {
        // The slots any okay mod fills: one line each, not the whole list ("Mods you don't want" shows that).
        if (t.okay) {
          const side = sideOf(t.modId) ?? 'prefix';
          const mine = avoiding?.view.rows.filter((r) => r.side === side && (!r.desecrated || r.okay)) ?? [];
          return Array.from({ length: t.need ?? 1 }, () => ({ lines: [T.t(`avoid.any.${side}`)], side, note: T.t('avoid.ofMods', { okay: mine.filter((r) => r.okay).length, all: mine.length }) }));
        }
        if (t.pseudo) return { lines: [`+${t.pseudo.min}% or more to ${t.pseudo.el} Resistance`], side: 'suffix', note: T.t('card.fromAnyOne') };
        const mod = modById.get(t.modId);
        const tier = mod?.tiers.find((x) => x.display === t.tierDisplay);
        const worst = mod ? t.tierDisplay >= mod.tiers.length : false;
        const engineMod = eng.data.mods.get(t.modId);
        const raised = tier && raise && engineMod && raisedBy(engineMod, raise) ? raise.quality : 0;
        const notes = [...(raised && mod && tier ? [T.t('card.beforeQuality', { range: rangeOf(mod, tier) })] : []),
          ...(worst ? [T.t('card.anyTier')] : t.tierDisplay > 1 ? [T.t('card.orBetter')] : [])];
        return {
          lines: mod && tier ? fillValues(tier.text ?? mod.text, tier.values.map((v) => raiseRange(v, raised))) : [modText(t.modId)],
          ...(sideOf(t.modId) ? { side: sideOf(t.modId)! } : {}),
          tier: gameTier(eng.data, t.modId, t.tierDisplay),
          ...(mod?.source === 'desecrated' ? { desecrated: true } : {}),
          // A group's members are drawn together under one "Any 1 of these 3" head (ItemCard `rowsOf`).
          ...(t.slot !== undefined ? (() => {
            const count = targets.filter((x) => x.slot === t.slot).length;
            return { group: { key: t.slot, need: Math.min(count, t.need ?? 1), count } };
          })() : {}),
          ...(notes.length ? { note: notes.join(' · ') } : {}),
        };
      }),
    ],
  };

  /** Every step of `order`, each request carrying the craft's extra options (orbOptions.ts). */
  function buildStages(order: Order, lock?: LockedMod, aside = false): StageSpec[] {
    return buildStagesAsked(order, lock, aside).map((spec) => ({ ...spec, ...(aside ? { aside } : {}), req: withOrbOptions(spec.req, orbOpts) }));
  }

  /** `aside`: from a white base though the player pasted an item, the same steps that craft gets there (newBasePlans.ts). */
  function buildStagesAsked(order: Order, lock?: LockedMod, aside = false): StageSpec[] {
    const startsOn = aside ? null : startItem;
    const toInput = (t: Target): TargetInput => ({
      modId: t.modId, tierDisplay: t.tierDisplay, ...(t.okay ? { okay: true as const } : {}),
      ...(t.slot === undefined ? {} : { slot: t.slot }),
      ...((() => {
        const need = Math.min(t.need ?? 1, planT.filter((x) => x.slot !== undefined && x.slot === t.slot).length);
        return need > 1 ? { need } : {};
      })()),
    });
    // A mod that both rolls and comes from an essence is asked as either (essenceTwins.ts) — but only where
    // an essence can still be used: a regular Essence needs a Magic item, and the planner refuses an
    // essence target on a Rare outright. So never for step 2 (it starts Rare), nor from a held Rare that can't be
    // set aside for a new base (`orFresh` below): the new base can take an Essence, and until 2026-12-29 its craft was
    // priced without one, at 299 ex on boots worth 82. Where a Flux may finish the craft it is solved without that
    // resistance's Essence too, and the cheaper kept (`fluxRoute`, flux.ts). A Perfect Essence's or Alloy's twin works
    // on a Rare, so it is asked for everywhere.
    const modList = [...mods.prefixes, ...mods.suffixes];
    const essenceable = !startsOn || startsOn.rarity !== 'rare' || baseEx !== undefined;
    const lockedHere = startsOn ? lockedCrafted : [];
    const twins = (list: TargetInput[]): TargetInput[] => withTwins(list, modList, { perfectOnly: !essenceable, held: startsOn ? heldIds : [], heldOnly: lockedHere.length > 0 });
    /** The same mods asked as the copy fractured on the item, and as no other. */
    const asLocked = (list: TargetInput[]): TargetInput[] => withTwins(list, modList, { perfectOnly: true, held: lockedHere, heldOnly: true });
    const plain: TargetInput[] = planT.map(toInput);
    const all: TargetInput[] = twins(plain);
    const baseCost = baseEx;
    const spareOf = (pre: number, suf: number) => (spare
      ? { spare: { prefixes: Math.max(0, limits.prefixes - pre), suffixes: Math.max(0, limits.suffixes - suf) } } : {});
    const common = { runes, playOut: true, effort: solveEffort, ...(aside ? whiteQualityReq : qualityReq), ...perBaseReq };
    const from = startsOn ? { item: startsOn } : { baseId: effectiveBase, level: effectiveLevel };
    // A held item can always be set aside for a new white base: where that is cheaper, the plan does it (solve.ts
    // `orFresh`), so a held item never costs more than starting over. Only with a base price to start over at.
    const orFresh = startsOn && baseCost !== undefined ? { orFresh: true } : {};
    const firstT = order === 'suffixes' ? planSuffixT : planPrefixT;
    const firstSide = order === 'suffixes' ? 'suffixes' : 'prefixes';
    const otherSide = order === 'suffixes' ? 'prefixes' : 'suffixes';
    if (order === 'fracture') return lock ? fractureStages(lock, { toInput, plain, spareOf, common }) : [];
    if (order === 'runeLastPrefixes' || order === 'runeLastSuffixes') {
      return runeLast ? runeLastStages(runeLast, order === 'runeLastPrefixes' ? 'prefixes' : 'suffixes', { toInput, plain, common }) : [];
    }
    if (order === 'whole') {
      return [{ title: { k: 'stage.whole' }, req: { kind: 'lab', from, targets: all, ...common, ...spareOf(positionsOf(planPrefixT), positionsOf(planSuffixT)),
        ...(baseCost === undefined ? {} : { baseCost }), ...orFresh } }];
    }
    // One side first: the other side does not matter yet, so every slot there is free.
    const freeFirst = { [firstSide]: spare ? Math.max(0, limits[firstSide] - positionsOf(firstT)) : 0, [otherSide]: limits[otherSide] } as
      { prefixes: number; suffixes: number };
    // An item holds one desecrated mod, and step 2 needs its Desecration far more than step 1 does: with the
    // other side already full of wanted mods, a bone is the one add aimed at the side still open. Solved alone,
    // step 1 spent it to save itself a little (white Quarterstaff, 2026-11-20: step 2 cost 12,141 div after
    // that, 5,918 without), so step 1 desecrates only for a mod no other way gives, and only saves the bone
    // when a Desecration can land one of step 2's mods: one rolls from the base's normal and desecrated pools
    // (`desecrationOfferChance`, bone.ts). Both the maintainer's call. It can cost more: that Quarterstaff
    // went 14,155 to 16,485 div, as Suffixes first then lands a desecrated-on-this-item attack speed without a
    // bone. Solving step 1 both ways and keeping the cheaper was built and turned down (2026-11-20): when step 1
    // spent the bone, step 2 drawn from the clean Rare could show a Desecration the item no longer has.
    const pools = eng.data.bases.get(effectiveBase)?.pools;
    const desecratable = (id: string): boolean => {
      const src = (modById.get(id) ?? eng.data.mods.get(id))?.source;
      return (src === 'normal' || src === 'desecrated') && !!pools
        && [pools.normal.prefixes, pools.normal.suffixes, pools.desecrated.prefixes, pools.desecrated.suffixes].some((l) => l.includes(id));
    };
    const secondT = order === 'suffixes' ? planPrefixT : planSuffixT;
    // The item's one crafted modifier, shared by the two steps (craftedSlot.ts): step 1's essence twins and step
    // 2's Perfect Essence or Essence of the Abyss can't both have it.
    const sourceOf = (id: string) => (modById.get(id) ?? eng.data.mods.get(id))?.source;
    const firstIn = firstT.map(toInput);
    const firstHasTwins = twins(firstIn).length > firstIn.length;
    const crafted = splitCraftedSlot({
      second: secondT, sourceOf, firstHasTwins,
      markKeys: pools ? abyssMarkKeys([...pools.essence.prefixes, ...pools.essence.suffixes], (id) => eng.data.mods.get(id)) : [],
    });
    const firstNeedsBone = firstT.some((t) => (modById.get(t.modId) ?? eng.data.mods.get(t.modId))?.source === 'desecrated');
    const keepBone = !firstNeedsBone && secondT.some((t) => desecratable(t.modId));
    // No Bloodvial goes on an item with a desecrated or a fractured mod (`markedMid`, markovForgemark.ts). Step 1 of a spear that wants
    // one in step 2 spent a bone, and the item it finished with was only good to set aside (a scan of the cards, 2026-12-30).
    const vialNext = secondT.some((t) => sourceOf(t.modId) === 'bloodforged' && !heldIds.includes(t.modId));
    // A jewel's liquid emotions share that one crafted modifier as well.
    const emotion = emotionSlotOf(firstT, secondT);
    const step1Out = [...(keepBone || (vialNext && !firstNeedsBone) ? DESECRATIONS : []), ...emotion.step1Excluded];
    const stage1: StageSpec = {
      title: { k: `stage.step1.${firstSide}` },
      note: [{ k: `stage.step1Note.${firstSide}` }, ...(keepBone ? [{ k: 'stage.keepBone' }] : [])],
      req: { kind: 'lab', from, targets: crafted.twinsInStep1 ? twins(firstIn) : firstIn, ...common, ...(vialNext ? { effort: { ...solveEffort, fractureOrb: false } } : {}),
        ...(step1Out.length ? { excluded: step1Out } : {}), spare: freeFirst,
        ...(baseCost === undefined ? {} : { baseCost }), ...orFresh },
    };
    // Then the other side, from an item that holds the first side (and nothing else yet).
    // A fractured mod on the pasted item is still there after step 1 (nothing removes it), on either side,
    // and a fractured wanted mod keeps its own roll and its lock.
    const heldSide = (side: 'prefixes' | 'suffixes', wanted: ItemModInput[]): ItemModInput[] => {
      const locked = (startsOn?.[side] ?? []).filter((m) => m.fractured);
      // Locked as an Essence's copy, a wanted mod is on the item once, not beside the rolled one.
      return [...locked, ...wanted.filter((w) => { const either = asLocked([w]); return !locked.some((f) => either.some((t) => t.modId === f.modId)); })];
    };
    const held: ExistingItem = {
      baseId: effectiveBase, level: effectiveLevel, rarity: 'rare',
      prefixes: heldSide('prefixes', firstSide === 'prefixes' ? withCrafted(heldMods(planPrefixT), emotion.crafted) : allowedMod(emotion, ALLOWED_SUFFIX_MOD)),
      suffixes: heldSide('suffixes', firstSide === 'suffixes' ? withCrafted(heldMods(planSuffixT), emotion.crafted) : allowedMod(emotion, ALLOWED_PREFIX_MOD)),
      ...(runes.length ? { runes } : {}),
    };
    // Step 2 starts Rare, so only a Perfect Essence's or Alloy's twin can help there, and only when step 1 can't
    // have ended on a twin: the held item lists the rolled mods, so a crafted mod step 1 left would be unseen.
    const step2Targets = lockedHere.length ? asLocked(plain) : crafted.twinsInStep1 && firstHasTwins ? plain : withTwins(plain, modList, { perfectOnly: true });
    const stage2: StageSpec = {
      title: { k: `stage.step2.${otherSide}` },
      note: [{ k: `stage.step2Note.${otherSide}` }],
      req: { kind: 'item', item: held, targets: step2Targets, ...common, ...spareOf(positionsOf(planPrefixT), positionsOf(planSuffixT)),
        ...(crafted.step2Excluded.length ? { excluded: [...crafted.step2Excluded] } : {}) },
    };
    return [stage1, stage2];
  }

  /** The slots the base has on the side these mods are on. */
  const slotsOn = (list: readonly Target[]): number => limits[sideOf(list[0]!.modId) === 'prefix' ? 'prefixes' : 'suffixes'];
  /** Whether these mods, all on one side, are more than the base holds there: a jewel's third, by Potent Liquid Contempt. */
  const overfull = (list: readonly Target[]): boolean => list.length > 0 && positionsOf(list) > slotsOn(list);
  /** Whether these mods, all on one side, need every slot the base has there. */
  const full = (list: readonly Target[]): boolean => list.length > 0 && positionsOf(list) >= slotsOn(list);
  /** Which step of a split gets a jewel's one crafted modifier (craftedSlot.ts). `secondSide`: all that ends on step 2's side, a lock too. */
  const emotionSlotOf = (first: readonly Target[], second: readonly Target[], secondSide: readonly Target[] = second): EmotionSlot => emotionSlot({
    base: eng.data.bases.get(effectiveBase), priced: (name) => eng.prices.currency[`emotion:${name}`] !== undefined,
    sourceOf: (id) => eng.data.mods.get(id)?.source, first, second, firstPositions: positionsOf(first),
    over: { first: overfull(first), second: overfull(second) }, secondFull: full(secondSide),
  });
  /** Potent Liquid Contempt's mod, on the side step 1 did not fill: it opened the third slot and never comes off. */
  const allowedMod = (e: EmotionSlot, modId: string): ItemModInput[] => (e.contempt ? [{ modId, tierDisplay: 1, fractured: true }] : []);
  /** Step 1's mods as step 2 holds them, with the one a liquid emotion made marked. */
  const withCrafted = (held: ItemModInput[], id: string | undefined): ItemModInput[] => held.map((m) => (m.modId === id ? { ...m, crafted: true } : m));

  /** The mod as asked, with its tier's values ("+5 to Level of all Melee Skills"), not the template's X. */
  const askedText = (t: Target): string => {
    const mod = modById.get(t.modId);
    const tier = mod?.tiers.find((x) => x.display === t.tierDisplay);
    return mod && tier ? fillValues(tier.text ?? mod.text, tier.values).join(', ') : modText(t.modId);
  };

  /**
   * A fracture-first plan's three steps (fractureFirst.ts): step 0 makes a Rare holding only `lock`'s mod,
   * fractured; step 1 crafts the other side from it; step 2 finishes the fractured side, the lock kept throughout.
   * Step 1 can be started again from a new step 0 item (`rebuyable`, at step 0's price). Neither step 0 nor step 1
   * desecrates where step 2 could use the Desecration (the maintainer's call, 2026-11-20, as for the other splits).
   */
  function fractureStages(lock: LockedMod, b: {
    toInput: (t: Target) => TargetInput; plain: TargetInput[];
    spareOf: (pre: number, suf: number) => { spare?: { prefixes: number; suffixes: number } };
    common: { runes: string[]; playOut: boolean; effort: typeof effort; maxQuality?: number };
  }): StageSpec[] {
    const lockSide = sideOf(lock.target.modId) === 'prefix' ? 'prefixes' : 'suffixes';
    const firstSide = lockSide === 'prefixes' ? 'suffixes' : 'prefixes';
    const firstT = firstSide === 'prefixes' ? planPrefixT : planSuffixT;
    const text = askedText(lock.target);
    const locked: ItemModInput = { modId: lock.target.modId, tierDisplay: lock.target.tierDisplay, fractured: true };
    /** `also`: what else step 1 left on the lock's side for good (Potent Liquid Contempt's mod). */
    const item = (first: ItemModInput[], also: ItemModInput[] = []): ExistingItem => ({
      baseId: effectiveBase, level: effectiveLevel, rarity: 'rare',
      prefixes: lockSide === 'prefixes' ? [locked, ...also] : first, suffixes: lockSide === 'suffixes' ? [locked, ...also] : first,
      ...(runes.length ? { runes } : {}),
    });
    // A lock that is the only mod wanted on its side leaves step 2 nothing to do: step 1 is the last step
    // (`fractureShape`), with no Desecration saved for a step that never comes.
    const lockT = lockSide === 'prefixes' ? planPrefixT : planSuffixT;
    const shape = fractureShape({
      lockSide, firstPositions: positionsOf(firstT), lockSideOthers: positionsOf(lockT) - 1, limits, spare,
      firstHasDesecrated: firstT.some((t) => (modById.get(t.modId) ?? eng.data.mods.get(t.modId))?.source === 'desecrated'),
    });
    const { keepBone } = shape;
    // The lock itself is rolled, never forced (`fractureLocks`), so a jewel's crafted mod is between steps 1 and 2.
    const emotion = shape.stepTwo ? emotionSlotOf(firstT, lockT.filter((t) => t !== lock.target), lockT) : { step1Excluded: [] };
    const step1Out = [...(keepBone ? DESECRATIONS : []), ...emotion.step1Excluded];
    const stage0: StageSpec = { title: { k: 'stage.step0', p: { mod: text } }, note: [{ k: 'stage.step0Note' }], req: lock.roll,
      zero: { ...lock.zero, text, side: lockSide === 'prefixes' ? 'prefix' : 'suffix' } };
    const stage1: StageSpec = { title: { k: `stage.step1.${firstSide}` },
      note: [shape.stepTwo ? { k: `stage.fstep1Note.${firstSide}`, p: { mod: text } } : { k: 'stage.fstep1NoteLast', p: { mod: text } },
        ...(keepBone ? [{ k: 'stage.keepBone' }] : [])],
      redo: 'step0',
      req: { kind: 'lab', from: { item: item([]) }, targets: [...firstT.map(b.toInput), b.toInput(lock.target)], ...b.common,
        ...(step1Out.length ? { excluded: step1Out } : {}), spare: shape.step1Spare, rebuyable: true, baseCost: lock.zero.cost } };
    if (!shape.stepTwo) return [stage0, stage1];
    return [stage0, stage1,
      { title: { k: `stage.fstep2.${lockSide}` }, note: [{ k: 'stage.fstep2Note', p: { mod: text } }],
        req: { kind: 'item', item: item(withCrafted(heldMods(firstT), emotion.crafted), allowedMod(emotion, lockSide === 'prefixes' ? ALLOWED_SUFFIX_MOD : ALLOWED_PREFIX_MOD)),
          targets: b.plain, ...b.common, ...b.spareOf(positionsOf(planPrefixT), positionsOf(planSuffixT)) } },
    ];
  }

  /**
   * A plan that sockets the suffix rune (Serle's Triumph) last (runeLast.ts), from either side first: steps 1 and 2
   * make the prefixes and every wanted suffix but `last` (in `first`'s order) on the base without the rune, so its
   * suffix side is full by the end of step 2; step 3 sockets the rune and adds `last` (the same step both ways: the
   * page solves it once). Step 1 saves the Desecration for later, as a split's step 1 does. Steps 2 and 3 can both
   * need one (on the 7-mod Quarterstaff, step 3 is 1,050 div with a bone and 83,698 without), and an item holds one
   * desecrated mod at a time, so step 2 may desecrate but must finish with no desecrated mod on the item
   * (`boneFreeEnd`): a bone's junk is whittled or annulled off again by its end, and step 3, from that clean item,
   * can desecrate. Never priced with a bone the item has already spent.
   */
  function runeLastStages(r: RuneLast, first: 'prefixes' | 'suffixes', b: {
    toInput: (t: Target) => TargetInput; plain: TargetInput[];
    common: { runes: string[]; playOut: boolean; effort: typeof effort };
  }): StageSpec[] {
    const baseCost = baseEx;
    const common = { ...b.common, runes: r.without };
    const lastMod = modById.get(r.last.modId);
    const lastTier = lastMod?.tiers.find((x) => x.display === r.last.tierDisplay);
    const text = lastMod && lastTier ? fillValues(lastTier.text ?? lastMod.text, lastTier.values).join(', ') : modText(r.last.modId);
    const rune = RUNES.find((x) => x.id === r.rune)?.name ?? r.rune;
    const others = planSuffixT.filter((t) => t !== r.last);
    const firstT = first === 'prefixes' ? planPrefixT : others;
    const keepBone = !firstT.some((t) => (modById.get(t.modId) ?? eng.data.mods.get(t.modId))?.source === 'desecrated');
    const item = (prefixes: ItemModInput[], suffixes: ItemModInput[], runesIn: string[]): ExistingItem => ({
      baseId: effectiveBase, level: effectiveLevel, rarity: 'rare', prefixes, suffixes,
      ...(runesIn.length ? { runes: runesIn } : {}),
    });
    // Free slots as the page's other steps count them (`spareOf`): none when the player wants every slot asked.
    const free = (l: { prefixes: number; suffixes: number }, pre: number, suf: number) => (spare
      ? { prefixes: Math.max(0, l.prefixes - pre), suffixes: Math.max(0, l.suffixes - suf) } : { prefixes: 0, suffixes: 0 });
    const pre = positionsOf(planPrefixT);
    const suf = positionsOf(planSuffixT);
    const notLast = b.plain.filter((t) => !(t.modId === r.last.modId && t.slot === undefined));
    const p = { rune, mod: text };
    // Step 1: one side, the other side's every slot free (it doesn't matter yet), on the base without the rune.
    const firstSpare = first === 'prefixes'
      ? { prefixes: free(r.limitsWithout, pre, 0).prefixes, suffixes: r.limitsWithout.suffixes }
      : { prefixes: r.limitsWithout.prefixes, suffixes: free(r.limitsWithout, 0, suf - 1).suffixes };
    return [
      { title: first === 'prefixes' ? { k: 'stage.step1.prefixes' } : { k: 'stage.rl1s', p },
        note: [{ k: first === 'prefixes' ? 'stage.rl1Note' : 'stage.rl1sNote', p }, ...(keepBone ? [{ k: 'stage.keepBone' }] : [])],
        req: { kind: 'lab', from: { baseId: effectiveBase, level: effectiveLevel }, targets: firstT.map(b.toInput), ...common,
          ...(keepBone ? { excluded: [...DESECRATIONS] } : {}), spare: firstSpare, ...(baseCost === undefined ? {} : { baseCost }) } },
      { title: first === 'prefixes' ? { k: 'stage.rl2', p } : { k: 'stage.step2.prefixes' },
        note: [{ k: first === 'prefixes' ? 'stage.rl2Note' : 'stage.rl2sNote', p }], keep: { k: 'stage.rl2Keep', p },
        req: { kind: 'item', item: first === 'prefixes' ? item(heldMods(planPrefixT), [], r.without) : item([], heldMods(others), r.without),
          targets: notLast, ...common, boneFreeEnd: true, spare: free(r.limitsWithout, pre, suf - 1) } },
      { title: { k: 'stage.rl3', p }, note: [{ k: 'stage.rl3Note', p }],
        req: { kind: 'item', item: item(heldMods(planPrefixT), heldMods(others), runes), targets: b.plain, ...b.common, spare: free(limits, pre, suf) } },
    ];
  }

  const sourceOfMod = (id: string): string | undefined => (modById.get(id) ?? eng.data.mods.get(id))?.source;

  /** `t` rolled alone on a white base, without a Desecration (step 2 keeps it) or a Fracturing Orb. */
  const rollAlone = (t: { readonly modId: string; readonly tierDisplay: number }, aside = false): SolveRequest => withOrbOptions({ kind: 'lab', from: { baseId: effectiveBase, level: effectiveLevel }, targets: [{ modId: t.modId, tierDisplay: t.tierDisplay }],
    runes, effort: { ...effort, fractureOrb: false }, ...(aside ? whiteQualityReq : qualityReq),
    // A jewel holding a crafted mod takes no Fracturing Orb, so its lock is rolled without a liquid emotion.
    excluded: [...DESECRATIONS, ...emotionKeys(eng.data.bases.get(effectiveBase))], baseCost: baseEx ?? 0 }, orbOpts);

  /**
   * The mods a fracture-first plan could lock, the one tried first ahead: the rarest the player must have, read as the
   * dearest to roll alone on a white base. The rest are priced in the second round (otherLocks.ts, 2026-12-27). Each normal, ungrouped wanted mod is solved alone, without a
   * Desecration (step 2 keeps it) or the orb, and step 0 is priced from that (`stepZeroCost`). None where the plan
   * does not apply: a held item, one side only, a missing price, a mod in a group, or no roll that solved exactly.
   */
  async function fractureLocks(live: () => boolean): Promise<FractureLock[]> {
    // A Bloodforged mod can't be made on an item with a fractured one, so no lock could finish a craft that wants it.
    if (startItem || planPrefixT.length === 0 || planSuffixT.length === 0 || wantsForged(planT, sourceOfMod)) return [];
    const p0 = stepZeroPrices(eng.prices.currency);
    if (!p0) return [];
    // Only a lone mod: a group's members are interchangeable, and a slot of many cannot be one fractured mod.
    const candidates = planT.filter((t) => t.slot === undefined && !t.pseudo
      && (modById.get(t.modId) ?? eng.data.mods.get(t.modId))?.source === 'normal');
    const found: FractureLock[] = [];
    for (const t of candidates) {
      if (!live()) return [];
      const roll = rollAlone(t);
      let rolled = await recall(roll);
      if (!rolled) {
        try { rolled = await solve(roll).promise; } catch { return []; }
        void remember(roll, rolled);
      }
      const zero = stepZeroCost(rolled.markov, asideCost, p0, magicLimits(limits));
      if (!zero) continue;
      found.push({ target: t, zero, roll, rolled });
    }
    return found.sort((a, b) => b.rolled.markov.expectedCost - a.rolled.markov.expectedCost);
  }

  /** `lock` with the cheapest whole step 0: its roll may end on junk, which the orb needs anyway. */
  async function withFillers(lock: FractureLock, live: () => boolean): Promise<FractureLock | null> {
    const p0 = stepZeroPrices(eng.prices.currency);
    if (!p0) return null;
    // The roll needn't end on the mod alone: the item is filled to four mods for the orb anyway, so mods already
    // there save an Exalt instead of costing an Annulment. Any three others, on either side, asked as one solve
    // (`fractureRoll`), and at most four mods, so the orb still locks it one time in four.
    const side = sideOf(lock.target.modId) === 'prefix' ? 'prefixes' : 'suffixes';
    const roll = fractureRoll(lock.roll, side, limits);
    if (!roll) return lock;
    if (!live()) return null;
    let rolled = await recall(roll);
    if (!rolled) {
      try { rolled = await solve(roll).promise; } catch { return lock; }
      void remember(roll, rolled);
    }
    const zero = stepZeroCost(rolled.markov, asideCost, p0, magicLimits(limits));
    return zero && zero.cost < lock.zero.cost ? { ...lock, zero, roll, rolled } : lock;
  }

  /** "Start from a bought base?" (FindBases.tsx): the wanted mods a base can be bought with. */
  const boughtRows = baseRows(planT, { sourceOf: sourceOfMod, sideOf, textOf: askedText, tierOf: (t) => gameTier(eng.data, t.modId, t.tierDisplay), caps: limits });
  /** The bought item as the plan's first card draws it. */
  const boughtCard = (t: Target, kind: 'plain' | 'rare' | 'fractured'): CardItem => {
    const side = sideOf(t.modId) ?? 'prefix';
    const max = kind === 'plain' ? magicLimits(limits) : limits;
    const { stats: _white, ...base } = whiteCard;
    return { ...base, rarity: kind === 'plain' ? 'magic' : 'rare', properties: [T.t('card.itemLevel', { level: effectiveLevel })],
      slots: { prefixes: side === 'prefix' ? 1 : 0, maxPrefixes: max.prefixes, suffixes: side === 'suffix' ? 1 : 0, maxSuffixes: max.suffixes },
      lines: [{ lines: [askedText(t)], side, tier: gameTier(eng.data, t.modId, t.tierDisplay), ...(t.tierDisplay > 1 ? { note: T.t('card.orBetter') } : {}), ...(kind === 'fractured' ? { fractured: true } : {}) }] };
  };
  /** What rolling one of them alone on a white base costs, that base included. */
  const rollCost = async (row: BaseRow, signal: AbortSignal): Promise<number | null> => {
    const req = rollAlone(row);
    let r = await recall(req);
    if (!r && !signal.aborted) {
      const own = createSolver();
      const h = own.solve(req);
      signal.addEventListener('abort', h.cancel, { once: true });
      try { r = await h.promise; void remember(req, r); } catch { r = null; } finally { own.dispose(); }
    }
    return r && r.markov.feasible && r.markov.bound === 'exact' && Number.isFinite(r.markov.expectedCost) ? r.markov.expectedCost + (baseEx ?? 0) : null;
  };
  /** The steps from a base got for the craft, whatever the player pasted. */
  const asideSteps = (order: Order, lock?: LockedMod): StageSpec[] => buildStagesAsked(order, lock, !!startItem).map((spec) => (startItem ? { ...spec, aside: true as const } : spec));
  /** Work out every way of using each priced base (compareBases.ts); `finish` is what a plan costs besides its steps (quality, runes, a Perfect Flux). */
  const compareBought = (finish: (p: PlanResult) => number, white: number, each = false): FindBasesProps<PlanResult>['compare'] => (priced, update, signal) => compareBases<StageSpec, PlanResult>(
    priced.flatMap((base) => {
      const target = planT.find((t) => t.modId === base.modId && t.slot === undefined);
      return target ? plansFor(base, target, {
        baseId: effectiveBase, level: effectiveLevel, runes, sideOf, limits, onMagic: magicLimits(limits), textOf: askedText, sheet: eng.prices.currency, options: orbOpts, runeCost: runesPrice(runes, eng.prices.currency),
        rollAlone: (t) => rollAlone(t, !!startItem),
        // Beside a pasted item, the steps a new white base gets: that item is set aside.
        whole: () => asideSteps('whole')[0]!,
        fracture: (t, zero, roll) => asideSteps('fracture', { target: t, zero, roll }),
        rollOut: emotionKeys(eng.data.bases.get(effectiveBase)), forged: wantsForged(planT, sourceOfMod),
      }) : [];
    }), white, {
      update, signal, each,
      settle: async (stages, p) => {
        const plan: PlanResult = { order: p.shape === 'whole' ? 'whole' : 'fracture', stages };
        // Its parts follow each other, or it is no plan (handOver.ts).
        if (!partsFit(stages.map(partIn), (x, y) => eng.data.mods.get(x)?.text === eng.data.mods.get(y)?.text)) return null;
        // Step 2 is read from where step 1 really ends, as every plan on the page is.
        await carryLater([plan], () => !signal.aborted, () => undefined);
        const cost = planTotal(carryOver(eng, plan)).cost;
        return Number.isFinite(cost) ? { plan, cost: p.first + cost + finish(plan) } : null;
      },
    });

  /**
   * A saved plan's fracture-first lock, read back from it (savedFracture.ts), or null when it has none this craft
   * asks. A plan saved without step 0's pricing (`zero`) gets a stand-in holding only its price, which a run
   * replaces with today's pricing or drops (`run`): it is never drawn.
   */
  function lockOfPlan(plan: SharedPlan): FractureLock | null {
    const f = savedFracture(plan.stages);
    if (!f || startItem) return null;
    const target = planT.find((t) => t.modId === f.lock.modId && t.tierDisplay === f.lock.tierDisplay && t.slot === undefined && !t.pseudo);
    if (!target) return null;
    const zero: StepZero = f.zero ?? { cost: f.cost, perAttempt: 0, success: 1, annuls: 0, roll: 0, fill: { rarity: 'rare', mods: 4, orbs: [] } };
    return { target, zero, roll: f.roll, rolled: f.step0, step0: f.step0 };
  }
  const lockZeroKept = (plan: SharedPlan): boolean => !!savedFracture(plan.stages)?.zero;

  /** The side part 2 can't make, for an Essence only a Magic item takes (orders.ts): undefined for neither, and for both. */
  function mustBeFirst(): 'prefixes' | 'suffixes' | undefined {
    const all = [...mods.prefixes, ...mods.suffixes];
    const [pre, suf] = [essenceFirst(planPrefixT, all), essenceFirst(planSuffixT, all)];
    return pre === suf ? undefined : pre ? 'prefixes' : 'suffixes';
  }
  /** Which orders to solve: one side, then the other; both when asked to compare (orders.ts). */
  function ordersToTry(): Order[] {
    const heldItem = startItem ? [...startItem.prefixes, ...startItem.suffixes] : undefined;
    const asked = heldItem ? withTwins(planT, [...mods.prefixes, ...mods.suffixes], { held: heldIds, heldOnly: lockedCrafted.length > 0 }) : [];
    const side = (list: readonly Target[], type: 'prefix' | 'suffix') => (heldItem
      ? placesOf(asked.filter((t) => eng.data.mods.get(t.modId)?.type === type), new Set(list.map((t) => t.modId)), heldItem) : list.map((t) => t.modId));
    const chosen = chooseOrders(side(planPrefixT, 'prefix'), side(planSuffixT, 'suffix'), heldItem?.map((m) => m.modId), split, heldItem ? undefined : mustBeFirst());
    // Socketing the rune last (runeLast.ts) is weighed beside the splits, when the page picks the order.
    return runeLast && split === 'auto' ? ['runeLastPrefixes', 'runeLastSuffixes', ...chosen] : chosen;
  }

  /**
   * The craft as asked, in one string: every solve request it would send, plus the base price and the
   * targets as listed. When it no longer matches the one the results were worked out for, they're out of date.
   */
  /** A clean form on this base: no mods, runes, quality or results. */
  const clearTo = (id: string, name?: string): void => {
    setBaseId(id); setPastedBase(name ? { id, name } : null);
    setTargets([]); setLockedAdded([]); setUnread([]); setTwoWays([]); setRunes([]); setPlans([]); setTargetText(''); setQuality(''); setNotKept(null);
  };
  /**
   * The player picks a base. The one already chosen changes nothing. Another of the same family (Ruby Ring, Sapphire
   * Ring) takes the same mods and runes, so only the results go. Any other base keeps the mods and runes it can have too
   * (keepMods.ts), and the page names the ones it can't.
   */
  const changeBase = (id: string, name: string): void => {
    if (id === baseId && name === sampleBase) { setPastedBase({ id, name }); return; }
    const own = takeOwnOptions();
    if (own) { setFracture(own.fracture); setWhittle(own.whittle); }
    if (id === baseId) { setPastedBase({ id, name }); setPlans([]); return; }
    const base = eng.data.bases.get(id);
    const fits = base ? runes.filter((r) => runesFor(base).some((x) => x.id === r)) : [];
    const now = offeredMods(eng.data, id, fits);
    const { targets: kept, left } = keepMods(named, allMods, [...now.prefixes, ...now.suffixes]);
    const lost = runes.filter((r) => !fits.includes(r));
    clearTo(id, name);
    setTargets(kept); setRunes(fits); setQuality(quality);
    if (left.length + lost.length > 0) setNotKept({ mods: left, runes: lost });
  };
  /**
   * A craft from the recipe library or an example: fill the form as if the player had picked it (base, item level,
   * runes, each mod at its tier), then find the cheapest way. The solve starts on the next render, once the new
   * base's mod lists are in place (`pendingRun`).
   */
  const [pendingRun, setPendingRun] = useState<Preset | boolean>(false);
  const loadCraft = (c: RecipeCraft): void => {
    if (!eng.data.bases.get(c.baseId)) return;
    stop();
    setStartMode('white');
    setLevel(c.level); setLevelText(String(c.level));
    clearTo(c.baseId, c.baseName);
    setTargets(craftTargets(c));
    setRunes([...c.runes]);
    // A library craft or an example is worked out ahead of time with both extra options weighed
    // (tools/recipes/presolve.mjs): opened so, it shows that plan, rather than solving afresh without them.
    keepOwnOptions({ fracture, whittle });
    setFracture(true); setWhittle(true);
    setAvoidOn(null);
    setPendingRun(true);
    // The gallery sits below the form: bring the form, where the craft and its progress show, back into view.
    document.querySelector('.s-flow')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  /** The same mods from a new white base, in place of the owned item's plan: where that plan's start overs lead. */
  const startWhite = (): void => {
    stop();
    setBaseId(effectiveBase); setPastedBase(sampleBase ? { id: effectiveBase, name: sampleBase } : null);
    setLevel(effectiveLevel); setLevelText(String(effectiveLevel));
    setStartMode('white');
    setPendingRun(true);
    // To the plan, once the shorter form is drawn above it: the player pressed a step card's button, not the form's.
    setTimeout(() => document.querySelector('.s-results')?.scrollIntoView({ block: 'start' }), 100);
  };
  const tryExample = (ex: Example): void => loadCraft(recipeCraft(eng.data, ex, ex.example));
  const tryAny = (): void => tryExample(anyExample());
  /** The recipe library (RecipeLibrary.tsx): `#library` in the address, so the browser's Back works. */
  const libraryOpen = useLibraryOpen();
  const savedView = useSavedView();
  const profitView = useProfitView();
  /** The Atlas crafting page (AtlasView.tsx: waystones and tablets): `#atlas` in the address, like the library. */
  const waystonesOpen = useWaystonesOpen();
  /** The Tools page (ToolsView.tsx): the overlay and the price check extension, `#tools` in the address. */
  const extensionOpen = useExtensionOpen();
  /** The Crafting tips page (TipsView.tsx), `#tips` in the address. */
  const tipsOpen = useTipsOpen();
  // The library, Waystones, Tools and Crafting tips pages sit over the planner, which stays drawn beneath them: a
  // walkthrough of the planner waits until the player is back on it, rather than lighting a part they can't see over
  // another page's cards.
  // (The craft-along notes no longer start on their own when the first plan lands: they dimmed the page at the moment
  // its cost appeared, 2026-12-05 review. A line under Start crafting says the same thing.)
  const elsewhere = libraryOpen || waystonesOpen || extensionOpen || tipsOpen;
  /** A recipe opened from the library: the planner shows (a history entry of its own, so Back returns to the library). */
  const openRecipe = (c: RecipeCraft): void => { leaveLibrary('push'); loadCraft(c); };

  const craftKey = ((): string => {
    try {
      const orders = ordersToTry();
      return JSON.stringify({ orders, reqs: orders.map((o) => buildStages(o).map((st) => st.req)), baseDiv: basePrice.div, startMode, targets, runes });
    } catch { return ''; }
  })();

  /** Why a list of unwanted mods can't be worked out: too few okay to fill a side. */
  const avoidProblem: Msg | undefined = avoiding?.short ? { k: `avoid.short.${avoiding.short}`, p: { need: avoiding.slots[avoiding.short] } } : undefined;

  /** Work the craft out. With a shared plan (`preset`), its steps are the answers, at the prices they were
   *  worked out on, and nothing is solved; it is used only when it answers every step this craft asks. With
   *  `today` (a plan the recipe library opens), each step is asked of this browser and the server first, and the
   *  plan is shown with their answers, at today's prices, when they answer every step (todayPlan.ts). */
  // Six tier 1 mods or more: a popup says it can take around half an hour before the solve starts (the maintainer's
  // call, 2026-12-03: players should know before they press, not find out from a bar that barely moves).
  // Every craft asks (the maintainer's call, 2026-12-03); a small one can be told not to ask again, a big one always asks.
  const [askBig, setAskBig] = useState(false);
  const [askNever, setAskNever] = useState(false);
  const isBig = bigCraftTier1(targets) >= BIG_CRAFT_TIER1;
  /** Why Find waits (AvoidMods.tsx says its own problem). */
  const waits: Msg | undefined = heldMissing ?? (targets.length === 0 ? { k: avoid ? 'avoid.nothing' : 'run.needMod' } : cannot && { k: 'run.seeMods' });
  const runOrAsk = (): void => {
    primeSound();
    visitSteps.reach(STEP.search);
    if (!isBig && readStored(ASK_RUN_KEY) === '0') { void run(); return; }
    setAskNever(false);
    setAskBig(true);
  };
  const startAsked = (): void => {
    primeSound();
    if (!isBig && askNever) writeStored(ASK_RUN_KEY, '0');
    setAskBig(false);
    void run();
  };
  useEffect(() => {
    if (!askBig) return undefined;
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') setAskBig(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [askBig]);

  /** The base's price at other rates than the ones on screen: typed in divine, it is another price in exalts. */
  const baseAt = (r: Rates): number | undefined => readPrice(basePrice, perUnit({ ...r, orbs: eng.prices.currency })) ?? undefined;
  const shownAs = (p: Preset) => ({ id: p.id, ...(p.plan.asOf ? { asOf: p.plan.asOf } : {}), rates: p.plan.rates });

  async function run(preset?: Preset): Promise<boolean> {
    // A fresh run after a saved plan shown at its own rates takes today's back first.
    if (!preset && shown && baseAt(sheetRates) !== baseEx) {
      setShown(null);
      setPlans([]);
      setPendingRun(true);
      return false;
    }
    if (targets.length === 0) { setSolveError({ k: avoid ? 'avoid.nothing' : 'err.noMods' }); return false; }
    if (avoidProblem) { setSolveError(avoidProblem); return false; }
    // Said beside the button and the mods already. A saved plan is shown all the same: it was worked out.
    if (!preset && (heldMissing || cannot)) return false;
    // A held item the game won't let you craft on (Corrupted, Sanctified, Unique…) gets no plan, only why.
    if (startMode === 'paste' && startReading && startReading.problems.length > 0) { setSolveError(startReading.problems.join(' ')); return false; }
    setSolveError(null);
    setPlans([]);
    setUsing(null);
    setSource(null);
    setChecking(false);
    setCheckingLocks(false);
    setFirstRoundDone(false);
    setSettled(false);
    setStoppedEarly(false);
    stopped.current = false;
    const runId = ++runIdRef.current;
    const startedAt = clock.now();
    /** The run is over with its final plan: a long one chimes (doneSound.ts), so a player in another window knows. */
    const finishedRun = (): void => {
      if (runIdRef.current === runId && clock.now() - startedAt >= LONG_RUN_MS) playDone();
    };
    const askedCode = craftCodeRef.current;
    const orders = ordersToTry();
    // The cards and the base price the results are drawn with, as they were when asked: edits after this
    // mark the results out of date rather than redraw half of them.
    setSolved({ key: craftKey, start: startCard ?? whiteCard, end: targetCard, firstBase: startItem ? undefined : baseEx, owned: !!startItem, white: { start: whiteCard, base: baseEx }, asked: nowAsked });
    const tally = { cached: 0, here: 0 };
    // The "Fracture here?" checks wait for this run: they share the tab's one solver with it.
    let release = (): void => undefined;
    holdFractureChecks(new Promise<void>((r) => { release = r; }));
    // Every step of every order: none needs another's answer (step 2 starts from the item step 1 aims for,
    // and is linked to step 1's real endings only when shown — carry.ts). Each is looked up first (this tab,
    // then the server's checked answers), and the rest are solved here, in the browser.
    // Fracture first, from a white base (fractureFirst.ts): the mod it locks is picked, and its step 0 priced, before
    // its steps 1 and 2 can be asked (step 1 starts over at step 0's price). A second or so per wanted mod.
    setRunLabel([{ k: 'run.choosing' }]);
    setRunNow([]);
    setRunCount(null);
    // The clock starts at the Find press. The usual time is the popup's own rough estimate, by tier 1 count, said only
    // from "a few minutes" up: below that it can be far too low (a 6-mod Vaal Greaves with no tier 1 asked for "a few
    // seconds" and ran past 4 minutes, 2026-12-16). None for a saved plan, which opens on its steps.
    const since = clock.now();
    const usual = preset || bigCraftTier1(targets) < USUAL_FROM_TIER1 ? null : solveTimeKey(bigCraftTier1(targets));
    setRunning({ stage: 0, of: 1, p: { phase: 'solve', fraction: 0 }, since, usual });
    // A saved plan's fracture-first way is read back from the plan (savedFracture.ts), never worked out again: an
    // opened plan shows every way the page that saved it showed. Worked out afresh only when the plan doesn't fit.
    /** `lock:N`: a further mod fracture first could lock (otherLocks.ts), its plan shown only once it is the cheapest lock. */
    type Job = StageJob<StageSpec> & { readonly order: Order | LockOrder | AsideOrder };
    const jobsFor = (l: FractureLock | null): { shapes: Order[]; jobs: Job[] } => {
      const sh: Order[] = l ? [...orders, 'fracture'] : [...orders];
      return { shapes: sh, jobs: sh.flatMap((order) => buildStages(order, l ?? undefined).map((spec, i) => ({ order, i, spec }))) };
    };
    const saved = new Map((preset?.plan.stages ?? []).map((st) => [stageKey(st.req), st.result]));
    // Fracture first plays a Fracturing Orb: weighed only where the craft weighs the orb.
    let lock = preset && split === 'auto' && fracture ? lockOfPlan(preset.plan) : null;
    let { shapes, jobs } = jobsFor(lock);
    let otherLocks: FractureLock[] = [];
    // A plan saved before 2026-12-24 asked fracture first's step 2 without a group's mods: it opens as it was saved.
    if (preset) jobs = jobs.map((j) => {
      const was = j.order === 'fracture' && !saved.has(stageKey(j.spec.req)) ? stepTwoBeforeGroups(j.spec.req) : null;
      return was && saved.has(stageKey(was)) ? { ...j, spec: { ...j.spec, req: was } } : j;
    });
    // A plan saved before the rune could be socketed last (2026-12-05) holds none of those steps: it opens as saved,
    // without them, rather than being worked out again for a plan it never showed.
    if (preset && jobs.some((j) => isRuneLast(j.order)) && !jobs.some((j) => isRuneLast(j.order) && saved.has(stageKey(j.spec.req)))
      && jobs.every((j) => isRuneLast(j.order) || saved.has(stageKey(j.spec.req)))) {
      shapes = shapes.filter((o) => !isRuneLast(o));
      jobs = jobs.filter((j) => !isRuneLast(j.order));
    }
    /** Step 2 of `order` as a new white base's plan asks it: from an item with nothing of the pasted one on it (`heldPartTwo`). */
    const partTwoAside = (order: Job['order']): StageSpec | undefined => (startItem ? buildStages(shapeOf(order), undefined, true)[1] : undefined);
    if (preset && startItem) jobs = jobs.map((j, k) => {
      const two = j.i === 1 && !saved.has(stageKey(j.spec.req)) && heldPartTwo(jobs, k - 1, true) === k ? partTwoAside(j.order) : undefined;
      return two && saved.has(stageKey(two.req)) ? { ...j, spec: two } : j;
    });
    const exact = !!preset && jobs.every((j) => saved.has(stageKey(j.spec.req)));
    // Each saved step counts the quality of its new bases as its own request said, or not at all (before 2026-12-30).
    if (exact) jobs = jobs.map((j) => ({ ...j, spec: { ...j.spec, req: asSaved(j.spec.req, preset.plan.stages) } }));
    // A saved plan asks its steps with the base at its own day's price. Once the divine rate had moved, a base typed as
    // "1 divine" was another price here, no step matched, and the plan was worked out again (12 of the library's 16
    // hand-picked crafts, 2026-12-29). So the page takes the plan's rates and asks again; if it still holds other steps
    // than this craft's, today's rates come back and it is worked out afresh.
    if (!exact && preset && (preset.atItsRates || baseAt(preset.plan.rates) !== baseEx)) {
      setRunning(null); setRunLabel([]); release();
      if (preset.atItsRates) { setShown(null); setPendingRun(true); return false; }
      setShown(shownAs(preset));
      return new Promise((ok) => { setPendingRun({ ...preset, atItsRates: ok }); });
    }
    // A saved plan opens as it is: nothing to wait for, so no search in the visit's numbers (visitSteps.ts).
    if (!exact) visitSteps.searchStarted();
    if (!exact && split === 'auto' && fracture) {
      const going = (): boolean => runIdRef.current === runId && !stopped.current;
      const found = await fractureLocks(going);
      lock = found[0] ? await withFillers(found[0], going) : null;
      otherLocks = lock ? found.slice(1) : [];
      ({ shapes, jobs } = jobsFor(lock));
    }
    if (runIdRef.current !== runId || stopped.current) { if (runIdRef.current === runId) visitSteps.searchEnded('stopped'); setRunning(null); setRunLabel([]); release(); return false; }
    // Asked with the base at another day's price, today's answers would add up two sheets: shown as saved instead.
    let served = exact && preset.today && !preset.atItsRates ? await servedToday(preset.plan.stages) : null;
    if (runIdRef.current !== runId) { setRunning(null); setRunLabel([]); release(); return false; }
    if (exact && lock?.step0) {
      // Step 0 at today's prices: the roll as served today, the orbs at today's sheet. Where it can't be priced so,
      // the plan is shown as saved (nothing of two sheets mixed); a plan saved without its step 0 priced
      // (`zero`, before 2026-11-24) can then not show fracture first.
      const k0 = jobs.findIndex((j) => j.spec.zero);
      const rolled = served?.get(stageKey(lock.roll))?.result;
      const z = rolled ? todayZero(lock.roll, rolled, eng.prices.currency, magicLimits(limits)) : null;
      const spec0 = jobs[k0]!.spec;
      if (served && z && rolled) {
        const base = startOverCost(lock.roll, eng.prices.currency);
        const markov = withFields(rolled.markov, { expectedCost: z.cost - base }, ['replay']);
        lock = { ...lock, step0: { ...rolled, markov } };
        jobs[k0] = { ...jobs[k0]!, spec: { ...spec0, zero: { ...z, text: spec0.zero!.text, side: spec0.zero!.side } } };
      } else served = null;
      if (!served && !lockZeroKept(preset.plan)) {
        lock = null;
        shapes = shapes.filter((o) => o !== 'fracture');
        jobs = jobs.filter((j) => j.order !== 'fracture');
      }
    }
    setShown(exact && !served ? shownAs(preset) : null);
    setOpenedPlan(exact ? preset.id : undefined);
    if (!exact) saved.clear();
    // Filled, not holes: `filter` skips a hole, which counted every step as done before any was.
    const results: (SolveResult | undefined)[] = jobs.map(() => undefined);
    const fractions = jobs.map(() => 0);
    // A step is done only when its final answer is back, not its preview (`stepsProgress`).
    const finals = jobs.map(() => false);
    /** Steps showing a preview: their bar restarts for the second solve (`fractions` again from 0). */
    const weighing = jobs.map(() => false);
    /** The first job of the second round, once it starts: its bar counts only its own steps, from 0. */
    let roundFrom = 0;
    /** Round two's likely size, before it starts: each plan's last step, from a white base (restartStep.ts). */
    const roundTwoGuess = startItem ? 0 : shapes.filter((o) => o !== 'whole').length;
    /** The bar never goes back (2026-12-16: it fell 99% to 88%, and to 0% when round two began). */
    let shownFraction = 0;
    /** A step's bar where its preview came in: its second solve carries on from there (`afterPreview`). */
    const previewAt = jobs.map(() => 0);
    const report = (): void => {
      // The words count every step of both rounds; the bar is one bar for both (`searchFraction`).
      const g = stepsProgress(finals, weighing, fractions, weighingKey('run.weighing', orbOpts));
      shownFraction = Math.max(shownFraction, searchFraction(finals, weighing, fractions, roundFrom, roundTwoGuess + 2 * otherLocks.length));
      const checks: Msg[] = [...(jobs.some((j, k) => j.alt && !finals[k]) ? [{ k: 'run.checkRestart' }] : []),
        ...(jobs.some((j, k) => isLockOrder(j.order) && !finals[k]) ? [{ k: 'run.checkLocks' }] : [])];
      setRunLabel(roundFrom ? [...checks.slice(0, 1), ...g.words] : g.words);
      setRunCount(g.words.find((m) => m.k === 'run.steps') ?? null);
      // The step on screen as "Now:": the first one being worked on here (several run side by side).
      const k = [...running.keys()].filter((x) => !finals[x]).sort((a, b) => a - b)[0];
      const job = k === undefined ? undefined : jobs[k];
      if (job) {
        const third = jobs.find((j) => j.order === job.order && j.i === 2)?.spec.title.p;
        const shape = shapeOf(job.order);
        const doing: Msg[] = isLockOrder(job.order) ? [{ k: 'run.checkLocks' }] : job.alt ? [{ k: 'run.checkRestart' }] : weighing[k!] ? [{ k: weighingKey('run.weighing', optionsOf(job.spec.req)) }] : [];
        setRunNow([{ k: `order.${shape}`, ...(isRuneLast(shape) && third ? { p: third } : {}) }, job.spec.title, ...doing]);
      } else setRunNow(checks.slice(0, 1));
      setRunning({ stage: g.done, of: jobs.length, p: { phase: 'solve', fraction: shownFraction }, since, usual });
    };
    /** The lock whose plan stands as fracture first's: the rarest mod's until another proves cheaper (`settleLock`). */
    let lockShown: 'fracture' | LockOrder = 'fracture';
    const planOf = (order: Order): PlanResult | null => {
      return planUnder(order, order === 'fracture' ? lockShown : order);
    };
    /** The plans whose last step stays as first solved, never starting over: cheaper once every new base's quality is counted. */
    const staysPut = new Set<string>();
    /** The step 2 that job `k`, a step 1 that sets the pasted item aside, makes ask for the wrong item (newBasePlans.ts), and what it should ask. */
    const wrongPartTwo = (k: number): { readonly k: number; readonly spec: StageSpec } | undefined => {
      // A saved plan opens as it was saved, with nothing to work out.
      const two = exact || !results[k] ? undefined : heldPartTwo(jobs, k, setAsideFirst(results[k].markov));
      const spec = two === undefined ? undefined : partTwoAside(jobs[k]!.order);
      return two !== undefined && spec && stageKey(spec.req) !== stageKey(jobs[two]!.spec.req) ? { k: two, spec } : undefined;
    };
    /** Asks it again from the new base's item, its answer from the pasted one's let go. `done`: that one was already worked out. */
    const mendPartTwo = (k: number): { readonly k: number; readonly done: boolean } | undefined => {
      const two = finals[k] ? wrongPartTwo(k) : undefined;
      if (!two) return undefined;
      const done = finals[two.k]!;
      jobs[two.k] = { ...jobs[two.k]!, spec: two.spec };
      results[two.k] = undefined; fractions[two.k] = 0; finals[two.k] = false; weighing[two.k] = false; previewAt[two.k] = 0;
      pruned.delete(two.k);
      return { k: two.k, done };
    };
    /** By step 1, the step 2 to work out again in its turn; and the ones being worked out that must be asked again. */
    const owed = new Map<number, number>();
    const askAgain = new Set<number>();
    const planUnder = (order: Order, key: Job['order'], put = staysPut.has(key)): PlanResult | null => {
      // Until its step 2 is asked again: its step 1 so far (a preview) sets the pasted item aside.
      if (startItem && wrongPartTwo(jobs.findIndex((j) => j.order === key && j.i === 0))) return null;
      const got = assemble(key, jobs, results, finals);
      if (!got) return null;
      const { stages, superseded } = put ? withoutStartOver(got) : got;
      return { order, stages, ...(superseded.length ? { superseded: superseded.map(({ spec, result }) => ({ req: spec.req, result })) } : {}) };
    };
    /** Weigh each plan's last step both ways: a start over at what it really costs (trueRestart.ts), the quality of the bases it uses included. */
    const weighStartOvers = async (orders: readonly (Order | AsideOrder)[]): Promise<void> => {
      for (const o of orders) {
        const key = o === 'fracture' ? lockShown : o;
        const [over, put] = [planUnder(shapeOf(o), key, false), planUnder(shapeOf(o), key, true)];
        if (!over?.superseded || !put) continue;
        await carryLater([over, put], going, () => undefined);
        const cost = (p: PlanResult): number => { const c = carryOver(eng, p); const t = planTotal(c); return t.floor ? Infinity : t.cost + besides(c); };
        if (cost(put) < cost(over)) staysPut.add(key);
      }
    };
    /** A white base's plans, worked out last for a pasted item whose own plan may cost more (newBasePlans.ts). */
    let asides: Order[] = [];
    const sameText = (x: string, y: string): boolean => eng.data.mods.get(x)?.text === eng.data.mods.get(y)?.text;
    const asidePlan = (order: Order): PlanResult[] => {
      const got = planUnder(order, asideOf(order));
      return got ? [got] : [];
    };
    /** A plan whose parts do not follow each other is none, while another does (handOver.ts). */
    const sound = (all: PlanResult[]): PlanResult[] => { const fit = all.filter((p) => partsFit(p.stages.map(partIn), sameText)); return fit.length ? fit : all; };
    const plansNow = (): PlanResult[] => sound([...shapes.flatMap((order) => planOf(order) ?? []), ...asides.flatMap(asidePlan)]);
    /** Show every order whose steps are all back, as soon as they are: the first answer needn't wait for the rest. */
    const publish = (): void => {
      if (runIdRef.current !== runId) return;
      const done = plansNow();
      if (done.length === 0) return;
      setPlans(done);
      // A finished order with a big step 1 is carried into step 2 once its endings are worked out, in turns.
      const final = done.filter((p) => jobs.every((j, k) => j.order !== (p.stages[0]?.spec.aside ? asideOf(p.order) : p.order) || finals[k]));
      void carryLater(final, () => runIdRef.current === runId, publish);
      setSource({ ...tally });
    };
    // Step 0 is already solved: its plan is the roll, its cost the whole step (the first base left to the total).
    const setStepZero = (k: number, l: FractureLock): void => {
      const z = jobs[k]!.spec.zero;
      if (!z) return;
      fractions[k] = 1; finals[k] = true;
      if (l.step0) { results[k] = l.step0; return; }
      const markov = withFields(l.rolled.markov, { expectedCost: z.cost - asideCost }, ['replay']);
      results[k] = { ...l.rolled, markov };
    };
    const first = lock;
    if (first) jobs.forEach((_, k) => setStepZero(k, first));
    // A plan whose finished steps already cost another finished plan's total can't be the cheapest (planSkip.ts): its
    // steps still to come are not solved, and one being solved is stopped. Fracture first's step 0 counts as a step.
    const totalOf = (order: string, stages: readonly { readonly result: SolveResult }[]) => {
      const spec = (jobs.find((j) => j.order === order) ?? jobs[0]!).spec;
      const plan: PlanResult = { order: shapeOf(order), stages: stages.map((st) => ({ spec, result: st.result })) };
      const t = planTotal(plan);
      // With the quality of its bases: without it a plan was stopped for one that costs more once every base is raised.
      return { cost: t.cost + besides(plan), floor: t.floor };
    };
    const lost = (order: string): boolean => (isLockOrder(order) ? lockLost(lockSpent(order, jobs, results, finals), bestShown) : beaten(order, [...shapes, ...asides.map(asideOf)], jobs, results, finals, totalOf));
    /** The cheapest plan so far as the page shows it (step 2 carried), what a further lock has to beat; set in round two. */
    let bestShown = Infinity;
    // The quality of its bases included: two locks were compared without it, and the one kept could cost more (2026-12-30).
    const shownCost = (p: PlanResult): number => { const c = carryOver(eng, p); const t = planTotal(c); return t.floor ? Infinity : t.cost + besides(c); };
    const refreshBest = async (): Promise<void> => {
      // A plan not carried yet reads another cost than the one it is shown at.
      await carryLater(plansNow(), () => runIdRef.current === runId, () => undefined);
      bestShown = Math.min(Infinity, ...plansNow().map(shownCost));
    };
    /**
     * A further lock's plan is back whole: it stands as fracture first's where it is cheaper than the lock's before it,
     * and the dearer one's answers are let go (a big craft's tables are hundreds of MB).
     */
    const settleLock = async (order: LockOrder): Promise<void> => {
      // The kept lock's own step 2 able to start over: nothing to choose between.
      if (order === lockShown) { await refreshBest(); return; }
      if (!jobs.every((j, k) => j.order !== order || (finals[k] && results[k]))) return;
      const got = assemble(order, jobs, results, finals);
      if (!got) return;
      const plan: PlanResult = { order: 'fracture', stages: got.stages };
      const now = planOf('fracture');
      await carryLater(now ? [plan, now] : [plan], () => runIdRef.current === runId, () => undefined);
      const wins = shownCost(plan) < (now ? shownCost(now) : Infinity);
      const out = wins ? lockShown : order;
      if (wins) lockShown = order;
      jobs.forEach((j, k) => { if (j.order === out) results[k] = undefined; });
      if (wins) { await refreshBest(); publish(); }
    };
    /** Jobs being solved, by index, and those stopped because their plan lost: they end without an answer. */
    const running = new Map<number, SolveHandle>();
    const pruned = new Set<number>();
    // The same step asked by two plans (the rune socketed last's step 3, whichever side came first) is solved once:
    // the second waits for the first's answer (`twinsOf`).
    const twinsOf = twinFinder(jobs, (j) => stageKey(j.spec.req));
    /** A step whose every plan (its own and its twins') can no longer be the cheapest. */
    const losing = (k: number): boolean => [k, ...twinsOf(k)].every((x) => !jobs[x]!.alt && lost(jobs[x]!.order));
    const pruneLosers = (): void => {
      for (const [k, h] of running) if (losing(k)) { pruned.add(k); h.cancel(); }
    };
    const shareWithTwins = (k: number): void => {
      for (const k2 of twinsOf(k)) {
        if (finals[k2] || !results[k]) continue;
        results[k2] = results[k]; fractions[k2] = 1; finals[k2] = true;
      }
    };
    const live = new Set<SolveHandle>();
    handle.current = { cancel: () => { for (const h of [...live]) h.cancel(); } };
    let failed = false;
    /** Steps whose solver crashed once: most crashes are memory, and a step alone in the tab has more of it. */
    const retried = new Set<number>();
    /** Look the steps `keys` up (this tab, then the server's checked answers), and solve the rest here. */
    const solveAll = async (keys: readonly number[]): Promise<void> => {
      report();
      // This tab's answers, then the server's checked ones, all looked up at once: a look-up never solves.
      const look = async (k: number): Promise<void> => {
        const job = jobs[k]!;
        // Step 0 is set above, priced as the whole step. Its request is the lone roll, remembered (`remember`) at
        // the roll's own price: read back here, it dropped the Fracturing Orb tries from the total.
        if (job.spec.zero) return;
        const now = served?.get(stageKey(job.spec.req));
        const kept = now ? undefined : saved.get(stageKey(job.spec.req));
        // This browser's own answers (the tab's, then its disk's, kept across reloads: solveDisk.ts), else the
        // server's: a step 2 too (it starts from the item step 1 made) when another player's plan for it proved out.
        const found = now ?? (kept ? { result: kept, here: true } : await lookUp(job.spec.req));
        if (!found || runIdRef.current !== runId) return;
        if (!found.here) tally.cached++;
        results[k] = found.result; fractions[k] = 1; finals[k] = true; report(); publish();
      };
      await Promise.all(keys.map(look));
      await Promise.all(keys.flatMap((k) => mendPartTwo(k)?.k ?? []).map(look));
      if (runIdRef.current !== runId) return;
      // Every step left is solved here, in the browser: side by side, as many as the machine allows
      // (`parallelSolvers`). Alone, a step runs on the page's own solver. Side by side, each step gets a fresh
      // worker, ended when it is done: a finished worker keeps the heap it grew to. A held Quarterstaff's
      // parallel runs died of V8 OOMs (2026-11-18) until this and `runInLanes`' heavy-alone rule.
      // Fracture first's steps go last: by then another plan may already cost less than its step 0, and nothing
      // after step 0 can make it cheaper (exact), so they are skipped.
      const left = keys.filter((k) => results[k] === undefined)
        .sort((x, y) => Number(jobs[x]!.order === 'fracture') - Number(jobs[y]!.order === 'fracture'));
      const lanes = parallelSolvers(left.length);
      if (roundFrom) await refreshBest();
      // A heavy part runs alone (`runInLanes`): the second solve, which a preview announces.
      await runInLanes(left, Array.from({ length: lanes }, (_, i) => i), async (asked, _lane, { heavy, onYield }) => {
        const k = (finals[asked] ? owed.get(asked) : undefined) ?? asked;
        const job = jobs[k]!;
        if (losing(k)) { pruned.add(k); finals[k] = true; report(); return 'done'; }
        const twinDone = twinsOf(k).find((x) => finals[x] && results[x]);
        if (twinDone !== undefined) { shareWithTwins(twinDone); report(); publish(); return 'done'; }
        if (twinsOf(k).some((x) => running.has(x))) return 'done';
        // Its second try after a crash: alone, on a worker of its own.
        if (retried.has(k) && !heavy()) return 'yielded';
        const own = lanes > 1 || retried.has(k) ? createSolver() : undefined;
        const run = own ? own.solve : solve;
        let yielded = false;
        // While a Whittling or Fracturing Orb solve runs, the answer without them is shown (never dearer).
        const h: SolveHandle = run(job.spec.req, (p) => {
          fractions[k] = Math.max(fractions[k]!, weighing[k] ? afterPreview(previewAt[k] ?? 0, p.fraction) : p.fraction);
          report();
        }, (preview) => {
          results[k] = preview;
          weighing[k] = true;
          // The second solve starts its own count from 0: the step's bar carries on from where it stood.
          previewAt[k] = fractions[k]!;
          report();
          publish();
          if (!heavy()) { yielded = true; h.cancel(); }
        }, () => {
          // Grown big (markovFromItem.ts `BIG_SOLVE_BYTES`): it runs alone, or makes way for the big one already running.
          // Side by side, a twelve-mod amulet's steps took a player's Chrome tab past 3 GB, and it died (2026-12-16).
          if (!heavy()) { yielded = true; h.cancel(); }
        });
        onYield(() => { yielded = true; h.cancel(); });
        live.add(h);
        running.set(k, h);
        try {
          const result = await h.promise;
          void remember(job.spec.req, result);
          if (askAgain.delete(k)) return 'yielded';
          results[k] = result;
          fractions[k] = 1;
          finals[k] = true;
          const two = mendPartTwo(k);
          if (two?.done) owed.set(k, two.k);
          else if (two && running.has(two.k)) { askAgain.add(two.k); running.get(two.k)!.cancel(); }
          tally.here++;
          report();
          publish();
          // Its plan goes up for the server to check and share (`sendPlan`), a held step 2 included.
          // A further lock's goes up only if its plan is the one kept: the server keeps plans for good.
          if (!isLockOrder(job.order)) void sendPlan(job.spec.req, result);
          shareWithTwins(k);
          if (twinsOf(k).length) { report(); publish(); }
          if (isLockOrder(job.order)) await settleLock(job.order);
          else if (job.alt) { await weighStartOvers([job.order]); publish(); await refreshBest(); }
          pruneLosers();
          return two?.done ? 'yielded' : 'done';
        } catch (e) {
          if (askAgain.delete(k) && !stopped.current && !failed) return 'yielded';
          // Stopped because its plan can no longer be the cheapest (`pruneLosers`): done, with no answer.
          if (pruned.has(k)) { results[k] = undefined; weighing[k] = false; finals[k] = true; report(); return 'done'; }
          // Stopped to make way: its preview (if it got that far) stays on screen until it is solved again.
          if (yielded && isCancelled(e) && !stopped.current && !failed) return 'yielded';
          // One more try before the whole search fails with it. Not after an update: only a reload finds the files.
          if (!isCancelled(e) && !isAppUpdated(e) && !stopped.current && !failed && !retried.has(k)) {
            retried.add(k);
            results[k] = undefined; weighing[k] = false;
            return 'yielded';
          }
          // A preview is no answer once its solve stopped, unless the player stopped the search to use the plan on
          // screen: then the preview they were shown (a whole plan, without the moves still being weighed) stays.
          if (isLockOrder(job.order) || !(stopped.current && isCancelled(e) && results[k]?.preview)) results[k] = undefined;
          weighing[k] = false;
          // A second-round step that fails or is stopped is dropped: the plans before it stand.
          if (job.alt || isLockOrder(job.order)) { finals[k] = true; return 'done'; }
          if (!isCancelled(e) && !failed) {
            failed = true;
            setSolveError(e instanceof Error ? e.message : String(e));
            for (const o of [...live]) if (o !== h) o.cancel();
          }
          return 'stop';
        } finally {
          live.delete(h);
          running.delete(k);
          own?.dispose();
        }
      }, () => stopped.current || failed);
    };
    await solveAll(jobs.map((_, k) => k));
    if (!failed && !stopped.current && runIdRef.current === runId) setFirstRoundDone(true);
    // Round two (restartStep.ts), from a white base, whatever its size: each split's step 2 (and fracture first's)
    // able to start over by redoing what came before it. The first plan is on screen meanwhile, with a note that
    // this is still running; an answer from this round replaces a step only where it is exact and cheaper.
    // A split stopped because its plan lost (`pruned`) is settled: it does not hold the round back (splitStepTwos).
    const splitTwos = splitStepTwos(shapes, jobs, results, pruned);
    /** The last step of the plan of `order` able to start over by redoing what came before it, or none. */
    const startOver = (order: Order | AsideOrder): Job[] => {
      const asked = order === 'fracture' ? lockShown : order;
      const mine = jobs.map((j, k) => ({ j, k })).filter(({ j }) => j.order === asked && !j.alt);
      const last = mine[mine.length - 1];
      if (!last || last.j.spec.req.kind !== 'item' || !finals[last.k] || !results[last.k]) return [];
      const before = mine.slice(0, -1).map(({ k }) => results[k]);
      if (before.some((r) => !r || r.markov.bound !== 'exact')) return [];
      const fresh = restartable(last.j.spec.req, redoCost(before as SolveResult[], asideCost));
      // A shared plan's own step: priced today, the steps before it cost what they do today, but the plan asks
      // the step it saved (the one the server answers, and the recipe card prices: fillCore.mjs `cheapestWay`).
      const req = exact && fresh ? savedRestart(preset.plan.stages, fresh) ?? fresh : fresh;
      // A shared plan is used as it was saved: only the steps it holds.
      if (!req || (exact && !saved.has(stageKey(req)))) return [];
      const redo: Redo = order === 'fracture' ? 'step0step1' : isRuneLast(shapeOf(order)) ? 'step1step2' : 'step1';
      return [{ order: asked, i: last.j.i, alt: true, spec: { ...last.j.spec, req, redo,
        note: [...(last.j.spec.note ?? []), { k: `stage.restarts.${redo}` }] } }];
    };
    const add = (more: readonly Job[]): number[] => more.map((j) => {
      jobs.push(j); results.push(undefined); fractions.push(0); finals.push(false); weighing.push(false); previewAt.push(0);
      return jobs.length - 1;
    });
    const going = (): boolean => runIdRef.current === runId && !stopped.current;
    if (!failed && !stopped.current && runIdRef.current === runId && weighsRestarts(!startItem, splitTwos)) {
      // The other mods fracture first could lock (otherLocks.ts), beside the splits' start-overs. Fracture first's own
      // start-over waits until its lock is settled, so it is worked out once, for the lock that is kept.
      const from = jobs.length;
      const others = otherLocks;
      const added: number[] = [];
      for (const [n, l] of others.entries()) {
        const whole = going() ? await withFillers(l, going) : null;
        if (!whole) continue;
        const ks = add(buildStages('fracture', whole).map((spec, i) => ({ order: `lock:${n}` as const, i, spec })));
        for (const k of ks) setStepZero(k, whole);
        added.push(...ks);
      }
      const locksAsked = added.length > 0;
      added.push(...add(shapes.filter((o) => o !== 'fracture' || !locksAsked).flatMap(startOver)));
      if (added.length && going()) {
        roundFrom = from;
        setChecking(jobs.some((j) => j.alt));
        setCheckingLocks(locksAsked);
        for (const part of roundParts(added.filter((k) => !finals[k]), jobs)) {
          if (!going() || failed) break;
          await solveAll(part);
          if (runIdRef.current === runId && !jobs.some((j, k) => j.alt && !finals[k])) setChecking(false);
        }
        if (runIdRef.current === runId) setCheckingLocks(false);
        if (locksAsked && going() && !failed) {
          // Only a plan that can still win: its steps before the last already cost what they cost.
          await refreshBest();
          const kept = lockShown;
          const spent = jobs.reduce((a, j, k) => a + (j.order === kept && !j.alt && finals[k] && j.i < 2 ? results[k]?.markov.expectedCost ?? 0 : 0), 0);
          const last = spent < bestShown ? add(startOver('fracture')) : [];
          if (last.length) { setChecking(true); await solveAll(last); }
          // The kept lock's steps go up for other players now that its plan stands.
          if (kept !== 'fracture') jobs.forEach((j, k) => { const r = results[k]; if (j.order === kept && !j.spec.zero && r) void sendPlan(j.spec.req, r); });
        }
        if (runIdRef.current === runId) setChecking(false);
      }
    }
    if (!failed && going()) await weighStartOvers(shapes);
    // A pasted item whose plan throws bases away may cost more than a white base's plan, every base's quality counted.
    if (startItem && !failed && going()) {
      await carryLater(plansNow(), going, () => undefined);
      const shown = plansNow().map((p) => carryOver(eng, p));
      const best = cheapest(shown, besides);
      const whole = planOf('whole')?.stages[0]?.result.markov;
      const oneBase = qualityPlan(qSource, { want: endQuality, baseLimit: qualityBase, limit: qualityLimit, level: effectiveLevel, held: 0, again: 0, omen: false }, eng.prices.currency)?.cost ?? 0;
      if (best && mayBeDearer(planTotal(best).cost + besides(best), whole, asideCost + oneBase)) {
        const more = chooseOrders(planPrefixT.map((t) => t.modId), planSuffixT.map((t) => t.modId), undefined, split, mustBeFirst());
        const wanted = more.flatMap((order) => buildStages(order, undefined, true).map((spec, i) => ({ order: asideOf(order), i, spec })));
        // A saved plan opens as it was saved: with the white base's plans only where it holds them.
        if (!exact || wanted.every((j) => saved.has(stageKey(j.spec.req)))) {
          roundFrom ||= jobs.length;
          const first = add(wanted);
          asides = more;
          setChecking(true);
          await solveAll(first);
          const again = failed || !going() ? [] : add(more.flatMap((o) => startOver(asideOf(o))));
          if (again.length) await solveAll(again);
          if (runIdRef.current === runId) {
            setChecking(false);
            await weighStartOvers(more.map(asideOf));
            // One that doesn't win is let go: its answers are kept in the cache, and its plan is no choice of the player's.
            await carryLater(plansNow(), going, () => undefined);
            const all = plansNow();
            const win = cheapest(all.map((p) => carryOver(eng, p)), besides);
            asides = win?.stages[0]?.spec.aside ? asides.filter((o) => o === win.order) : [];
          }
        }
      }
    }
    release();
    if (runIdRef.current === runId) {
      setSettled(true);
      // Stopped before the search was over: the plan on screen is the best it had found, not its answer.
      if (stopped.current) setStoppedEarly(true);
    }
    // An order is shown only when every one of its steps came back.
    const finished = plansNow();
    if (runIdRef.current === runId) {
      setPlans([...finished]);
      setSource({ ...tally });
      if (finished.length > 0) visitSteps.reach(STEP.plan);
      visitSteps.searchEnded(failed || (!stopped.current && finished.length === 0) ? 'failed' : stopped.current ? 'stopped' : 'plan');
    }
    // A craft from a white base opened or worked out to the end: the library counts it (libraryData.ts), and lists it
    // once players have opened it on 2 or more days in 30. Its steps go with it, for the server to check and price.
    if (askedCode && runIdRef.current === runId && !stopped.current && startMode === 'white' && !avoid && finished.length > 0) {
      reportSeen(askedCode, finished.flatMap((p) => [...p.stages.map((st) => st.spec.req), ...(p.superseded ?? []).map((x) => x.req)]));
    }
    if (runIdRef.current === runId) {
      setRunLabel([{ k: 'run.together' }]);
      // The same walks `publish` started, if it did: a table is walked once (`inTurns`).
      await carryLater(finished, () => runIdRef.current === runId, () => setPlans([...finished]));
    }
    handle.current = null;
    setRunning(null);
    setRunLabel([]);
    setRunNow([]);
    setRunCount(null);
    if (!failed && !stopped.current) finishedRun();
    return exact;
  }

  const stop = (): void => { stopped.current = true; handle.current?.cancel(); };
  // The second round checks the craft the plan on screen was worked out for: once the player changes it, that
  // check answers nothing they see, so it stops (as Stop would) and the plan is marked out of date.
  useEffect(() => {
    if ((checking || checkingLocks) && solved && solved.key !== craftKey) stop();
  }, [checking, checkingLocks, solved, craftKey]);
  // A loaded craft's solve (`loadCraft`), on the render after its base, mods and runes are in place.
  useEffect(() => {
    if (!pendingRun) return;
    const t = setTimeout(() => { setPendingRun(false); const p = typeof pendingRun === 'object' ? pendingRun : undefined; void run(p).then((ok) => p?.atItsRates?.(ok)); }, 0);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once per load; run reads this render's state
  }, [pendingRun]);
  // The craft as a link and as what this device remembers (share.ts). The base is the one the mods belong
  // to: in "An item I already have" that's the pasted item's.
  const craftNow: SharedCraft = {
    startMode, baseId: effectiveBase, level, startText, targets: named, runes, baseDiv: basePrice.div, budgetDiv: budget.div, spare, split, fracture, whittle, ...(avoid ? { avoid } : {}), ...(quality === '' ? {} : { quality: Number(quality) }),
    ...typedParts(basePrice, budget),
    ...(pastedBase?.id === effectiveBase ? { baseName: pastedBase.name } : {}),
  };
  const craftCode = encodeCraft(craftNow);
  const firstCode = useRef(craftCode);
  useEffect(() => {
    writeStored(CRAFT_KEY, craftCode);
    craftCodeRef.current = craftCode;
    if (craftCode !== firstCode.current) forgetOpened();
  }, [craftCode]);
  const [copied, setCopied] = useState<'saving' | 'yes' | 'bought' | 'before' | 'craft' | 'unsaved' | null>(null);
  /**
   * The link to this craft. With the plan on screen worked out (and still the craft's), the plan is saved on the
   * server for good and the link names it, so it opens exactly this plan; otherwise the link carries the craft,
   * and whoever opens it works it out.
   */
  const linkNow = async (): Promise<{ link: string; id: string | null; current: boolean }> => {
    // While the second round runs, the plan on screen is a finished one: the link saves it as shown.
    // A plan the player stopped the search on is not the final one: the link carries the craft instead.
    const current = plans.length > 0 && (!running || firstRoundDone) && !stoppedEarly && solved?.key === craftKey;
    let id: string | null = current && shown ? shown.id : null;
    if (current && !id) {
      setCopied('saving');
      id = await savePlan({
        v: 1, craft: craftCode, ...(pricesAsOf ? { asOf: pricesAsOf } : {}), rates, patch: eng.data.patch,
        // With any step 2 a cheaper one replaced: a link opens the plan only where it answers every step asked.
        // Fracture first's step 0 with its pricing, so an opened link shows the way too (savedFracture.ts).
        stages: plans.flatMap((p) => [...p.stages.map((st) => ({ req: st.spec.req, result: st.result, ...(st.spec.zero ? { zero: stepZeroOnly(st.spec.zero) } : {}) })), ...(p.superseded ?? [])]),
      });
    }
    return { link: craftLink(craftNow, window.location, id ? { [PLAN_PARAM]: id } : {}), id, current };
  };
  const copyLink = async (): Promise<void> => {
    const { link, id, current } = await linkNow();
    // A plan from a bought base is not the one saved: the button said "it opens this exact plan" under a line saying it does not (2026-12-30).
    // A plan on screen the server would not keep (offline, full, refused): the link still opens the craft, and
    // the button says the plan itself did not go with it, rather than reading like any craft-only link.
    const done = (): void => { setCopied(id ? (using && using.key === solved?.key ? (using.which.kind === 'self' || solved.owned ? 'before' : 'bought') : 'yes') : current ? 'unsaved' : 'craft'); setTimeout(() => setCopied(null), id || !current ? 5000 : 10000); };
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      window.prompt(T.t('share.prompt'), link);
    }
    done();
  };
  /**
   * "Open this plan in the overlay": the plan's link, saved like a share, handed to the overlay app by its link
   * scheme (overlay-app/rules.cjs). Also copied: the overlay picks a plan link up from the clipboard, for a browser
   * that blocks the scheme.
   */
  // The "Sell it?" card's plan (PriceCheck.tsx): a craft whose typed trade price beats its cost can be shared on Discord
  // with its saved plan. Only a final plan: while the planner still looks for a cheaper one, the price is kept, no plan saved.
  const shareForProfit = running && (!firstRoundDone || !settled) ? undefined : async (): Promise<string | null> => {
    const { id } = await linkNow();
    setCopied((c) => (c === 'saving' ? null : c));
    return id;
  };
  /** The craft for "Share it in #profit-crafts": its base and mods, at the tiers it was priced at, and its plan's link. */
  const describeCraft = (id: string, tiers?: ReadonlyMap<string, number>): { what: string; link: string } => ({
    what: [
      `${baseText(effectiveBase)} (item level ${effectiveLevel})`,
      ...named.map((x) => `- ${nameOf(x.modId)}: tier ${orBetterWords(tiers?.get(x.modId) ?? x.tierDisplay)}${x.slot !== undefined ? ` (group ${x.slot}, any ${x.need ?? 1})` : ''}`),
    ].join('\n'),
    link: craftLink(craftNow, window.location, { [PLAN_PARAM]: id }),
  });
  // Inside the overlay app's window but off the overlay view: the app opens the plan in this same window.
  const inApp = OVERLAY ? null : appOpener();
  const openInOverlay = async (): Promise<void> => {
    const { link } = await linkNow();
    if (inApp) { inApp(link); return; }
    try { await navigator.clipboard.writeText(link); } catch { /* the scheme still carries it */ }
    markOverlayGot();
    window.location.assign(overlayDeepLink(link));
  };
  // The share button sits by "Find the cheapest way" and again by the answer, where a player who has scrolled
  // down to the result looks for it. While the search still runs (a big craft shows a first price, then a final
  // one), it waits, as the steps do (HeldPlan.tsx): a link saved then would hold a plan the page may not end on.
  // "Putting the steps together" only re-reads the plan, so the plan on screen can be shared meanwhile.
  const [planView, setPlanView] = usePlanView();
  // "Save to My crafts": a craft worked out here, kept in this browser beside the library's (libraryBrowse.ts `mine:`).
  const [mineNote, setMineNote] = useState<string | null>(null);
  // Read on each draw: the list is small, and My crafts can change it while this page is hidden.
  const isMine = readSaved().some((x) => x.key === mineKey(craftCode));
  const saveMine = (): void => {
    const words = [...named.filter((x, i) => !x.pseudo || named.findIndex((y) => y.slot === x.slot) === i).map((x) => (x.pseudo ? leftWords([x])[0]! : askedText(x))), ...(avoid ? [T.t('avoid.titleWords')] : [])];
    const base = startMode === 'white' ? sampleBase ?? baseText(effectiveBase) : baseText(effectiveBase);
    // Opened from a saved plan and not changed since: My crafts opens that plan. Kept as the craft alone, a library plan was
    // worked out again there, minutes of it on a big craft (2026-12-30).
    const r = toggleMine({ craft: craftCode, plan: openedPlan, title: `${base}: ${words.join(', ')}`, base, patch: eng.data.patch, today: new Date().toISOString().slice(0, 10) });
    setMineNote(r.kept ? T.t(r.saved ? 'mine.saved' : 'mine.removed') : T.t('lib.saveFailed'));
  };
  const mineButton = (
    <span className="s-mine">
      <button className="s-secondary" aria-pressed={isMine} onClick={saveMine}>{T.t(isMine ? 'mine.savedButton' : 'mine.save')}</button>
      {mineNote && <span className="s-fine" role="status">{mineNote}</span>}
    </span>
  );
  const shareButton = running && (!firstRoundDone || !settled)
    ? <button className="s-secondary" disabled aria-live="polite">{T.t('share.wait')}</button>
    : (
      <button className="s-secondary" onClick={() => void copyLink()} disabled={copied === 'saving'} aria-live="polite">
        {copied === 'saving' ? T.t('share.saving') : copied === 'yes' ? T.t('share.exact') : copied === 'bought' || copied === 'before' ? T.t(`share.${copied}`)
          : copied === 'craft' ? T.t('share.craft') : copied === 'unsaved' ? T.t('share.unsaved') : T.t('share.copy')}
      </button>
    );
  // A shared link: take it out of the address bar (the craft is remembered on this device now, so a refresh
  // keeps it, and editing it doesn't leave an old link showing), then work it out as if the player had asked.
  useEffect(() => {
    if (opened.from !== 'link') return;
    forgetOwnOptions();
    // The server names the craft and its saved cost in a link's title for chat apps' previews (server/sharePreview.mjs).
    // Once opened, the page's own title: the plan on screen is priced today and can differ from that saved cost.
    document.title = PAGE_TITLE;
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete(SHARE_PARAM);
      url.searchParams.delete(PLAN_PARAM);
      url.searchParams.delete(TODAY_PARAM);
      url.searchParams.delete(OPEN_FROM_PARAM);
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
      if (opened.read) keepOpened(opened.link);
    } catch { /* an old browser keeps the link in the bar; nothing else depends on it */ }
    if (!opened.read || (opened.read.craft.targets.length === 0 && !opened.read.craft.avoid)) return;
    const fromLibrary = opened.from === 'link' && openNote?.[0]?.k !== 'open.shared';
    let live = true;
    // The plan the link names, exactly as it was shared: no solving, at the prices it was worked out on.
    // Without one (or when it can't be fetched, or no longer fits this craft), the craft is worked out here.
    void (async () => {
      const id = opened.planId;
      const plan = id ? await loadPlan(id) : null;
      if (!live) return;
      const preset = plan && id ? { id, plan, today: opened.today } : undefined;
      // A held item in another language: its words load first, or the craft would be asked without the item.
      if (startMode === 'paste' && !readableNow(startText)) { whenReadable(startText, () => { if (live) setPendingRun(preset ?? true); }); return; }
      const exact = await run(preset);
      // From the library: the player came for the plan, so take them to it (the form above is the craft they picked).
      if (live && fromLibrary) {
        document.getElementById('plan-result')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      if (id && !exact) setOpenNote((n) => [...(n ?? []), { k: 'open.planGone' }]);
      // A plan kept from an older game patch is shown as it was (the server keeps shared links across a patch), and says so.
      const was = plan?.patch ?? PLAN_PATCH_BEFORE;
      if (exact && was !== eng.data.patch) setOpenNote((n) => [...(n ?? []), { k: 'open.oldPatch', p: { patch: was, now: eng.data.patch } }]);
    })();
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the page opens from a link
  }, []);

  /** To the search under way: where the steps will show, or until there is a first plan, the bar by the Find button. */
  const toProgress = (): void => {
    const plan = document.getElementById('plan-result');
    (plan ?? document.querySelector('.s-run-row'))?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: plan ? 'start' : 'center' });
  };

  /** The craft on screen in plain words, for a report: what the footer's Report a bug button copies. */
  const craftReport = (): string => {
    const best = cheapest(shownPlans, besides);
    const NL = '\n';
    const craft = [
      `Base: ${baseText(effectiveBase)} (item level ${effectiveLevel})`,
      `Start: ${startMode === 'paste' && startText.trim() ? NL + startText.trim() : 'a white base'}`,
      `Wanted:${named.map((t) => `${NL}- ${nameOf(t.modId)} — tier ${orBetterWords(t.tierDisplay)}${t.slot !== undefined ? ` (group ${t.slot}, any ${t.need ?? 1})` : ''}`).join('') || ' (none yet)'}`,
      ...(qSource ? [`Quality: ${endQuality}% (${qSource.name})`] : []),
      ...(runes.length ? [`Runes: ${runes.join(', ')}`] : []),
      `Order: ${split}${spare ? '' : ', no other open slots'}`,
      ...(avoid ? [`Mods not wanted: ${JSON.stringify(avoid)}`] : []),
      `Fracturing Orb and Forgemarks: ${fracture ? 'weighed' : 'left out'}; Omen of Whittling: ${whittle ? 'weighed' : 'left out'}`,
      ...(best ? [`Shown: ${ORDER_WORDS[best.order]}, ${Math.round(planTotal(best).cost)} ex${planTotal(best).floor ? ' (at least)' : ''}`] : []),
      `Page: ${location.href.split('?')[0]} · ${new Date().toISOString().slice(0, 10)}`,
      `Language: ${LANGS.find((l) => l.code === T.lang)?.name ?? T.lang} (${T.lang})`,
    ].join(NL);
    return craft;
  };

  const pseudoAddable = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q.length < 3 ? [] : pseudoChoices.filter(({ el }) => `total ${el} resistance`.toLowerCase().includes(q) || `${el} resistance pseudo`.toLowerCase().includes(q));
  }, [pseudoChoices, search]);
  const [browseMods, setBrowseMods] = useState(false);
  // Every mod the base can have, one line each (an essence mod's rolled twin is that line too): the mod browser's list.
  const allPickable = useMemo(() => { const list = [...mods.prefixes, ...mods.suffixes]; return list.filter((m) => !hiddenTwin(m, list)); }, [mods]);
  // A search in another language than the page's: its words load, then it is read again (searchLang.ts).
  const notHere = useMemo(() => {
    const q = search.trim();
    return q !== '' && searchTexts([...mods.prefixes, ...mods.suffixes].map((m) => m.text), q, (t) => currentText().mod(t)).size === 0;
  }, [mods, search]);
  const searchLangs = usePasteLanguages(notHere ? search : '');
  const addable = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = [...mods.prefixes, ...mods.suffixes];
    // One line per mod however it gets there: an essence mod with a rolled twin is that line too.
    if (!q) return [];
    // The mod's line in the page's language matches too (gameText: the game's own wording), beside the English.
    const local = currentText();
    // A player's own words count too: hp, ms, all res, a slip of the keyboard (looseMatch.ts).
    const shown = list.filter((m) => !hiddenTwin(m, list));
    const found = searchAnyLanguage(shown.map((m) => m.text), q, (t) => local.mod(t));
    const hits = shown.filter((m) => found.has(m.text));
    return (rarest ? rarestFirst(hits, (m) => chances.get(m.id)) : plainFirst(hits)).slice(0, 12);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `searchLangs`: the search reads the languages loaded so far
  }, [mods, search, rarest, chances, searchLangs]);
  // How far this visit gets, for the owner's page (visitSteps.ts): on the real site only, never in the overlay.
  const noModifier = search.trim() !== '' && addable.length === 0 && pseudoAddable.length === 0;
  const startUnread = startMode === 'paste' && startText.trim() !== '' && !startReading;
  useVisitSteps({
    on: isLiveSite(window.location.hostname) && !OVERLAY,
    landing: opened.from === 'link' ? 'link' : landedElsewhere ? 'other' : 'planner',
    craft: craftCode, modifiers: named.length, typed: search.trim() !== '' || targetText.trim() !== '',
    noModifier, unread: unread.length > 0 || startUnread, refused: (startReading?.problems.length ?? 0) > 0,
  });
  // And the words that failed, so they can be read next time (failedText.ts).
  useFailedText(eng.data, noModifier ? search.trim() : '', (startUnread ? [startText] : [...unread, ...(startReading?.unresolved ?? [])]).join('\n'));

  return (
    <div className={`s-page${OVERLAY ? ' s-overlay' : ''}`}>
      {tour && !elsewhere && <Walkthrough key={tour} name={tour} onClose={() => setTour(null)} />}
      <SiteNav page={libraryOpen ? (savedView ? 'saved' : profitView ? 'profit' : 'library') : waystonesOpen ? 'waystones' : extensionOpen ? 'tools' : tipsOpen ? 'tips' : 'planner'} onTour={() => setTour('intro')} />
      <RecipeLibrary data={eng.data} today={sheetAsOf} league={league} rates={listingRates} open={libraryOpen && !profitView} savedView={savedView} busy={!!running} onOpenCraft={openRecipe}
        onOpenShare={(url) => window.location.assign(url)} suggestUrl={SITE_DISCORD_URL} />
      {libraryOpen && profitView && <ProfitOnDiscord />}
      <AtlasView eng={eng} rates={rates} open={waystonesOpen && !libraryOpen} />
      <ToolsView open={extensionOpen && !libraryOpen && !waystonesOpen} />
      <TipsView open={tipsOpen && !libraryOpen && !waystonesOpen && !extensionOpen} />
      <div className="s-planner" hidden={libraryOpen || waystonesOpen || extensionOpen || tipsOpen}>
      <div className="s-head">
        {/* Reports go to the site's Discord: the repository is private, so a new GitHub issue there was "Page not found"
            for every player (2026-12-17). A craft suggestion is talk for #general, a wrong translation a bug report. */}
        <TranslationNotice reportUrl={BUG_REPORT_URL} />
        {creator.who && !creatorHidden && <CreatorBanner creator={creator.who} craft={creator.craft} onHide={() => setCreatorHidden(true)} />}
        {/* The home page's one main heading; h2 while another page (library, Atlas, Tools, Tips) is shown instead. */}
        {libraryOpen || waystonesOpen || extensionOpen || tipsOpen
          ? <h2 className="s-title-folded">{T.t('head.title')}</h2>
          : <h1 className="s-title-folded">{T.t('head.title')}</h1>}
        <p className="s-muted">{T.t('head.lede')}</p>
        {divine > 0 && <p className="s-fine">{pricesAsOf ? T.t('head.pricesOn', { date: pricesAsOf, rate: T.num(Math.round(divine)) }) : T.t('head.prices', { rate: T.num(Math.round(divine)) })}</p>}
        <p className="s-head-start">
          <button className="s-secondary s-try" data-tour="example" onClick={tryAny}>{T.t('head.example')}</button>
        </p>
        {shown && (
          <p className="s-open-note" role="status">
            {T.t('head.shared', { date: shown.asOf ?? T.t('head.sharedDay') })}{' '}
            <button className="s-secondary" onClick={runOrAsk} disabled={!!running || !!waits}>{T.t('head.rework')}</button>
          </p>
        )}
        {openNote && (
          <p className="s-open-note" role="status">
            {openNote.map(T.say).join(' ')}{' '}
            {/* Opened with no plan ready: the search starts far below, so the note says it runs and leads there. */}
            {running && <span aria-live="off"><b>{T.t('held.calc')}{runCount ? `: ${T.say(runCount)}` : ''}</b> <button className="s-secondary" onClick={toProgress}>{T.t('open.goTo')}</button> </span>}
            <button className="s-x" onClick={() => setOpenNote(null)}>{T.t('common.dismiss')}</button>
          </p>
        )}
      </div>
      {!OVERLAY && <DiscordBanner />}

      {!OVERLAY && <JumpStrip hasPlan={shownPlans.length > 0} shown={!libraryOpen && !waystonesOpen && !extensionOpen}
        state={{ base: startMode === 'white' ? sampleBase ?? baseText(effectiveBase) : undefined, mods: named.length, okay: targets.length > named.length, running: !!running }} />}
      <div className="s-flow" id="planner-form">
      <section className="s-card s-col" id="plan-start" data-tour="start">
        <h2>{T.t('s1.title')}</h2>
        <div className="s-tabs" role="tablist">
          <button role="tab" aria-selected={startMode === 'white'} className={startMode === 'white' ? 'on' : ''} onClick={() => setStartMode('white')}>{T.t('s1.white')}</button>
          <button role="tab" aria-selected={startMode === 'paste'} className={startMode === 'paste' ? 'on' : ''} onClick={() => setStartMode('paste')}>{T.t('s1.held')}</button>
        </div>
        {startMode === 'white' ? (
          <div className="s-row">
            <div className="s-basefield">
              <BasePicker label={T.t('s1.base')} data={eng.data} families={bases} kindOf={pickerKind} current={sampleBase ?? baseText(baseId)} currentId={baseId}
                onPick={(hit) => changeBase(hit.id, hit.name)} />
            </div>
            <label>{T.t('s1.level')}
              <input type="text" inputMode="numeric" value={levelText}
                onChange={(e) => {
                  const t = e.target.value.replace(/[^0-9]/g, '').slice(0, 3);
                  setLevelText(t);
                  const n = Number(t);
                  if (t !== '' && n >= 1 && n <= 100) setLevel(n);
                }}
                onBlur={() => { const n = Math.min(100, Math.max(1, Number(levelText) || level)); setLevel(n); setLevelText(String(n)); }} />
            </label>
          </div>
        ) : (
          <>
            <textarea rows={6} placeholder={T.t('s1.pastePlaceholder')} value={startText} onChange={(e) => changeStart(e.target.value)} />
            {startUnread && <ItemUnread text={startText} />}
            <p className="s-fine s-paste-lang">{T.t('paste.english')}</p>
            {startReading && startReading.problems.length > 0 && <p className="s-error">{startReading.problems.join(' ')}</p>}
            {startCard && <div className="s-cardwrap"><ItemCard item={startCard} caption={T.t('card.itemLevel', { level: startReading?.level ?? '?' })} first /></div>}
          </>
        )}
        {startMode === 'white' && <div className="s-cardwrap"><ItemCard item={whiteCard} caption={T.t('card.itemLevel', { level })} first /></div>}
      </section>
      <Arrow />
      <section className="s-card s-col s-col-wide" id="plan-want" data-tour="want">
        <h2>{T.t('s2.title')}</h2>
        <p className="s-muted">{T.t(avoid ? 'avoid.want' : 's2.lede')}</p>
        {jewel && <JewelNote />}
        {genesis && <GenesisNote theme={genesis} belt={genesisBelt} />}
        <textarea rows={6} placeholder={T.t('s2.pastePlaceholder')} value={targetText} onChange={(e) => setTargetText(e.target.value)} />
        <p className="s-fine s-paste-lang">{T.t('paste.english')}</p>
        {unread.length > 0 && (
          <div className="s-caveat" role="note">
            <b>{T.t('s2.unreadTitle')}</b> {unread.join(' · ')}. {T.t('s2.unreadBody')}
          </div>
        )}
        {twoWays.map((w, i) => stillOpen(w, named) && (
          <TwoWaysNote key={w.lines.join('\n')} sideOf={sideOf} open={w} nameOf={nameOf} onUse={() => {
            setTargets(withOther(named, w));
            setTwoWays(twoWays.map((x, k) => (k === i ? turned(x) : x)));
          }} />
        ))}
        <div className="s-row"><button className="s-secondary" onClick={() => whenReadable(targetText, () => readTargetNow.current(targetText))} disabled={!targetText.trim()}>{T.t('s2.read')}</button></div>
        <div className="s-search-row">
          <input className="s-search" data-jump-first type="text" placeholder={T.t('s2.searchPlaceholder')} value={search} onChange={(e) => setSearch(e.target.value)} />
          <button type="button" className="s-secondary" aria-expanded={browseMods} onClick={() => setBrowseMods(!browseMods)}>{T.t(browseMods ? 'browse.close' : 'browse.open')}</button>
        </div>
        {noModifier && <NoModFound data={eng.data} search={search.trim()} baseId={effectiveBase} canChangeBase={startMode === 'white'} />}
        {browseMods && (
          <ModBrowser data={eng.data} mods={allPickable} chances={chances} wanted={new Set(named.filter((x) => !x.pseudo).map((x) => x.modId))}
            onAdd={(m) => { if (!named.some((x) => x.modId === m.id && !x.pseudo)) setTargets([...named, { modId: m.id, tierDisplay: startTier(m.tiers.length) }]); }} />
        )}
        {(addable.length > 0 || pseudoAddable.length > 0) && (
          <ul className="s-pick">
            {addable.map((m: EngineMod) => (
              <ModPickRow key={m.id} mod={m} tag={m.bone === 'altered' ? ', Altered Collarbone' : m.blood ? `, ${m.blood}` : m.source === 'perfect' && !/^Perfect /.test(m.tiers[0]?.name ?? 'Perfect ') && / ?Essence\b/.test(m.tiers[0]!.name) ? `, ${m.tiers[0]!.name}` : SOURCE_TAG[m.source] ? `, ${T.t(SOURCE_TAG[m.source]!)}` : ''} chance={chances.get(m.id)}
                // Already wanted alone or in a group: nothing to add. Inside a pseudo resistance it is still addable alone, as
                // adding it alone first and the pseudo after always was (`isRow`).
                onAdd={() => { if (!named.some((t) => t.modId === m.id && !t.pseudo)) setTargets([...named, { modId: m.id, tierDisplay: startTier(m.tiers.length) }]); setSearch(''); }} />
            ))}
            {/* The pseudo total after the mods themselves: a player searching a resistance means the mod first. */}
            {pseudoAddable.map(({ el }) => (
              <li key={`pseudo-${el}`}>
                <button onClick={() => { addPseudo(el); setSearch(''); }}>
                  + Total {el} Resistance <span className="s-muted">{T.t('s2.pseudoFrom')}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {addable.length > 0 && (
          <div className="s-rarity-bar">
            <RarityNote level={effectiveLevel} desecrated={addable.some((m) => chances.get(m.id)?.kind === 'chance' && m.source === 'desecrated')}
              estimate={addable.some((m) => { const c = chances.get(m.id); return c?.kind === 'chance' && c.estimate; })} />
            <RarestToggle on={rarest} onToggle={setRarest} />
          </div>
        )}
        {notKept && (
          <p className="s-caveat" role="note">
            {T.t('base.left', { mods: [...leftWords(notKept.mods), ...notKept.runes.map((r) => RUNES.find((x) => x.id === r)?.name ?? r)].join(' · ') })}{' '}
            <button className="s-x" onClick={() => setNotKept(null)}>{T.t('common.dismiss')}</button>
          </p>
        )}
        {notAsked.length > 0 && (
          <div className="s-caveat" role="note" data-testid="locked-missing">
            <b>{T.t('locked.missing', { mod: notAsked.map((l) => l.line).join(' · ') })}</b> {T.t('locked.missingWhy')}
            <div className="s-row"><button type="button" className="s-secondary" onClick={() => setTargets([...notAsked.map(({ modId, tierDisplay }) => ({ modId, tierDisplay })), ...named])}>{T.t('locked.add')}</button></div>
          </div>
        )}
        {cannot && <p className="s-error s-cannot" role="alert">{T.say(cannot)}</p>}
        {targets.length > 0 && (
          <div className="s-targetgrid">
          <ItemCard item={targetCard} />
          <div className="s-targetwrap">
          {raise && (
            <label className="qs-toggle">
              <input type="checkbox" checked={countQuality} onChange={(e) => setCountQuality(e.target.checked)} />
              <span>{T.t('quality.countIn', { quality: raise.quality, type: raise.type })} <span className="s-muted">{T.t('quality.countWhy')}</span></span>
            </label>
          )}
          <table className="s-targets">
            <tbody>
              {targetRows.map((row) => row.kind === 'lone' ? (
                targetRow(row.t)
              ) : row.members[0]!.pseudo ? (
                <tr key={`g${row.slot}`} className="s-group-row">
                  <td colSpan={4}>
                    <div className="s-group">
                      <div className="s-group-head">
                        <span>{T.t('group.atLeast')}</span>
                        <PseudoMin key={row.members[0]!.pseudo.min} min={row.members[0]!.pseudo.min} onChange={(n) => setPseudoMin(row.slot, row.members[0]!.pseudo!.el, n)} />
                        <span>% {row.members[0]!.pseudo.el} Resistance</span>
                        <button className="s-x" onClick={() => setTargets(named.filter((x) => x.slot !== row.slot))}>{T.t('common.remove')}</button>
                      </div>
                      <p className="s-fine s-pseudo-from">
                        {T.t('group.pseudoFrom', { mods: row.members.map((t) => {
                          const m = modById.get(t.modId);
                          const tier = m?.tiers.find((x) => x.display === t.tierDisplay);
                          return `${modText(t.modId)}${tier ? ` (${t.tierDisplay > 1 ? T.t('group.rangeOrBetter', { range: tier.range }) : tier.range})` : ''}${m?.source === 'desecrated' ? `, ${T.t('tag.desecrated')}` : ''}`;
                        }).join(' · ') })}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                <tr key={`g${row.slot}`} className="s-group-row">
                  <td colSpan={4}>
                    <div className="s-group">
                      <div className="s-group-head">
                        <span>{T.t('group.any')}</span>
                        <select aria-label={T.t('group.needAria')} value={row.need}
                          onChange={(e) => setTargets(named.map((x) => (x.slot === row.slot ? { ...x, need: Number(e.target.value) } : x)))}>
                          {row.members.map((_, k) => <option key={k} value={k + 1}>{k + 1}</option>)}
                        </select>
                        <span>{T.t('group.ofThese', { count: row.members.length })}</span>
                        <button className="s-x" onClick={() => setTargets(named.map((x) => (x.slot === row.slot ? { modId: x.modId, tierDisplay: x.tierDisplay } : x)))}>{T.t('group.ungroup')}</button>
                      </div>
                      <table className="s-targets"><tbody>
                        {row.members.map((t) => targetRow(t))}
                      </tbody></table>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {picked.length >= 2 && (
            <div className="s-row">
              <button className="s-secondary" disabled={!groupable} onClick={groupPicked}>{T.t('group.groupTicked', { count: picked.length })}</button>
              {!groupable && <span className="s-muted">{T.t('group.sameSide')}</span>}
            </div>
          )}
          {picked.length < 2 && named.filter((t) => t.slot === undefined).length >= 2 && (
            <p className="s-fine">{T.t('group.hint')}</p>
          )}
          </div>
          </div>
        )}
        {fitRunes.length > 0 && (
          <div className="s-runes">
            <span className="s-muted">{T.t('s2.runes')}</span>
            {fitRunes.map((r) => (
              <label key={r.id} className="s-check">
                <input type="checkbox" checked={runes.includes(r.id)} onChange={(e) => setRunes(e.target.checked ? [...runes, r.id] : runes.filter((x) => x !== r.id))} />
                {r.name}
              </label>
            ))}
          </div>
        )}
        <div className="s-slots">
          <span className="s-muted" id="slots-label">{T.t('s2.slots')}</span>
          <div className="av-choice" role="radiogroup" aria-labelledby="slots-label">
            <button role="radio" aria-checked={spare && !avoid} onClick={() => { setSpare(true); setAvoidOn(null); }}>{T.t('s2.slotsAny')}</button>
            <button role="radio" aria-checked={!!avoid} onClick={() => { setSpare(true); if (!avoid) setAvoidOn({ base: effectiveBase, list: keptAvoid(effectiveBase, (id) => eng.data.mods.get(id)?.tiers.length) }); }}>{T.t('avoid.choice')}</button>
            <button role="radio" aria-checked={!spare} onClick={() => { setSpare(false); setAvoidOn(null); }}>{T.t('s2.slotsEmpty')}</button>
          </div>
        </div>
        {avoid && avoiding && <AvoidMods list={avoid} view={avoiding.view} odds={avoiding.odds} problem={avoidProblem ? T.say(avoidProblem) : undefined} onChange={setAvoid} />}
      </section>
      <Arrow />
      <section className="s-card s-col" id="plan-prices" data-tour="prices">
        <h2>{T.t('s3.title')}</h2>
        <div className="s-row">
          <PriceFieldBox label={T.t('s3.baseCost')} unitLabel={T.t('s3.baseUnit')} placeholder="0" value={basePrice} rates={listingRates} onChange={setBasePrice} />
        </div>
        {fillerOn && baseTrade && (
          <FillPrice url={baseTrade} rates={listingRates} text={basePrice.text} onFill={(p) => { const unit = bestUnit(p, unitRates); const text = boxText(p / (unitRates[unit] ?? 1)); setBasePrice(typedField({ text, unit }, unitRates)); return text; }}>
            <a href={baseTrade} target="_blank" rel="noopener noreferrer">{T.t('s3.trade')} ↗</a>
          </FillPrice>
        )}
        <p className="s-fine">
          {basePrice.unit === 'divine' && basePrice.text === BASE_PLACEHOLDER_DIV && <>{T.t('s3.placeholderNote')}<GetFiller /></>}
          {!fillerOn && baseTrade && <> <a href={baseTrade} target="_blank" rel="noopener noreferrer">{T.t('s3.trade')}</a> {T.t('s3.tradeNote', { level: effectiveLevel })}</>}
        </p>
        {qSource && (
          <QualityBox text={quality} usual={usual} source={qSource} limit={qualityLimit} plan={qualityNow} essence={essenceWay} money={(x) => moneyWords(x, rates, !!rates.divine && x >= rates.divine)} onText={setQuality} />
        )}
        <div className="s-row">
          <PriceFieldBox label={T.t('s3.budget')} unitLabel={T.t('s3.budgetUnit')} placeholder={T.t('s3.budgetPlaceholder')} value={budget} rates={listingRates} onChange={setBudget} />
        </div>
        <label className="s-order">{T.t('s3.order')}
          <select value={split} onChange={(e) => setSplit(e.target.value as 'auto' | 'prefixes' | 'suffixes')}>
            <option value="auto">{T.t('s3.orderAuto')}</option>
            <option value="prefixes">{T.t('s3.orderPrefixes')}</option>
            <option value="suffixes">{T.t('s3.orderSuffixes')}</option>
          </select>
        </label>
        <div className="s-extras">
          <h3>{T.t('s3.extras')}</h3>
          <div className="s-slots">
            <span className="s-muted" id="extra-fracture">{T.t('s3.fracture')}</span>
            <div className="s-tabs s-tabs-even" role="radiogroup" aria-labelledby="extra-fracture">
              <button role="radio" aria-checked={!fracture} className={!fracture ? 'on' : ''} onClick={() => { forgetOwnOptions(); setFracture(false); }}>{T.t('s3.leaveOut')}</button>
              <button role="radio" aria-checked={fracture} className={fracture ? 'on' : ''} onClick={() => { forgetOwnOptions(); setFracture(true); }}>{T.t('s3.weighThem')}</button>
            </div>
            <p className="s-fine">{T.t('s3.fractureNote')}</p>
          </div>
          <div className="s-slots">
            <span className="s-muted" id="extra-whittle">{T.t('s3.whittle')}</span>
            <div className="s-tabs s-tabs-even" role="radiogroup" aria-labelledby="extra-whittle">
              <button role="radio" aria-checked={!whittle} className={!whittle ? 'on' : ''} onClick={() => { forgetOwnOptions(); setWhittle(false); }}>{T.t('s3.leaveOut')}</button>
              <button role="radio" aria-checked={whittle} className={whittle ? 'on' : ''} onClick={() => { forgetOwnOptions(); setWhittle(true); }}>{T.t('s3.weighIt')}</button>
            </div>
            <p className="s-fine">{T.t('s3.whittleNote')}</p>
          </div>
          <p className="s-fine">{T.t('s3.extrasNote')}</p>
        </div>
        <div className="s-row s-run-row">
          {running
            ? <button className="s-primary" onClick={() => { visitSteps.problem('stop'); stop(); }}>{T.t('run.stop')}</button>
            : <button className="s-primary" data-tour="run" onClick={runOrAsk} disabled={!!waits || !!avoidProblem} aria-describedby={waits ? 's-need-mod' : undefined}>{T.t('run.go')}</button>}
          {!running && targets.length > 0 && shareButton}
          {!running && waits && <p className="s-fine s-need-mod" id="s-need-mod">{T.say(waits)}</p>}
          {running && (
            <div className="s-progress s-run-progress">
              <Calculating size={34} />
              <SearchBar fraction={running.p?.fraction ?? 0} words={runLabel} since={running.since} />
              {/* Said aloud when the step or count changes, never each tick of the clock. */}
              <span className="s-sr" aria-live="polite">{runLabel.map((m) => T.say(m)).join(' · ')}</span>
              {!OVERLAY && <SoundToggle />}
            </div>
          )}
        </div>
        {askBig && (
          <div className="s-ask-wrap" onClick={(e) => { if (e.target === e.currentTarget) setAskBig(false); }}>
            <div className="s-ask" role="alertdialog" aria-modal="true" aria-labelledby="s-ask-title" aria-describedby="s-ask-body">
              <h3 id="s-ask-title">{T.t(isBig ? 'run.bigTitle' : 'run.askTitle')}</h3>
              <p id="s-ask-body">{T.t(ESTIMATE[bigCraftTier1(targets)] ?? 'run.estimate', { count: bigCraftTier1(targets), time: T.t(solveTimeKey(bigCraftTier1(targets))) })}
                {(fracture || whittle) && <> {T.t('run.estimateOrbs')}</>}</p>
              {!isBig && (
                <label className="s-ask-never">
                  <input type="checkbox" checked={askNever} onChange={(e) => setAskNever(e.target.checked)} /> {T.t('run.askNever')}
                </label>
              )}
              <div className="s-ask-row">
                <button className="s-primary" autoFocus onClick={startAsked}>{T.t('run.bigStart')}</button>
                <button onClick={() => setAskBig(false)}>{T.t('run.bigCancel')}</button>
              </div>
            </div>
          </div>
        )}
        {running && (
          <div className="s-caveat s-community">
            <p><b>{T.t('run.hereTitle')}</b> {T.t('run.hereShort')}</p>
            <details><summary>{T.t('run.hereMore')}</summary><p>{T.t('run.hereBody')}</p></details>
          </div>
        )}
        {solveError && <p className="s-error">{T.say(solveError)}</p>}
        {!running && plans.length === 0 && (
          <div className="s-youget">
            <b>{T.t('get.title')}</b>
            <span>{T.t('get.cost')}</span>
            <span>{T.t('get.order')}</span>
            <span>{T.t('get.steps')}</span>
          </div>
        )}
      </section>
      </div>


      {(() => {
        const fromWhite = cheapest(shownPlans, besides);
        const bought = using && solved && using.key === solved.key ? using : null;
        const best = bought ? carryOver(eng, bought.plan) : fromWhite;
        // A pasted item set aside for a white base's own plan (newBasePlans.ts): drawn and counted as that base's.
        const aside = best?.stages[0]?.spec.aside === true;
        /** A bought base's plan, not one that fractures a white base itself (FractureChoice.tsx). */
        const boughtBase = bought?.which.kind !== 'self' ? bought : null;
        const owned = (solved?.owned ?? false) && !aside;
        // Set aside at once by its own plan too: every card begins at the new base, and the page said "Starts from your item" over them (2026-12-30).
        const tossed = owned && !!best && tossesHeld(best.stages);
        const startsAt = aside || tossed ? solved?.white.start : solved?.start;
        // The search still runs: its steps are held back until it ends (HeldPlan.tsx), here and in the overlay.
        const held = !!running && !settled;
        const pct = barPercent(running?.p?.fraction ?? 0);
        if (OVERLAY && (!best || held)) {
          return <section className="s-results"><p className="ov-strip ov-wait"><b>{running ? T.t('ov.searching', { percent: pct }) : T.t('ov.noPlan')}</b></p></section>;
        }
        if (!best || !fromWhite) return null;
        const first = bought ? bought.first : aside ? solved?.white.base : solved?.firstBase;
        // Start crafting opens the step cards, one step at a time, at the first card (the maintainer's call, 2026-12-07:
        // its own craft-along window showed the same moves a second way, so it is gone).
        const startCrafting = () => {
          flushSync(() => setPlanView('cards'));
          // An item that only needs a Flux, or only its quality raised, has no step card: its one step is that card's.
          const card = document.querySelector<HTMLElement>('.s-results .lv-one') ?? document.querySelector<HTMLElement>('.s-results [data-testid="flux-finish"]') ?? document.querySelector<HTMLElement>('.s-results .s-quality');
          if (card) jumpTo(card, 'start');
        };
        const stale = !running && solved !== null && solved.key !== craftKey;
        const asRecipe = planView === 'recipe' && !OVERLAY;
        // The base's quality before any mods, when the plan plays a catalysing Exalt; the finished item's after them.
        // A wanted resistance a Flux finishes where it lands as a sibling (flux.ts): named by its modifier's words.
        const fluxOf = best.stages.map((st) => st.result.markov.flux).find((f) => f !== undefined);
        // A pasted item that holds everything but the resistance's kind: the plan starts finished, and the Flux is the craft.
        const fluxHeld = owned && fluxOf && best.stages.length === 1 && best.stages[0]!.result.markov.nodes.find((n) => n.isStart)?.isGoal
          ? fluxOf.members.find((id) => heldIds.some((h) => eng.data.mods.get(h)?.text === eng.data.mods.get(id)?.text)) : undefined;
        const only = best.stages.length === 1 ? best.stages[0]!.result.markov : undefined;
        const resName = (id: string): string => modWords(eng.data.mods.get(id)?.text ?? id).replace(/^\+?X% to /, '');
        const sStart = skillStart(effectiveBase, eng.prices.currency);
        // The base's quality, before its mods and on every new white base (qualityPlan.ts); what is left of it after them.
        const qPlan = qualityOf(best);
        // The quality an omen's plan raises every base to: the one counted, or where the plan was not played out the one it plays.
        const omenFill = qPlan?.omen;
        const qStart = omenFill ? { catalyst: omenFill.catalyst, quality: omenFill.quality } : best.stages.map((st) => qualityStart(st.result.markov)).find((q) => q !== undefined);
        // What every step together buys: how many white bases, and with them runes, the craft uses (wholeBuys.ts).
        const buys = wholeBuys(best.stages.map((st) => ({ markov: st.result.markov, zero: st.spec.zero })));
        // Fracture first's bases are raised once the mod is locked in: the ones step 0 throws away never are.
        const lockedIn = best.stages[0]?.spec.zero?.text;
        const lockId = lockedIn === undefined ? undefined : best.stages[0]?.spec.req.targets[0]?.modId;
        const lockT = lockId && planT.find((t) => t.modId === lockId && t.slot === undefined);
        /** The item that step is played on: the Rare part 0 made, never a white base (2026-12-30). */
        const lockedItem = lockT ? boughtCard(lockT, 'fractured') : undefined;
        // The runes the first item needs (since 2026-12-07: Kolr's Hunt for the +Projectile gloves cost nothing before);
        // every other base's are in the steps' start overs (newBase.ts, 2026-12-30). On a held item, only the ones it doesn't have (`heldNeeds`); unpriced adds nothing, as the finish does.
        const runeBuy = startItem && !aside ? heldNeeds : runeCosts;
        const runeCost = runeBuy.reduce((a, r) => a + r.cost, 0);
        const runeNames = runeBuy.map((r) => RUNES.find((x) => x.id === r.id)?.name ?? r.id).join(', ');
        /** Paid whatever the plan: a Perfect Flux after the mods, and the runes. The quality is each plan's own. */
        const once = (sStart?.flux.price ?? 0) + runeCost;
        const finish = once + qualityCost(best);
        const qInSteps = inStepsOf(best);
        // What of it an item bought partway changes (buyInstead.ts): each base's quality, and the rune one was made with.
        const slotRune = runeBuy.find((r) => r.id === suffixRuneOf(runes));
        const also: AlsoPaid = { quality: qPlan ? qPlan.fresh * (qPlan.each ?? 0) + (omenFill ? omenFill.perBase * (omenFill.each ?? 0) : 0) - qInSteps : -qInSteps, ...(slotRune ? { rune: { cost: slotRune.cost,
          suffixes: best.stages.map((st) => suffixesWithout(eng.data, st.spec.req, slotRune.id)), in: best.stages.map((st) => !!st.spec.req.runes?.includes(slotRune.id)) } } : {}),
          runes: runeCost - (slotRune?.cost ?? 0) + qInSteps };
        // Each new white base needs its own (newBase.ts): how many the craft uses. A start over's are in the steps' costs.
        const rolls0 = best.stages[0]!;
        const whites = rolls0.spec.zero ? buys?.list.find((x) => x.name === 'New white base')?.count : undefined;
        const runeBuys = runeCosts.map((r) => ({ name: RUNES.find((x) => x.id === r.id)?.name ?? r.id, cost: r.cost,
          count: runesUsed(r.id, best.stages.map((st) => ({ runes: st.spec.req.runes, markov: st.result.markov })), owned && !aside && !heldNeeds.some((x) => x.id === r.id), whites === undefined ? undefined : 1 + whites) }))
          .filter((r) => r.count >= 0.05);
        const runeSpend = runeBuys.reduce((a, r) => a + r.count * r.cost, 0);
        // Step 0's item, rolled or bought (StepZeroWays.tsx): offered on the plan as solved, and while a way chosen there is in it.
        /** Put a compared way on the page, or the plan as solved back. */
        const useStart = (x: BaseResult<PlanResult> | null): void => {
          const target = x && planT.find((t) => t.modId === x.base.modId && t.slot === undefined);
          setUsing(solved && x?.plan && target ? { key: solved.key, which: { modId: x.base.modId, kind: x.base.kind, shape: x.shape }, plan: x.plan, first: x.first,
            start: x.base.kind === 'self' ? solved.white.start : boughtCard(target, x.base.kind) } : null);
        };
        const canCompare = !OVERLAY && !stale && !running && !shown && solved !== null && boughtRows.length > 0 && positionsOf(planT) > 1;
        // By the mods the player doesn't want too: hidden there until 2027-01-01, so no bought Magic item could be fractured first.
        const canCompareBases = canCompare && !solved.owned && boughtRows.some((x) => x.kinds.includes('plain'));
        // "Which mod should be fractured?" (FractureChoice.tsx): every solved plan but one shown at another day's prices: a pasted item's too,
        // and a craft by the mods the player doesn't want (its section was missing until 2027-01-01).
        const fractureChoice = canCompare && (() => {
          const apart = fromWhite.stages[0]?.spec.aside === true;
          const kept = startItem && !apart && !tossesHeld(fromWhite.stages);
          const onceNow = (sStart?.flux.price ?? 0) + (startItem && !apart ? heldNeeds : runeCosts).reduce((a, x) => a + x.cost, 0);
          const total = craftTotal(fromWhite.stages, apart ? solved.white.base : solved.firstBase, onceNow + qualityCost(fromWhite));
          if (!total) return undefined;
          const lockMod = fromWhite.stages[0]?.spec.zero ? fromWhite.stages[0].spec.req.targets[0]?.modId : undefined;
          const forged = wantsForged(planT, sourceOfMod);
          const canLock = !forged && stepZeroPrices(eng.prices.currency) !== null;
          const rows = boughtRows.filter((x) => x.kinds.includes('fractured')).map((x): FractureRow => {
            const has = kept && [...startItem.prefixes, ...startItem.suffixes].some((m) => m.fractured && m.modId === x.modId) ? 'item' as const : x.modId === lockMod ? 'plan' as const : undefined;
            return { ...x, self: canLock, ...(has ? { has } : {}) };
          });
          if (rows.length === 0) return undefined;
          const held = rows.find((x) => x.has === 'item')?.modId;
          const now: PlanNow = { cost: total.cost, bound: total.bound, from: lockMod ? 'lock' : kept ? 'item' : 'white', ...(lockMod ?? held ? { modId: lockMod ?? held! } : {}) };
          const each = (sStart?.flux.price ?? 0) + runeCosts.reduce((a, x) => a + x.cost, 0);
          return (
            <FractureChoice<PlanResult> key={`fracture|${solved.key}`} rows={rows} data={eng.data} baseId={effectiveBase} level={effectiveLevel} shown={sampleBase} league={league}
              look={itemLook} caps={limits} rates={listingRates} money={(x) => money(x, rates)} now={now} basePrice={baseEx ?? 0} compare={compareBought((p) => each + qualityCost(p), total.cost, true)}
              using={bought && !bought.zero ? bought.which : null} onUse={useStart} />
          );
        })();
        const zeroLocked = bought?.zero?.way === 'locked';
        const zeroWays = (() => {
          const asSolved = plans[shownPlans.indexOf(fromWhite)];
          const zero = fromWhite.stages[0]?.spec.zero;
          const lock = fromWhite.stages[0]?.spec.req.targets[0];
          const target = lock && planT.find((t) => t.modId === lock.modId && t.slot === undefined);
          const orbs = stepZeroPrices(eng.prices.currency);
          const bare = eng.data.bases.get(effectiveBase);
          if (OVERLAY || stale || held || !solved || solved.owned || (bought && !bought.zero) || !asSolved || !zero || !target || !orbs || !bare) return null;
          const white = craftTotal(fromWhite.stages, solved.firstBase, once + qualityCost(fromWhite));
          if (!white || white.bound === 'lower') return null;
          const key = `${solved.key}|${target.modId}`;
          const view = (
            <StepZeroWays want={target} text={zero.text} rolled={zero.cost} success={zero.success} orbs={orbs} runes={{ names: runeNames, cost: runeCost }} data={eng.data} baseId={effectiveBase} level={effectiveLevel} shown={sampleBase} league={league}
              limits={limitsOf(bare)} rates={listingRates} money={(x) => money(x, rates)} white={white.cost} using={bought?.zero ?? null}
              prices={zeroTyped.key === key ? zeroTyped.prices : {}} setPrices={(prices) => setZeroTyped({ key, prices })}
              onUse={(way, price) => {
                const plan = boughtWayPlan(asSolved.stages, way, price, orbs, limitsOf(bare), runeCost);
                if (!plan) return;
                const kind = way === 'buy' ? 'plain' : 'fractured';
                setUsing({ key: solved.key, which: { modId: target.modId, kind, shape: way === 'buy' ? 'first' : 'already' }, plan: { order: fromWhite.order, stages: plan.stages }, first: plan.first,
                  start: boughtCard(target, way === 'buy' ? 'rare' : 'fractured'), zero: { way, price } });
              }}
              onBack={() => setUsing(null)}
              onOther={canCompareBases ? () => {
                flushSync(() => setOtherBases(solved.key));
                const el = document.getElementById('fb-h');
                if (el) jumpTo(el, 'start');
              } : undefined} />
          );
          return { rolled: zero.cost, text: zero.text, view };
        })();
        // The finished item with the quality wanted now: a new quality re-counts the plan on screen, it doesn't age it.
        const endCard = stale ? solved?.end ?? targetCard : targetCard;
        // An omen's plan raises the base to the quality the omen needs: its catalysts are in the moves' cost, and in the quality's for the bases it throws away first.
        // An item set aside at once is never raised: the first base is a new white one, with none of its quality.
        const omenHeld = qStart && !tossesHeld(best.stages) ? heldQuality(qStart.catalyst.id) ?? 0 : 0;
        const omenEach = qStart ? eng.prices.currency[catalystPriceKey(qStart.catalyst.id)] : undefined;
        const omenPlan: QualityPlan | undefined = qStart && omenHeld < qStart.quality ? {
          source: { name: qStart.catalyst.name, priceKey: catalystPriceKey(qStart.catalyst.id), catalyst: qStart.catalyst, infuser: { name: '', key: '' } },
          want: qStart.quality, fresh: 0, again: 0, uses: 0, cost: 0, toAdd: 0, ...(omenEach !== undefined ? { each: omenEach } : {}),
          first: { from: omenHeld, to: qStart.quality, uses: catalystsToReach(effectiveLevel, omenHeld, qStart.quality) },
        } : undefined;
        const firstPlan = omenPlan ?? (qPlan?.first ? qPlan : undefined);
        // A base bought already fractured: its other mods come off before anything else (ClearBought.tsx).
        const clearMod = bought?.which.kind === 'fractured' ? planT.find((t) => t.modId === bought.which.modId && t.slot === undefined) : undefined;
        const clearEach = stepZeroPrices(eng.prices.currency)?.annul;
        const clearing = clearMod && clearEach !== undefined && {
          mod: { t: askedText(clearMod), k: 'want' as const, side: sideOf(clearMod.modId) ?? 'prefix' as const, tier: gameTier(eng.data, clearMod.modId, clearMod.tierDisplay) },
          cost: OTHERS_ON_FRACTURED * clearEach,
        };
        const qualityStep = (own?: CardItem) => firstPlan && (
            <QualityStepCard then={!!clearing || !!lockedItem} plan={own ? { ...firstPlan, again: 0 } : firstPlan} base={sampleBase ?? baseText(effectiveBase)} art={artOf(sampleBase)} level={effectiveLevel}
              omen={omenPlan && { times: omenMultiplier(omenPlan.want), fill: own ? undefined : omenFill }} stats={(q) => (firstPlan.source.catalyst ? undefined : cardStats(sampleBase, [], false, q))} price={first} held={own ?? lockedItem ?? boughtBase?.start ?? (owned && !tossesHeld(best.stages) ? startCard ?? undefined : undefined)}
              locked={lockedIn} money={(x) => money(x, rates)} />
        );
        // A pasted item at that quality already has no such step, but the new white bases its plan starts over on do: until
        // 2026-12-30 they were in the cost and nothing on the page said to raise them.
        const newQuality = firstPlan || !startItem || bought ? undefined
          : omenFill ? { source: { name: omenFill.catalyst.name, priceKey: '', infuser: { name: '', key: '' } }, quality: omenFill.quality, uses: omenFill.fresh, each: omenFill.each, again: omenFill.again }
          : qPlan && qPlan.fresh > 0 ? { source: qPlan.source, quality: Math.min(qPlan.want, qualityBase), uses: qPlan.fresh, each: qPlan.each, again: qPlan.again, cost: qPlan.each && qPlan.again * qPlan.fresh * qPlan.each } : undefined;
        const qualityCard = newQuality && newQuality.again >= 0.05 ? (
          <><Arrow /><NewBaseQuality {...newQuality} money={(x) => money(x, rates)} /></>
        ) : firstPlan && (
          <>
            <Arrow />
            <BoughtOr then={qualityStep}>{qualityStep()}</BoughtOr>
          </>
        );
        // One unit for the whole result, from the number the headline shows (the first base and the finish included):
        // from the craft alone, a craft under one divine read in exalts beside a headline over one (2026-12-05 review).
        setResultUnit(planTotal(best).cost + (first ?? 0) + finish, rates);
        return (
          // The items worth buying instead of crafting the start (BuyInstead.tsx): in the cost card and on their step cards.
          <BuyProvider key={`${solved?.key ?? ''}|${fromWhite.order}`} stages={best.stages} first={first ?? 0} finish={finish} also={also} runeName={RUNES.find((r) => r.id === slotRune?.id)?.name} owned={owned || stale || held} away={bought !== null}
            data={eng.data} baseId={effectiveBase} targets={targets} caps={stageCaps(eng.data, best.stages[0]!.spec.req)} level={effectiveLevel} shown={sampleBase}
            league={league} look={itemLook} money={(x) => money(x, rates)} divine={listingRates.orbs?.divine ?? rates.divine} rates={listingRates} unit={inDivine ? 'divine' : 'exalt'}
            onGo={(o) => { flushSync(() => setPlanView('cards')); setTimeout(() => gotoCard({ stage: o.stage, plan: 0, key: o.key, goal: false }), 0); }}>
          <UnwantedWords.Provider value={asked.crossed}>
          <StartWhite.Provider value={startMode === 'paste' && !aside ? startWhite : undefined}>
          <ClearFirst.Provider value={clearing ? OTHERS_ON_FRACTURED : 0}>
          <BaseQuality.Provider value={qSource?.name}>
          <section ref={resultsRef} id="plan-result" className={`s-results${stale ? ' s-stale' : ''}`} aria-label={T.t('res.region')}>
            {OVERLAY && <OldOverlayNote />}
            {OVERLAY && (
              <OverlayBridge data={eng.data} base={lookFor(best.stages[0]!).base}
                stages={best.stages.map((st) => ({ req: st.spec.req, fromEnding: st.carry?.fromEnding ?? st.fromEnding, ...(st.spec.zero ? { lockIn: true } : {}), ...(st.carry?.cases ? { plans: st.carry.cases.map((c) => c.markov), cased: true } : { plans: [st.result.markov] }) }))} />
            )}
            {stale && (
              <div className="s-stale-note" role="status">
                <span>{T.t('res.stale')}{waits && <> {T.say(waits)}</>}</span>
                <button className="s-primary" onClick={runOrAsk} disabled={!!waits}>{T.t('run.again')}</button>
              </div>
            )}
            <div className="s-summary">
              {jewel && <JewelNote />}
              {genesis && <GenesisNote theme={genesis} belt={genesisBelt} />}
              <Total stages={best.stages} rates={rates} basePrice={first} finish={finish} quality={qPlan?.cost ?? 0} qualityMade={qPlan} flux={sStart?.flux.price ?? 0}
                qualityHigh={!owned && !bought && !first && !!qPlan && qPlan.again * qPlan.fresh * (qPlan.each ?? 0) + (omenFill ? omenFill.extra * (omenFill.each ?? 0) : 0) > (planTotal(best).cost + finish) / 2} runes={runeSpend > 0 ? { names: runeBuys.map((r) => r.name).join(', '), once: runeCost, cost: runeSpend, many: runeBuys.some((r) => r.count >= 1.05) } : undefined} owned={owned} noPrice={!!qPlan && qPlan.uses > 0 && qPlan.each === undefined}
                bought={bought ? { clears: !!clearing, base: boughtBase !== null, white: boughtBase !== null && !solved?.owned, onBack: bought.zero ? undefined : () => setUsing(null) } : undefined} compare={fractureChoice ? () => { const el = document.getElementById('fm-h'); if (el) jumpTo(el, 'start'); } : undefined} hint={zeroWays && !bought && !held ? <StepZeroHint cost={money(zeroWays.rolled, rates)} onSee={() => { const el = document.getElementById('zw-h'); if (el) jumpTo(el, 'start'); }} /> : undefined}
                budget={budgetEx} onStart={stale || (only && !qPlan && heldDone(only, (id) => eng.data.mods.get(id)?.text)) ? undefined : startCrafting} share={stale ? undefined : <>{shareButton}{mineButton}</>}
                held={held && running ? { bar: <SearchBar fraction={running.p?.fraction ?? 0} words={runLabel} since={running.since} />, onStop: stop } : undefined}
                stoppedEarly={!running && stoppedEarly && !stale} />
              {fractureChoice}
              {canCompareBases && (!zeroWays || otherBases === solved.key) && (() => {
                const white = craftTotal(fromWhite.stages, solved.firstBase, once + qualityCost(fromWhite));
                return white && white.bound !== 'lower' && (
                  <FindBases<PlanResult> key={`bases|${solved.key}`} startOpen={otherBases === solved.key} rows={boughtRows} data={eng.data} baseId={effectiveBase} level={effectiveLevel} shown={sampleBase} league={league}
                    look={itemLook} caps={limits} rates={listingRates} money={(x) => money(x, rates)} white={white.cost} roll={rollCost} compare={compareBought((p) => once + qualityCost(p), white.cost)}
                    using={bought && !bought.zero ? bought.which : null}
                    onUse={useStart} />
                );
              })()}
              {!stale && (() => {
                const whole = craftTotal(best.stages, first, finish);
                return whole && (
                  <ResultWorth key={`${effectiveBase}|${JSON.stringify(targets)}`} ready={!held} level={effectiveLevel} mods={modById} asked={endCard} quality={raise && qSource && { raise, line: qualityLine(qSource, endQuality) }}
                    // Step 0 bought: the steps after it are the plan's own, so it lands what the plan as solved lands.
                    steps={(bought?.zero ? fromWhite : best).stages.map((st) => ({ req: st.spec.req, markov: st.solved ?? st.result.markov }))}
                    sell={{ data: eng.data, baseId: effectiveBase, baseName: exactBase, targets, quality: qSource?.catalyst && endQuality, league, rates: listingRates, money: (ex) => money(ex, rates),
                      cost: whole.cost, bound: whole.bound, costs: whole.costs, owned, onShare: bought ? undefined : shareForProfit, describe: describeCraft }} noSale={!!avoid} />
                );
              })()}
              {compared.length > 1 && !bought && <BoughtOr then={() => null}><Compare plans={compared} rates={rates} basePrice={startItem ? once - runeCost : (first ?? 0) + once} extra={besides} held={held} /></BoughtOr>}
              {running && ordersToTry().length > shownPlans.length && <p className="s-fine s-also">{T.t('res.otherWay')}</p>}
              {checking && <p className="s-fine s-also">{T.t('res.checkRestart')}</p>}
              {checkingLocks && <p className="s-fine s-also">{T.t('res.checkLocks')}</p>}
              {running && best.stages.filter((st) => st.result.preview).slice(0, 1).map((st) => <p key="preview" className="s-fine s-also">{T.t(weighingKey('res.preview', optionsOf(st.spec.req)))}</p>)}
              {best.stages.some((st) => st.result.markov.offTierUntracked) && <p className="s-fine s-also">{T.t('res.offTier')}</p>}
              {best.stages.some((st) => st.result.markov.junkLockRestarts && playsFracturingOrb(st.result.markov)) && <p className="s-fine s-also">{T.t('res.junkLock')}</p>}
              {best.stages.some((st) => st.spec.aside || st.result.markov.freshFallback) && <p className="s-fine s-also">{T.t(freshFallbackNote(best.stages))}</p>}
              {best.stages.some((st) => st.result.markov.whittledAfterFracture) && <p className="s-fine s-also">{T.t('res.whittledAfter')}</p>}
              {best.stages.filter((st) => st.result.markov.gatedTooBig).slice(0, 1).map((st) => <p key="gated" className="s-fine s-also">{T.t(gatedKey(st.result.markov.gatedSearch === true, optionsOf(st.spec.req)))}</p>)}
              {!running && source && !shown && <SourceNote source={source} />}
            </div>
            {held && running ? <HeldSteps fraction={running.p?.fraction ?? 0} count={runCount} now={runNow} since={running.since} usual={running.usual} onStop={stop} sound={!OVERLAY} /> : (
            <RecipeLayout on={asRecipe} plan={fingerprint(`${best.order}|${solved?.key ?? ''}${bought ? `|${JSON.stringify(bought.which)}` : ''}`)} parts={best.stages.map((st) => T.say(st.spec.title))}
              base={lookFor(best.stages[0]!).base} art={lookFor(best.stages[0]!).art}
              head={OVERLAY ? undefined : (() => {
                const head = (from: string) => <RecipeHead view={planView} setView={setPlanView} base={lookFor(best.stages[0]!).base} facts={[
                  T.t('card.itemLevel', { level: effectiveLevel }),
                  // Mods the finished item holds: a group counts as many as it needs, not every member (positions.ts).
                  // Beside okay mods, only the ones the player named, as the strip at the top says it (JumpStrip.tsx).
                  targets.length > named.length ? T.t(named.length > 0 ? 'jump.modsPlus' : 'jump.modsOkay', { count: named.length }) : T.tp('recipe.wanted', positionsOf(targets)),
                  T.t(from),
                  T.tp('recipe.parts', best.stages.length),
                ]} />;
                return <BoughtOr then={() => head('recipe.fromItem')}>{head(boughtBase ? 'recipe.fromBought' : owned && !tossed ? 'recipe.fromHeld' : 'recipe.fromWhite')}</BoughtOr>;
              })()}>
            <div className="s-journey">
              {asRecipe ? (
                <div className="rc-pair">
                  <div className="s-stop">
                    <div className="s-stop-label">{T.t('res.start')}</div>
                    <StartCard item={bought?.start ?? startsAt ?? startCard ?? whiteCard} />
                    {!owned && !boughtBase && (() => {
                      // The white bases the craft uses: the first one, plus one per start over of any step (played out many times).
                      const rp0 = best.stages[0]?.result.markov.replay;
                      const again = rp0 ? (buys?.list ?? shoppingList(rp0.spendByMove)).find((x) => x.name === 'New white base')?.count ?? 0 : undefined;
                      return (
                        <BoughtOr then={() => null}><div className="rc-buy">
                          {baseTrade && <a className="s-secondary rc-buy-link" href={baseTrade} target="_blank" rel="noopener noreferrer">{T.t('recipe.buyBase')} ↗</a>}
                          {again !== undefined && <p className="s-fine">{T.t(best.stages.length > 1 && !buys ? 'recipe.basesFirst' : 'recipe.bases', { n: (1 + again).toFixed(1) })}</p>}
                        </div></BoughtOr>
                      );
                    })()}
                  </div>
                  <Arrow />
                  <div className="s-stop">
                    <div className="s-stop-label">{T.t('res.end')}</div>
                    <ItemCard item={endCard} />
                  </div>
                </div>
              ) : (
              <div className="s-stop">
                <div className="s-stop-label">{T.t('res.start')}</div>
                <StartCard item={bought?.start ?? startsAt ?? startCard ?? whiteCard} />
              </div>
              )}
              {sStart && (
                <>
                  <Arrow />
                  {(() => {
                    const step = (own?: CardItem) => <BaseStepCard base={sampleBase ?? baseText(effectiveBase)} art={artOf(sampleBase)} level={effectiveLevel}
                      price={first} owned={own !== undefined || (owned && !tossesHeld(best.stages)) || boughtBase !== null} held={own}
                      skill={sStart} money={(x) => money(x, rates)} />;
                    return <BoughtOr then={step}>{step()}</BoughtOr>;
                  })()}
                </>
              )}
              {zeroLocked && zeroWays && (
                <>
                  <Arrow />
                  <section className="s-card s-result"><h2>{T.t('stage.step0', { mod: zeroWays.text })}</h2><p className="s-muted">{T.t('stage.step0Note')}</p>{zeroWays.view}</section>
                </>
              )}
              {clearing && (
                <>
                  <Arrow />
                  <ClearBought mod={clearing.mod} n={OTHERS_ON_FRACTURED} cost={money(clearing.cost, rates)} look={lookFor(best.stages[0]!, best.stages)} caps={stageCaps(eng.data, best.stages[0]!.spec.req)} icons={(label) => <Icons names={itemsOf(label)} size={22} />} />
                </>
              )}
              {!lockedIn && qualityCard}
              {best.stages.map((st, i) => (
                <Fragment key={`${bought ? 'bought-' : aside ? 'new-' : ''}${best.order}-${i}`}>
                  <Arrow />
                  <PartFold stage={i} last={best.stages.length - 1} title={T.say(st.spec.title)}>
                  <StageView eng={eng} stage={st} index={i} ways={i === 0 && !zeroLocked ? zeroWays?.view : undefined} prompt={i === 0 && !OVERLAY && !stale && !bought ? <OverlayPrompt onOpen={openInOverlay} inApp={!!inApp} /> : undefined} rates={rates} describe={(n) => describeItem(n, 'A plain white base').replace(/#/g, 'X')} look={lookFor(st, best.stages)} before={socketFirstOf(st, best.stages)} more={i < best.stages.length - 1} tip={i === 0} fracture={fractureCtx} limits={stageCaps(eng.data, st.spec.req)} />
                  </PartFold>
                  {lockedIn && i === 0 && qualityCard}
                </Fragment>
              ))}
              {fluxOf && (
                <>
                  <Arrow />
                  <FluxCard flux={fluxOf} wanted={resName(fluxOf.wanted)} members={fluxOf.members.map(resName)} now={fluxHeld && resName(fluxHeld)} alone={!qualityCard && !sStart && !qPlan?.rest && !qPlan?.infuser} money={(x) => money(x, rates)} />
                </>
              )}
              {(sStart || qPlan?.rest || qPlan?.infuser) && (
                <>
                  <Arrow />
                  <FinishCard skill={sStart} quality={qPlan} money={(x) => money(x, rates)} />
                </>
              )}
              {!asRecipe && <>
              <Arrow />
              <div className="s-stop">
                <div className="s-stop-label">{T.t('res.end')}</div>
                <ItemCard item={endCard} />
              </div>
              </>}
            </div>
            </RecipeLayout>
            )}
            {avoiding && !stale && !(held && running) && !OVERLAY && <OkayCheck view={avoiding.view} open={avoiding.slots}
              must={named.flatMap((x) => { const mod = modById.get(x.modId), side = sideOf(x.modId); return mod && side ? [{ mod, side, tier: x.tierDisplay }] : []; })} />}
          </section>
          </BaseQuality.Provider>
          </ClearFirst.Provider>
          </StartWhite.Provider>
          </UnwantedWords.Provider>
          </BuyProvider>
        );
      })()}

      </div>
      <nav className="s-footnav" aria-label={T.t('foot.aria')}>
        <a href="/guide/">{T.t('foot.guide')}</a>
        <a href="/guides/">{T.t('foot.guides')}</a>
        <a href="/simulator/">{T.t('foot.simulator')}</a>
        <a href="/mods/">{T.t('nav.weights')}</a>
        <a href={PROFIT_CRAFTS_URL} target="_blank" rel="noopener noreferrer">{T.t('nav.profit')} (Discord) ↗</a>
        <a href={`#${TIPS_HASH}`} onClick={(e) => { e.preventDefault(); openTips(); }}>{T.t('head.tips')}</a>
        <a href="/glossary/">{T.t('foot.glossary')}</a>
        <a href="/crafting-changes/">{T.t('foot.changes')}</a>
        <a href="/privacy/">{T.t('foot.privacy')}</a>
        <CalmSwitch />
      </nav>
      <footer className="s-fine">
        {/* On Discord the report carries the craft's link too: one click opens it as the player had it. */}
        <ReportBug craft={() => `${craftReport()}\nCraft link: ${craftLink(craftNow, window.location)}`} />
        <SourceCredit built={T.t('footer.built')} source={T.t('footer.source')} />
        {T.t('footer.affiliation')} {T.t('footer.rest')}
      </footer>
    </div>
  );
}

// ── Results ─────────────────────────────────────────────────────────────────

type OwnNote = 'carry.yours' | 'carry.yoursNone' | 'carry.yoursOver';
/** What a step inherits from the one before (`before`, its number), in words: a spent Desecration, junk, and which item the plan starts from. */
/**
 * `own`: the player finished step 1, and what to say of the cards below: drawn from the item it finished as, or the usual
 * ones, where step 2 has no route from that item or starts over with it; undefined before that.
 */
function CarryNote({ carry, rates, average, own, before, keep }: { keep?: string | undefined; carry: Carry; before: number; rates: Rates; average: number; own?: OwnNote | undefined }) {
  const { t } = useI18n();
  const n = { n: before };
  const pct = (p: number) => `${Math.round(p * 100)}%`;
  const spent = carry.spent >= 0.005;
  const junk = carry.junk >= 0.005;
  const yours = own === undefined ? null : <p className="s-carry-own" role="status">{t(own, n)}</p>;
  const more = keep ? <p>{keep}</p> : null;
  if (!spent && !junk) return yours || more ? <div className="s-muted"><p>{t('carry.clean', n)}</p>{more}{yours}</div> : <p className="s-muted">{t('carry.clean', n)}</p>;
  return (
    <div className="s-muted">
      {spent && (
        <p>
          {carry.spent >= 0.995 ? t(carry.ownMark ? 'carry.markAlways' : 'carry.always', n) : t(carry.ownMark ? 'carry.markSometimes' : 'carry.sometimes', { pct: pct(carry.spent), ...n })}{' '}
          {carry.cases
            ? t('carry.cases', { cost: money(average, rates) })
            : carry.costSpent !== undefined && carry.costFresh !== undefined
              ? t(carry.ownMark ? 'carry.markCosts' : 'carry.costs', { spent: money(carry.costSpent, rates), fresh: money(carry.costFresh, rates) })
              : t('carry.onlyOne')}
        </p>
      )}
      {junk && <p>{t(carry.junkPrefix ? 'carry.junkPrefix' : 'carry.junk', { pct: pct(carry.junk), ...n })}</p>}
      {more}
      {own === undefined && carry.likelyDiffers && !carry.cases && (
        <p>{t(!carry.likelySpent ? 'carry.likely' : carry.ownMark ? 'carry.markLikely' : 'carry.likelySpent', n)}</p>
      )}
      {own !== 'carry.yours' && carry.drawnClean && !carry.cases && (
        <p>{[t('carry.drawnClean', n), ...(junk && !carry.junkPrefix ? [t('carry.drawnJunk', n)] : []), ...(carry.likelySpent ? [t('carry.drawnSpent')] : [])].join(' ')}</p>
      )}
      {yours}
    </div>
  );
}

/** The mods nobody asked for on the item a plan starts from, by side. */
function startJunk(m: EngineMarkovResult): Junk {
  const n = m.nodes.find((x) => x.isStart);
  const low = (side: 'prefix' | 'suffix'): number => [...(n?.blocked ?? []), ...(n?.obstacles ?? [])].filter((x) => x.type === side).length;
  return { jp: (n?.junkPrefixes ?? 0) + low('prefix'), js: (n?.junkSuffixes ?? 0) + low('suffix') };
}

/** Whether a held item's plan sets it aside before anything else, for a new white base (solve.ts `orFresh`). */
const setAsideFirst = (m: EngineMarkovResult): boolean => m.freshFallback === true && m.nodes.find((n) => n.isStart)?.action === START_OVER;
/** Whether a step works on a pasted item that holds a desecrated mod: one it ends with may be that one, no Desecration used. */
const heldMarked = ({ spec, result }: StageResult): boolean => spec.req.kind === 'lab' && 'item' in spec.req.from && !setAsideFirst(result.markov)
  && [...spec.req.from.item.prefixes, ...spec.req.from.item.suffixes].some((m) => m.desecrated === true);
const tossesHeld = (stages: readonly StageResult[]): boolean => stages[0] !== undefined && (stages[0].spec.aside === true || setAsideFirst(stages[0].result.markov));

/** The held item's plan uses a new white base where that is cheaper (solve.ts `orFresh`): which words say so (a key). */
function freshFallbackNote(stages: readonly StageResult[]): string {
  return stages.some((st) => st.spec.aside || setAsideFirst(st.result.markov)) ? 'res.freshStart' : 'res.freshWrong';
}

/**
 * What the step cards draw of a plan that sets the held item aside at once: the new base's plan. Drawn from the held item
 * it was one move, so the page showed a cost and no step at all until 2026-12-29.
 */
function drawnFrom(eng: Engine, m: EngineMarkovResult): EngineMarkovResult {
  const base = setAsideFirst(m) ? m.nodes.find((n) => n.isRestart) : undefined;
  const route = base ? routeFor(eng, m, base.key) : null;
  return route ? withGraph(m, route) : m;
}

/** A base's plain resistance mods, the ones a Flux converts (flux.ts `resistanceOf`). */
const RESISTANCE = /\/(Fire|Cold|Lightning|Chaos)Resistance$/;

const ORB_NAMES: Record<string, string> = { augment: 'Orb of Augmentation', regal: 'Regal Orb', exalt: 'Exalted Orb' };

/** Step 0 of a fracture-first plan, as the orbs it takes (fractureFirst.ts). The roll's own steps are drawn below it. */
function StepZeroRecipe({ zero, rates, bought }: { zero: NonNullable<StageSpec['zero']>; rates: Rates; /** The roll of a base bought with the mod on it: all it does is add mods. */ bought?: EngineMarkovResult | undefined }) {
  const { t, tp } = useI18n();
  // The roll ends on items with one to four mods, so how many orbs fill one is an average. A bought base's own Regal Orb is one of
  // them: a Magic base with one mod was to be filled to four with Exalted Orbs alone (2026-12-31).
  const counts: [string, number][] = [...(bought ? shoppingList(movesOf(bought)).map((x): [string, number] => [x.name, x.count]) : []), ...Object.entries(zero.fills ?? {})];
  if (!zero.fills) for (const o of new Set(zero.fill.orbs)) counts.push([o, zero.fill.orbs.filter((x) => x === o).length]);
  const uneven = counts.some(([, n]) => Math.abs(n - Math.round(n)) > 0.05);
  const list = counts.filter(([, n]) => n >= 0.05).map(([o, n]) => `${uneven ? `${n.toFixed(1)} ` : n > 1.5 ? `${Math.round(n)} ` : ''}${ORB_NAMES[o] ?? o}${uneven || n > 1.5 ? 's' : ''}`).join(`, ${t('zero.then')} `);
  const fill = uneven && list ? t('zero.fillAvg', { orbs: list }) : list;
  const annuls = Math.round(zero.annuls);
  return (
    <div className="s-zero">
      <details className="s-recipes">
      <summary>{t('zero.how')}</summary>
      <ol className="s-zero-steps">
        <li>{bought ? t('zero.bought', { mod: zero.text }) : <><b>{t('zero.aimHead', { mod: zero.text })}</b> {t('zero.aimBody', { cost: money(zero.roll, rates) })}</>}</li>
        <li><b>{t('zero.fillHead')}</b>{fill ? `: ${fill}` : ''}. {t('zero.fillBody')}</li>
        <li>
          <b>{t('zero.orbHead')}</b> {t('zero.orbBody')}
          <ul>
            <li>{rich(t('zero.hit', { mod: zero.text }), { pct: <b>{Math.round(zero.success * 100)}%</b> })}</li>
            <li>{rich(t('zero.miss', { cost: money(zero.perAttempt, rates) }), { pct: <b>{Math.round((1 - zero.success) * 100)}%</b> })}</li>
          </ul>
        </li>
        <li>{tp('zero.annul', annuls)}</li>
      </ol>
      </details>
    </div>
  );
}

/** Said wherever a jewel is crafted: its odds rest on weights nobody publishes. */
/** The Genesis Tree rings' and belts' disclaimer (the maintainer's call, 2026-12-17; belts 2026-12-18): where their
 *  extra mods come from, and what is guessed. It names the item being crafted. */
function GenesisNote({ theme, belt }: { theme: 'caster' | 'minion'; belt: boolean }) {
  const { t } = useI18n();
  const key = belt ? 'genesis.belt' : 'genesis';
  return (
    <p className="s-caveat" role="note">
      <b>{t(`${key}.title.${theme}`)}</b> {t(`${key}.body`)}
    </p>
  );
}

function JewelNote() {
  const { t } = useI18n();
  return (
    <p className="s-caveat" role="note">
      <b>{t('jewel.title')}</b> {t('jewel.body')}
    </p>
  );
}

/** A jump that swapped the cards it goes to, sent again: a browser never calls a listener added while the event runs, so the new cards missed it. */
function againTo(e: Event, detail: PlanGoto): void {
  e.stopImmediatePropagation();
  gotoCard(detail);
}

function StageView({ eng, stage, index = 0, prompt, ways, before, rates, describe, look, more = false, tip = true, fracture, limits }: { eng: Engine; stage: StageResult; index?: number; prompt?: ReactNode; ways?: ReactNode; before?: ((junk: Junk) => ReactNode) | undefined; rates: Rates; describe: (n: EnginePolicyNode) => string; look: ItemLook; more?: boolean; tip?: boolean; fracture?: FractureContext; limits?: { prefixes: number; suffixes: number } }) {
  const r = stage.result;
  const plan: EngineResult = r.kind === 'lab' ? r.result : r.plan;
  // Step 2 after a step 1 that only sometimes spends the Desecration: the plan for the case picked.
  const cases = stage.carry?.cases;
  const [keptWhole] = useState(keptFlag);
  const [pick, setPick] = useState(() => (cases && cases[1]!.prob > cases[0]!.prob ? 1 : 0));
  const picked = cases?.[Math.min(pick, cases.length - 1)];
  // Step 1's "Go on to Level" says whether the item it finished used the Desecration: show that case's plan,
  // drawn at once (flushSync) so the jump that follows lands on it.
  // It also names the step-1 item that finished it: step 2 is drawn from the item that one finishes as (`fromEnding`),
  // so the card the link opens holds the player's item. `null` there: step 2 has no route from it to draw, said plainly.
  const fromEnding = stage.carry?.fromEnding ?? stage.fromEnding;
  const [ownFrom, setOwnFrom] = useState<{ readonly key: string; readonly yours?: string; readonly shown?: Junk } | null>(null);
  // Read from the plan on the page each draw: a new solve's step 2 does not know an old step 1's item, and draws as usual.
  const found = ownFrom === null ? undefined : fromEnding?.(ownFrom.key, ownFrom.yours, ownFrom.shown);
  // An item already finished: step 2 draws as usual, and its ladder opens on the finished item (partEnter.ts `goalOf`).
  const ownRoute = found === 'done' ? undefined : found;
  const own = ownFrom === null || ownRoute === undefined ? null
    : { from: `${ownFrom.key}${ownFrom.yours ? `+${ownFrom.yours}` : ''}${ownFrom.shown ? `/${ownFrom.shown.jp}/${ownFrom.shown.js}/${ownFrom.shown.end ?? ''}${ownFrom.shown.low ? `/low:${ownFrom.shown.low.join('+')}` : ''}` : ''}`, route: ownRoute };
  /** The part before this one, as its heading numbers it: a rune socketed last (runeLast.ts) has three. */
  const partBefore = (partOf(stage.spec.title) ?? 2) - 1;
  const ownNote: OwnNote | undefined = !own ? undefined : own.route !== null ? 'carry.yours'
    : ownFrom && fromEnding?.over?.(ownFrom.key, ownFrom.yours, ownFrom.shown) ? 'carry.yoursOver' : 'carry.yoursNone';
  useEffect(() => {
    if (!cases && !fromEnding) return;
    const on = (e: Event) => {
      const d = (e as CustomEvent<PartDone>).detail;
      // Another plan's step 1 finished: not this step 2's item.
      if (d.from !== undefined && fromEnding && fromEnding(d.from, d.yours, d.shown) === undefined) return;
      const i = cases ? cases.findIndex((c) => c.spent === d.spent) : -1;
      flushSync(() => {
        if (i >= 0) setPick(i);
        setOwnFrom(d.from === undefined ? null : { key: d.from, ...(d.yours === undefined ? {} : { yours: d.yours }), ...(d.shown ? { shown: d.shown } : {}) });
      });
    };
    window.addEventListener(PART_DONE, on);
    return () => window.removeEventListener(PART_DONE, on);
  }, [cases, fromEnding]);
  // The in-game overlay read an item that is on one case's plan: show that case (its ladder then moves to the card).
  useEffect(() => {
    if (!cases) return;
    const on = (e: Event) => {
      const d = (e as CustomEvent<PlanGoto>).detail;
      if (d.stage !== index || d.plan <= 0 || d.plan - 1 >= cases.length || d.plan - 1 === pick) return;
      flushSync(() => setPick(d.plan - 1));
      againTo(e, d);
    };
    window.addEventListener(PLAN_GOTO, on, { capture: true });
    return () => window.removeEventListener(PLAN_GOTO, on, { capture: true });
  }, [cases, index, pick]);
  const shown: EngineMarkovResult = picked?.markov ?? r.markov;
  // An item to buy, or one the overlay read, that the plan drawn from part 1's item never comes to has no card there: "See this step"
  // did nothing, and "Start from this item" left another item's card on screen (2026-12-30). The step's own plan has it.
  useEffect(() => {
    if (!ownRoute) return;
    const on = (e: Event) => {
      const d = (e as CustomEvent<PlanGoto>).detail;
      if (d.stage !== index || d.goal || d.lock || ownRoute.nodes.some((n) => n.key === d.key) || !shown.nodes.some((n) => n.key === d.key)) return;
      flushSync(() => setOwnFrom(null));
      againTo(e, d);
    };
    window.addEventListener(PLAN_GOTO, on, { capture: true });
    return () => window.removeEventListener(PLAN_GOTO, on, { capture: true });
  }, [ownRoute, shown, index]);
  // The cost, what to buy and the spread stay the step's own: only the cards are drawn from the player's item.
  // Kept while the plan and the item are the same: made afresh on every draw, each price typed on the page worked the cards out again, and
  // a plan past the cap lost those a player had reached and went back to its first card (2026-12-30).
  const route = own?.route ?? undefined;
  const m: EngineMarkovResult = useMemo(() => (route ? { ...shown, nodes: route.nodes, edges: route.edges } : shown), [shown, route]);
  const assumed = plan.assumedOdds || m.assumedOdds;
  const req = stage.spec.req;
  const basePrice = req.kind === 'lab' && !('item' in req.from) ? startOverCost(req, eng.prices.currency) : 0;
  // A fixed recipe is worth showing only when it is in the same league as the plan that reacts to
  // rolls. Restarting on every miss can cost thousands of times more, and listing that is noise.
  const best = Number.isFinite(m.expectedCost) && m.bound === 'exact' ? m.expectedCost : Infinity;
  const recipeCost = (p: EnginePlan) => p.expected + basePrice * p.expectedAttempts;
  const fromWhite = req.kind === 'lab' && !('item' in req.from);
  const worth = fromWhite ? plan.frontier.filter((p) => recipeCost(p) <= 3 * best) : [];
  const cheapest = worth[0];
  const likeliest = worth.length > 1 ? worth[worth.length - 1] : undefined;
  const T = useI18n();
  // An item bought partway (BuyInstead.tsx) starts this part, not whatever the part before would have left.
  const fromBought = useStartsBought(index);
  const runeBought = useRuneBought(index);
  // The limits of the item in this step (a jewel holds 2 + 2; Serle's Triumph allows a fourth suffix, once this step
  // has it socketed: `stageCaps`), from the engine.
  const caps = limits ?? limitsFor(stage);

  return (
    <section className="s-card s-result">
      <h2>{T.say(stage.spec.title)}</h2>
      {fromBought && <p className="s-muted" role="status">{T.t('buy.partStart')}</p>}
      {fromBought && index > 0 ? null : stage.carry ? <CarryNote carry={stage.carry} before={partBefore} rates={rates} average={r.markov.expectedCost} own={ownNote} keep={stage.spec.keep && T.say(stage.spec.keep)} /> : stage.spec.note && <p className="s-muted">{stage.spec.note.map(T.say).join(' ')}</p>}
      {!stage.carry && ownNote && <p className="s-carry-own" role="status">{T.t(ownNote, { n: partBefore })}</p>}
      {ways}
      {/* A base bought with four mods on it has nothing to roll or add: its cards say it all. */}
      {stage.spec.zero && !(stage.spec.bought && stage.spec.zero.fill.orbs.length === 0) && <StepZeroRecipe zero={stage.spec.zero} rates={rates} bought={stage.spec.bought ? r.markov : undefined} />}
      {runeBought ? null : before?.(startJunk(m))}
      {cases && (
        <div className="s-tabs s-cases" role="tablist" aria-label={T.t('stage.casesAria')}>
          {cases.map((c, i) => (
            <button key={i} role="tab" aria-selected={c === picked} className={c === picked ? 'on' : ''} onClick={() => { setOwnFrom(null); setPick(i); }}>
              {T.t(stage.carry?.ownMark ? (c.spent ? 'stage.caseMark' : 'stage.caseNoMark') : c.spent ? 'stage.caseUsed' : 'stage.caseNot')} <span className="s-muted">({Math.min(99, Math.max(1, Math.round(c.prob * 100)))}%)</span>
            </button>
          ))}
        </div>
      )}
      {/* Step 0's cards are the roll, then the lock-in (LockIn.tsx); its cost and what to buy are the whole step's. */}
      <WholeKept.Provider value={keptWhole}>
      <BestPlan eng={eng} key={`${picked ? `case-${pick}` : 'plan'}${own?.route ? `:${own.from}` : ''}`} stage={index} plan={picked ? pick + 1 : 0} m={m} zero={stage.spec.zero} rates={rates} describe={describe} estimate={assumed} caps={caps} look={look} more={more} tip={tip} req={req} no={partOf(stage.spec.title)} fracture={fracture} redo={stage.spec.redo} clean={stage.clean ?? r.markov} spreadElsewhere={stage.clean !== undefined && !stage.spec.redo} atMost={stage.spec.atMost === true}
        notYours={ownNote && ownNote !== 'carry.yours' ? { text: T.t(ownNote, { n: partBefore }), over: ownNote === 'carry.yoursOver' } : undefined}
/>
      </WholeKept.Provider>
      {prompt}
      {cheapest && (
        <details className="s-recipes">
          <summary>{T.t('stage.fixed')}</summary>
          <div className="s-paths">
            <PathCard title={T.t('stage.cheapest')} plan={cheapest} rates={rates} basePrice={basePrice} estimate={assumed} look={look} />
            {likeliest && <PathCard title={T.t('stage.likeliest')} plan={likeliest} rates={rates} basePrice={basePrice} estimate={assumed} look={look} />}
          </div>
        </details>
      )}
    </section>
  );
}

/** "≈" in front of a number that rests on a weight the game doesn't publish. */
function Approx({ on }: { on: boolean }) {
  const { t } = useI18n();
  return on ? <abbr className="s-approx" title={t('approx.title')}>≈</abbr> : null;
}

function PathCard({ title, plan, rates, look, basePrice = 0, estimate = false }: { title: string; look: ItemLook; plan: EnginePlan; rates: Rates; basePrice?: number; estimate?: boolean }) {
  // Each failed try burns the base, so a white-base recipe buys one base per try.
  const total = plan.expected + basePrice * plan.expectedAttempts;
  const { t } = useI18n();
  return (
    <div className="s-path">
      <h4>{title}</h4>
      <ol>
        {recipeLines(plan, (w) => look.wanted(w).join(', ')).map((l, i) => (
          <li key={i}><Icons names={itemsOf(plan.steps[i]?.label ?? '')} size={24} /><b>{l.use}</b><br /><span className="s-muted">{`Aims for ${l.aims || 'the next mod'}`}</span> · <span className="s-odds"><Approx on={estimate} />{chanceWords(l.chance)}</span></li>
        ))}
      </ol>
      <p className="s-sum" title={estimate ? t('approx.title') : undefined}>{t('stage.recipeSum', { chance: `${estimate ? '≈' : ''}${chanceWords(plan.probability)}`, cost: money(total, rates) })}</p>
    </div>
  );
}

const count = (c: number): string => (c < 10 ? (Math.round(c * 10) / 10).toString() : Math.round(c).toLocaleString('en'));

/**
 * Whether a step has a plan to follow: solved to the end, or a whole plan at a ceiling ("at most"), which reaches the
 * finished item by moves the craft allows and costs no more than it says. Its steps were hidden until 2026-12-27, so
 * every plan re-costed after a price refresh was a cost with nothing to follow. A floor's moves are not a plan yet.
 */
const followable = (m: EngineMarkovResult): boolean => m.bound === 'exact' || (m.bound === 'upper' && drawable(m) !== null);

/** What raises a new base's quality, by name: a part that starts over lists what it uses (`SolveRequest.perBase`). */
const BaseQuality = createContext<string | undefined>(undefined);

/** What each new white base of a step takes with it, as `startOverCost` counts it, and the `clears` orbs that clear one bought fractured. */
function withEachBase(req: SolveRequest, sheet: Engine['prices']['currency'], quality: string | undefined, clears: number): WithBase[] {
  if (req.kind !== 'lab') return [];
  const runes = req.rebuyable ? [] : [...new Set(req.runes ?? [])].map((id) => ({ name: RUNES.find((x) => x.id === id)?.name ?? id, n: 1, each: sheet[runePriceKey(id)] ?? 0 }));
  const raise = quality && req.perBase ? [{ name: quality, n: req.perBase.n, each: sheet[req.perBase.key] ?? 0 }] : [];
  const clear = clears > 0 ? [{ name: ANNUL, n: clears, each: sheet.annul ?? 0 }] : [];
  return [...runes, ...raise, ...clear].filter((x) => x.n > 0 && x.each > 0);
}

function BestPlan({ eng, m: asked, rates, describe, estimate, caps, look, more = false, no, tip = true, req, fracture, redo, clean, spreadElsewhere, stage = 0, plan = 0, zero, atMost = false, notYours }: {
  eng: Engine;
  /** What the first card says while it is not the item the part before was finished with (LevelLadder.tsx). */
  notYours?: { readonly text: string; readonly over: boolean } | undefined;
  /** This step from the item a start over makes again, where the plan drawn begins at another (`levelsOf`). */
  clean: EngineMarkovResult;
  /** The played-out costs began at that item and this step begins once, at another: how the cost spreads is left unsaid. */
  spreadElsewhere: boolean;
  stage?: number; plan?: number;
  /** Fracture first's step 0: `m` is its roll, and the cost, spread and what to buy are the whole step's (fractureFirst.ts). */
  zero?: StepZero | undefined;
  atMost?: boolean;
  /** The part's number, as its heading says it. */
  no?: number | undefined;
  more?: boolean; tip?: boolean; req: SolveRequest; fracture?: FractureContext | undefined; redo?: Redo | undefined;
  m: EngineMarkovResult; rates: Rates; describe: (n: EnginePolicyNode) => string; estimate: boolean;
  caps: { prefixes: number; suffixes: number }; look: ItemLook;
}) {
  // "Show every outcome" lists every state of the plan: drawn only once opened, as a big craft has thousands.
  const [every, setEvery] = useState(false);
  // The whole plan as a map (PlanMap.tsx), full screen over the page while open.
  const [map, setMap] = useState(false);
  const { t } = useI18n();
  // Before any early return: a hook runs on every render. It does nothing for an unfinished plan.
  const clears = useContext(ClearFirst);
  const buysAgain = useBuyAgain(stage) !== null;
  const baseQuality = useContext(BaseQuality);
  const m = useMemo(() => drawnFrom(eng, asked), [eng, asked]);
  const fractureChecks = useFractureChecks(m, req, fracture, describe);
  // Worked out once per plan, not on every draw: the page draws again each time the progress bar moves, and
  // on a held Quarterstaff every draw redid these walks of the whole plan and froze the page (2026-11-19).
  // `describe` is left out of the keys: callers pass a fresh function each draw that says the same thing. So is `look`: its groups are the craft's own.
  const finishOf = useMemo(() => finishReader(eng, m), [eng, m]);
  const drawn = useMemo(() => {
    if (!followable(m) || !m.applicable || !m.feasible || !Number.isFinite(m.expectedCost)) return null;
    const whole = withCleanItem(m, clean);
    const real = realIn(finishOf);
    return { levels: levelsOf(m, clean, (p) => wantedCount(p, look), real), steps: walkthrough(whole, describe, 10, real).map(namedStep), walk: walkOf(whole, describe, LADDER_CARDS, real) };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `describe` is a fresh function with the same words each draw
  }, [m, clean, finishOf]);
  // Counts the cards added past the cap, so the ladder draws again with them.
  const [, setAdded] = useState(0);
  if (!m.applicable || !m.feasible || !Number.isFinite(m.expectedCost)) {
    return (
      <div className="s-best">
        <p className="s-error">{m.stoppedEarly
          ? t('plan.tooBig')
          : m.reason ?? t('plan.none')}</p>
      </div>
    );
  }
  if (!drawn) {
    // A held item's solve stops BELOW the true cost, a fresh base's ABOVE it (`bound`): say which.
    const floor = m.bound === 'lower';
    return (
      <div className="s-best">
        <p className="s-big">{rich(t(floor ? 'plan.atLeast' : 'plan.atMost'), { cost: <b>{money(m.expectedCost, rates)}</b> })}</p>
        <p className="s-muted">{t(floor ? 'plan.floorNote' : 'plan.ceilNote')}</p>
      </div>
    );
  }
  const { levels, steps, walk } = drawn;
  const ladder = walk.steps();
  // Each result by the names its card gives the mods (planView.ts): "Fire or Lightning", an Essence's by what it really is.
  const view = every ? planView({ levels, steps, goal: m.nodes.find((n) => n.isGoal), finishOf, look, caps, more, ...(look.nextPart === undefined ? {} : { nextPart: look.nextPart }) }) : undefined;
  const saidBy = (was: EnginePolicyNode, item: EnginePolicyNode | undefined, did: Did, bare: string): string =>
    (view && did.changes.length > 0 ? saidOf(withOthers(did, (x) => look.anyTier?.(modWords(x)) === true), namedBetween({ named: view.named, look, finishOf }, was, { item: item ?? was }), view.later) : bare);
  const haveOf = new Map(steps.map((st) => [st.n, view?.have(st.node)]));
  // "go to step 4" reads as "go to step 4 (Rare · two suffixes you did not ask for)".
  const described = (t: string): string => t.replace(/step (\d+)/g, (all, n: string) => {
    const have = haveOf.get(Number(n));
    return have && Number(n) !== 1 ? `${all} (${have})` : all;
  });
  const rp = m.replay;
  const withBase = redo && !zero ? [] : withEachBase(req, eng.prices.currency, baseQuality, clears > 0 && stage === 0 && !zero ? clears : 0);
  const partCost = zero ? zero.cost : m.expectedCost;
  const costLines = partCosts({ m, cost: partCost, prices: eng.prices, zero, base: req.kind === 'lab' ? startOverCost(req, eng.prices.currency) : 0, withBase })
    // A miss buys another item (its card says how many), never a new white base.
    .filter((x) => !buysAgain || x.name !== NEW_BASE);
  // One step of several: its map, its costs and its last card are this step's, not the whole craft's.
  const part = more || stage > 0;
  // A ceiling's played-out costs are another day's prices, or another plan's: how the cost spreads is left unsaid.
  const ceiling = m.bound === 'upper';
  const spread = ceiling || spreadElsewhere ? [] : zero ? (rp ? stepZeroSpread(zero, rp.costPercentiles) : []) : rp?.costPercentiles ?? [];
  // Fracture first's step 0 is priced with each mod equally likely to be locked: an estimate, said with ≈.
  const approx = estimate || !!zero;
  const costs = moneyTogether([zero ? zero.cost : m.expectedCost, ...(spread.length > 90 ? [spread[50]!, spread[90]!] : [])], rates, inDivine);
  // A later part whose item from the part before is mostly finished already ("anything except" with only suffixes left, any of them fine)
  // drew no card at all: "Go on to part 2" went nowhere, under a note about "the first card below" (2026-12-30).
  const opensDone = stage > 0 && m.nodes.some((n) => n.isStart && n.isGoal);
  const finished = !part && !zero && heldDone(m, (id) => eng.data.mods.get(id)?.text);
  return (
    <div className="s-best">
      <p className="s-big">{finished ? t('plan.already') : rich(t(atMost || ceiling ? 'plan.atMost' : approx ? 'plan.approx' : 'plan.about'), { cost: <b><Approx on={approx} />{costs[0]}</b> })}</p>
      {ceiling && <p className="s-muted">{t(m.recosted ? 'plan.recostNote' : 'plan.ceilNote')}</p>}
      {spread.length > 90 && (
        <p className="s-muted">{t('plan.spread', { half: costs[1]!, ninety: costs[2]! })}</p>
      )}

      {costLines.length > 0 && (
        <PartCosts lines={buysAgain ? costLines.map(({ cost: _own, ...x }) => x) : costLines} cost={buysAgain ? undefined : partCost} part={no} rates={rates} inDivine={inDivine}
          icon={(name) => (name === NEW_BASE && look.art
            ? <span className="s-icons" aria-hidden="true"><img src={look.art} alt="" title={look.base} width={24} height={24} loading="lazy" className="s-shop-base" /></span>
            : <Icons names={[look.essence?.(name) ?? name]} size={24} />)}
          nameOf={(name) => (name !== NEW_BASE ? <>{look.essence?.(name) ?? name}{name === ANNUL && clears > 0 && stage === 0 && !zero && <span className="s-muted"> {t('clear.shop', { n: clears })}</span>}</>
            : <>{zero ? t(redo ? 'parts.basesBought' : 'parts.bases') : redo ? t(`plan.redo.${redo}`) : name}{req.kind === 'lab' && !((req.baseCost ?? 0) > 0) && <span className="s-muted"> {t('plan.notInCost')}</span>}</>)} />
      )}

      {(levels.length > 0 || zero || opensDone) && (
        <>
          <div className="s-how-row">
            <h3 data-tour="how">{t('plan.how')}</h3>
            {!OVERLAY && levels.length > 0 && (
              <button type="button" className="s-secondary s-map-open" aria-haspopup="dialog" onClick={() => setMap(true)}>
                <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><g fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="1" y="2" width="5" height="4" rx="1" /><rect x="12" y="2" width="5" height="4" rx="1" /><rect x="12" y="12" width="5" height="4" rx="1" /><path d="M6 4h6M14.5 6v6M6 4c3 0 3 10 6 10" /></g></svg>
                {t(part ? 'plan.mapStep' : 'plan.mapOpen')}
              </button>
            )}
          </div>
          <LevelLadder notYours={notYours} finishOf={finishOf} onNeed={(keys) => { if (walk.add(keys)) setAdded((n) => n + 1); }} levels={levels} steps={ladder} stage={stage} plan={plan} idPrefix={`lv-${Math.round(m.expectedCost)}`} caps={caps} look={look} estimate={estimate} more={more} tip={tip} fracture={fractureChecks} redo={redo && REDO_WORDS[redo]}
            {...(m.nodes.find((n) => n.isGoal) ? { goal: m.nodes.find((n) => n.isGoal)! } : {})}
            icons={(label) => <Icons names={itemsOf(label).map((n) => look.essence?.(n) ?? n)} size={22} />} money={(x) => money(x, rates)} together={(xs) => moneyTogether(xs, rates, inDivine)} />
          {map && (
            <PlanMap part={part} more={more} lockIn={!!zero} m={m} levels={levels} steps={ladder} finishOf={finishOf} caps={caps} look={look} estimate={estimate}
              cost={{ avg: zero ? zero.cost : m.expectedCost, ...(rp && spread.length > 90 ? { half: spread[50], ninety: spread[90], runs: rp.runs } : {}) }}
              icons={(label) => <Icons names={itemsOf(label).map((n) => look.essence?.(n) ?? n)} size={22} />} money={(x) => money(x, rates)} together={(xs) => moneyTogether(xs, rates, inDivine)}
              onClose={() => setMap(false)}
              // Closed first, so the step cards are what the page shows when they move to the card.
              onOpen={(key) => { setMap(false); setTimeout(() => gotoCard({ stage, plan, key, goal: false, look: true }), 0); }} />
          )}
        </>
      )}

      {steps.length > 0 && (
        <details className="s-spend s-every" onToggle={(e) => setEvery(e.currentTarget.open)}>
          <summary>{t('plan.every')}</summary>
          {every && <>
          <ol className="s-walk">
            {steps.map((st) => (
              <li key={st.n} id={`step-${st.n}`}>
                <div className="s-walk-have">You have: {view?.have(st.node)}</div>
                <div className="s-walk-use"><Icons names={itemsOf(st.label)} /><b>{markedUse(st.use, st, look)}</b></div>
                <div className="s-walk-hope">
                  <span className="s-odds"><Approx on={estimate} />{chanceWords(st.chance)}</span> {st.hope === 'Finished' ? 'the item is finished' : saidBy(st.node, st.nextNode, st.did, st.hope)}: <b>{described(st.next)}</b>
                </div>
                {st.otherwise.length > 0 && (
                  <ul className="s-otherwise">
                    {st.otherwise.slice(0, 3).map((o, j) => (
                      <li key={j}>If {lowerFirst(saidBy(st.node, o.node, o.did, o.what))} <span className="s-odds">(<Approx on={estimate} />{chanceWords(o.chance)})</span>: <b>{described(o.then)}</b></li>
                    ))}
                  </ul>
                )}
                {st.otherwise.length > 3 && (
                  <details className="s-rare">
                    <summary>{st.otherwise.length === 4 ? `1 rarer result (${chanceWords(st.otherwise[3]!.chance)})` : `${st.otherwise.length - 3} rarer results (${chanceWords(st.otherwise.slice(3).reduce((a, o) => a + o.chance, 0))} together)`}</summary>
                    <ul className="s-otherwise">
                      {st.otherwise.slice(3).map((o, j) => (
                        <li key={j}>If {lowerFirst(saidBy(st.node, o.node, o.did, o.what))} <span className="s-odds">(<Approx on={estimate} />{chanceWords(o.chance)})</span>: <b>{described(o.then)}</b></li>
                      ))}
                    </ul>
                  </details>
                )}
              </li>
            ))}
            <li className="s-done">Finished</li>
          </ol>
          </>}
        </details>
      )}
    </div>
  );
}

/** "A prefix lands" reads as "if a prefix lands"; a mod name keeps its capital. */


/** Each plan's cost as the headline gives it: with the first base (`basePrice`) in, and its bound said. The plan
 * shown below once read 1.2 div here under a headline of 2.2 div, the base left out of one and not the other. */
function Compare({ plans, rates, basePrice, extra, held = false }: {
  plans: readonly PlanResult[]; rates: Rates; basePrice: number | undefined;
  /** What a plan costs besides its steps that another may not: the quality of every base it uses. */
  extra: (p: PlanResult) => number;
  /** The steps are held back while the search runs (HeldPlan.tsx): none is "shown below" yet. */
  held?: boolean;
}) {
  const T = useI18n();
  const best = cheapest(plans, extra)!;
  return (
    <section className="s-card s-total">
      <h2>{T.t(plans.some((p) => p.order === 'fracture' || isRuneLast(p.order)) ? 'cmp.plan' : 'cmp.order')}</h2>
      <ul className="s-compare">
        {plans.map((p) => {
          const t = planTotal(p);
          return (
            <li key={`${p.order}${p.stages[0]?.spec.aside ? '-new' : ''}`} className={p === best ? 'win' : ''}>
              <b>{T.t(`order.${p.order}`, isRuneLast(p.order) ? p.stages[2]?.spec.title.p : undefined)}{p.stages[0]?.spec.zero ? ` ${T.t('cmp.lock', { mod: p.stages[0].spec.zero.text })}` : ''}{p.stages[0]?.spec.aside ? ` ${T.t('cmp.newBase')}` : ''}</b>: {Number.isFinite(t.cost) ? T.t(t.floor ? 'cost.atLeast' : t.ceiling ? 'cost.atMost' : 'cost.about', { cost: money(t.cost + (basePrice ?? 0) + extra(p), rates) }) : T.t(p.stages.some((s) => !s.result.markov.feasible && !s.result.markov.stoppedEarly) ? 'plan.none' : 'cmp.tooBig')}
              {p === best && !held ? ` ${T.t('cmp.shown')}` : ''}
            </li>
          );
        })}
      </ul>
      {plans.some((p) => p.order === 'fracture') && <p className="s-fine">{T.t('cmp.fractureNote')}</p>}
      {(() => {
        const rl = plans.find((p) => isRuneLast(p.order) && p.stages[2]?.spec.title.p);
        return rl ? <p className="s-fine">{T.t('cmp.runeLastNote', rl.stages[2]!.spec.title.p)}</p> : null;
      })()}
      {plans.some((p) => planTotal(p).floor) && <p className="s-fine">{T.t('cmp.floorNote')}</p>}
    </section>
  );
}

/**
 * What the whole craft costs, as the cost card says it: every step's average plus the first base, whether that is
 * exact or a bound, and how it spreads (`craftCosts`, an estimate) when exact. Null when a step has no cost.
 */
function craftTotal(stages: readonly StageResult[], basePrice: number | undefined, finish = 0): { cost: number; bound: 'exact' | 'lower' | 'upper'; costs: number[] | null } | null {
  const parts = stages.map((s) => s.result.markov);
  if (parts.some((m) => !Number.isFinite(m.expectedCost) || !m.feasible)) return null;
  const total = parts.reduce((a, m) => a + m.expectedCost, 0);
  const anyFloor = parts.some((m) => m.bound === 'lower');
  // Every unfinished part an upper bound (a fresh base's solve stops above the true cost): the total is one too.
  const anyCeiling = !anyFloor && (parts.some((m) => m.bound === 'upper') || stages.some((s) => s.spec.atMost));
  const bound = anyFloor ? 'lower' : anyCeiling ? 'upper' : 'exact';
  // How the cost spreads, from each step's played-out crafts (see budget.ts: an estimate).
  // The finish (a Perfect Flux, runes, quality) is added whole, like the first base: the average a plan's bases take.
  const costs = bound === 'exact' ? craftCosts(parts.map((m) => m.replay?.costPercentiles ?? []), (basePrice ?? 0) + finish) : null;
  return { cost: total + (basePrice ?? 0) + finish, bound, costs };
}

/** The cost card's lines: what is paid before the first part, every part as its own card says it, and what is paid besides them. */
function costRows({ t, say }: ReturnType<typeof useI18n>, { stages, rates, first, bought, clears, finish, flux, runes, quality }: {
  stages: readonly StageResult[]; rates: Rates; first: number; bought: boolean; clears: boolean; finish: number; flux: number;
  runes: { readonly names: string; readonly once: number } | undefined; quality: QualityPlan | undefined;
}): CostRow[] {
  const rows: CostRow[] = [];
  const put = (key: string, label: string, cost: number, more?: string): void => {
    // Too little to change anything: a rounding's worth. A base bought for nothing is still named.
    if (Math.abs(cost) > 1e-6 || (bought && key === 'first')) rows.push({ key, label, cost: cost < 0 ? `−${money(-cost, rates)}` : money(cost, rates), ...(more ? { more } : {}) });
  };
  // Part 0's own card counts its first base, and that base's runes.
  const zero = stages[0]?.spec.zero;
  const inZero = zero ? zero.cost - stages[0]!.result.markov.expectedCost : 0;
  if (!zero) put('first', t(clears ? 'parts.boughtClear' : bought ? 'parts.bought' : 'parts.first'), first);
  stages.forEach((st, i) => {
    const m = st.result.markov;
    const cost = money(m.expectedCost + (i === 0 ? inZero : 0), rates);
    rows.push({ key: `part-${i}`, label: stages.length > 1 ? say(st.spec.title) : t('parts.craft'), cost: m.bound === 'lower' ? t('cost.atLeast', { cost }) : m.bound === 'upper' || st.spec.atMost ? t('cost.atMost', { cost }) : cost });
  });
  const once = runes?.once ?? 0;
  put('runes', t('parts.runes', { rune: runes?.names ?? '' }), once - (zero ? inZero - first : 0));
  const raise = finish - flux - once;
  // A new base's quality is in its part's start overs (newBase.ts), and an omen's plan pays for the same catalysts in its moves.
  const one = quality?.omen?.each ?? quality?.each;
  put('quality', t(raise < 0 ? (quality?.omen ? 'parts.qualityTwice' : 'parts.qualityOff') : quality?.rest && one && quality.rest.uses * one > 0.9 * raise ? 'parts.qualityAgain' : 'parts.quality'), raise,
    one && quality && !quality.infuser ? t('quality.count', { count: count(Math.abs(raise) / one), currency: quality.omen?.catalyst.name ?? quality.source.name }) : undefined);
  put('flux', t('parts.flux'), flux);
  return rows;
}

function Total({ stages, rates, basePrice, finish = 0, quality = 0, qualityMade, flux = 0, qualityHigh = false, noPrice = false, runes, owned, bought, compare, hint, budget, onStart, share, held, stoppedEarly = false }: {
  stages: readonly StageResult[]; rates: Rates; basePrice: number | undefined; owned: boolean; budget: number | undefined;
  /** The plan starts from a base the player buys at `basePrice` (FindBases.tsx): how to go back to the one from a white base. */
  bought?: { /** Its other mods come off first, paid with it. */ readonly clears: boolean; /** False: a white base the player fractures. */ readonly base: boolean; /** Compared with a plan from a white base, which the words then name. */ readonly white: boolean; readonly onBack?: (() => void) | undefined } | undefined;
  /** Go to "Which mod should be fractured?", while it is on the page. */
  compare?: (() => void) | undefined;
  /** Step 0's own choices, pointed to (StepZeroWays.tsx). */
  hint?: ReactNode;
  /** Everything besides the steps: a Perfect Flux after the mods, `quality` and `runes`. */
  finish?: number;
  /** The quality of every base the plan uses: a start over's in its step's cost, the rest in `finish`. */
  quality?: number;
  /** What raises it, and whether only after the mods. */
  qualityMade?: QualityPlan | undefined;
  /** A Perfect Flux after the mods (part of `finish`). */
  flux?: number;
  /** What raises the quality has no price: with nothing else to pay, the craft read "about 0.0 ex" (2026-12-30). */
  noPrice?: boolean;
  /** Bases are counted as free, and the quality of the ones the plan throws away is most of the cost. */
  qualityHigh?: boolean;
  /** The runes the plan sockets: their names, what the first item's cost (`once`, part of `finish`), and what every item's
   *  cost together (the rest of it in the steps' start overs); `many`: more than one item needs them. */
  runes?: { readonly names: string; readonly cost: number; readonly once: number; readonly many: boolean } | undefined;
  /** Absent while the results are out of date: nothing to follow until they're worked out again. */
  onStart: (() => void) | undefined;
  /** The share button, beside Start crafting so a player sees it where they look (absent while out of date). */
  share?: ReactNode;
  /** The search still runs (HeldPlan.tsx): the price is the best so far, beside its progress bar; Start crafting
   *  waits, and Stop takes the plan as it stands. */
  held?: { readonly bar: ReactNode; readonly onStop: () => void } | undefined;
  /** The player stopped the search early: this is the best plan it had found, not necessarily the cheapest. */
  stoppedEarly?: boolean;
}) {
  const T = useI18n();
  const { t } = T;
  const whole = craftTotal(stages, basePrice, finish);
  // An item the player chose to buy instead of crafting the start (BuyInstead.tsx): counted at their price.
  const got = useBought();
  const paid = got && boughtWords(got.bought);
  if (!whole) return null;
  const { costs } = whole;
  const total = whole.cost - (basePrice ?? 0);
  const anyFloor = whole.bound === 'lower';
  const anyCeiling = whole.bound === 'upper';
  // Steps counted with dearer start overs than the plan has (`atMost`) still have their cards to follow.
  const swapped = stages.some((s) => s.spec.atMost);
  // Nothing stopped early: the step at a ceiling is a finished plan costed again at today's prices.
  const recosted = stages.every((s) => s.result.markov.bound !== 'upper' || s.result.markov.recosted);
  const exact = stages.every((s) => s.result.markov.bound === 'exact');
  // What it is made of, a line each (the maintainer's design, 2027-01-01). Not while the search runs, nor for a start bought partway: its own words say that.
  const rows: CostRow[] = held || got ? [] : costRows(T, { stages, rates, first: basePrice ?? 0, bought: bought?.base === true, clears: bought?.clears === true, finish, flux, runes, quality: qualityMade });
  const split = rows.length > 1;
  const baseWords = split && (bought?.base || (!owned && basePrice)) ? null : bought?.base ? t('total.bought', { cost: money(basePrice ?? 0, rates) }) : owned ? t(tossesHeld(stages) ? 'total.setAside' : 'total.owned')
    // The craft without its first base too: what the craft library's cards and a shared link's preview give.
    : basePrice ? t('total.base', { cost: money(basePrice, rates), craft: money(total, rates) }) : t(basePrice === 0 ? 'total.freeBase' : 'total.noBase');

  return (
    <section className="s-card s-total s-headline">
      <div>
        <p className="s-headline-label">{t(held ? 'total.labelSoFar' : 'total.label')}</p>
        <p className="s-headline-cost">{noPrice && whole.cost === 0 && !paid ? t('total.noPrice') : rich(t(anyFloor ? 'cost.atLeast' : anyCeiling ? 'cost.atMost' : 'cost.about'), { cost: <b>{money(paid ? paid.total : whole.cost, rates)}</b> })}</p>
        {got && paid ? (
          <p className="s-muted">{t(paid.many ? 'buy.boughtMany' : 'buy.bought', { n: paid.many ?? 1, price: money(got.bought.price, rates), rest: money(paid.rest, rates), whole: money(whole.cost, rates) })}{' '}
            <button type="button" className="sc-link" onClick={got.undo}>{t('buy.undo')}</button></p>
        ) : <p className="s-muted">{t(anyFloor ? 'total.floor' : anyCeiling ? (swapped ? 'zw.ceiling' : recosted ? 'total.recosted' : 'total.ceiling') : 'total.avg')} {baseWords}{split ? null : <>{quality > 0 && <> {t('total.quality', { cost: money(quality, rates) })}</>}{flux > 0 && <> {t('total.finish', { cost: money(flux, rates) })}</>}{runes && <> {t(runes.many ? 'total.runesEach' : 'total.runes', { rune: runes.names, cost: money(runes.cost, rates) })}</>}</>}</p>}
        {split && <CostRows rows={rows} total={money(whole.cost, rates)} />}
        {qualityHigh && !held && <p className="s-muted s-quality-high" role="note">{t('total.qualityHigh')}</p>}
        {bought && <p className="s-muted">{t(bought.white ? 'total.boughtShare' : 'total.otherShare')}{bought.onBack && <> <button type="button" className="sc-link" onClick={bought.onBack}>{t(bought.white ? 'fb.back' : 'fm.back')}</button></>}</p>}
        {hint}
        {costs && !got && (
          <p className="s-budget">
            {budget !== undefined && budget > 0 && <>{rich(t('total.within'), { budget: <b>{money(budget, rates)}</b>, odds: <b>{inTen(chanceWithin(costs, budget), T)}</b> })} </>}
            {rich(t('total.sure'), { cost: <b>{money(budgetFor(costs, 0.9), rates)}</b> })}
            <span className="s-fine"> {t('total.rough')}</span>
          </p>
        )}
        {held && <p className="s-held-note">{t('total.soFar')}</p>}
        {held?.bar}
        {stoppedEarly && <p className="s-held-note">{t('total.stopped')}</p>}
        {!held && <BuyOffers />}
      </div>
      <div className="s-total-actions">
        {held && <button className="s-primary s-start" disabled>{t('total.startWait')}</button>}
        {held && <button className="s-secondary s-held-stop" onClick={held.onStop}>{t('held.stop')}</button>}
        {!held && exact && onStart && <button className="s-primary s-start" data-tour="start-crafting" onClick={got ? got.go : onStart}>{t('total.start')}</button>}
        {!held && exact && onStart && <p className="s-fine s-start-hint">{t('tour.follow.body')}</p>}
        {!held && compare && <button type="button" className="s-secondary fm-jump" onClick={compare}>{t('fm.open')}</button>}
        {share && <div className="s-share">{share}</div>}
      </div>
    </section>
  );
}

/** Where the answer came from, said so the shared cache is seen to pay off (and to be worth helping). */
function SourceNote({ source }: { source: { cached: number; here: number } }) {
  const { t } = useI18n();
  const { cached, here } = source;
  if (cached > 0 && here === 0) {
    return <p className="s-fine s-also">{t('source.cached')}</p>;
  }
  if (here > 0) {
    return <p className="s-fine s-also">{t('source.here')}</p>;
  }
  return null;
}

/** One unit for every cost on the results, set from the craft's total: divine once it costs one. */
let inDivine = false;
function setResultUnit(totalExalts: number, rates: Rates): void {
  inDivine = !!rates.divine && totalExalts >= rates.divine;
}

/** Costs as a player reads them, all in the results' one unit. */
function money(exalts: number, rates: Rates): string {
  return moneyWords(exalts, rates, inDivine);
}

/** A pseudo target's number, typed freely and kept when it's a whole number. */
function PseudoMin({ min, onChange }: { min: number; onChange: (n: number) => void }) {
  const { t } = useI18n();
  const [text, setText] = useState(String(min));
  const commit = (): void => {
    const n = parseInt(text, 10);
    if (Number.isFinite(n) && n > 0) onChange(n); else setText(String(min));
  };
  return (
    <input className="s-pseudo-min" type="text" inputMode="numeric" aria-label={t('pseudo.aria')} value={text}
      onChange={(e) => setText(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))}
      onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} />
  );
}

/** The flow between panels: points right on wide screens, down when they stack. */
/** One of the examples, at random: "Try an example". */
function anyExample(): Example {
  return EXAMPLES[Math.floor(Math.random() * EXAMPLES.length)]!;
}

function Arrow() {
  return (
    <div className="s-arrow" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 12h15M13 6l6 6-6 6" />
      </svg>
    </div>
  );
}

/** How many prefixes and suffixes the item in this step can hold (runes can raise them). */
function limitsFor(stage: StageResult): { prefixes: number; suffixes: number } {
  const runes = stage.spec.req.runes ?? [];
  return { prefixes: 3, suffixes: runes.includes('serles-triumph') ? 4 : 3 };
}
