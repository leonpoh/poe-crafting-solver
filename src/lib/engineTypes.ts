// UI-shaped types for the browser facade (src/lib/engine.ts). Kept in their own module so the facade
// and its presentation/mapping helpers (engineMap.ts) share one vocabulary without a circular import.

import type { CurrencyTier, ItemLimits } from '../../packages/engine/src/types.ts';
import type { PlanStep } from '../../packages/engine/src/plan.ts';
import type { RouteTable } from '../../packages/optimizer/src/markovRoute.ts';

export interface EngineBase {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  /** What this base can hold (`limitsOf`): absent means the game's default three and three. Read through
   *  `pickerLimits`, never on its own, so a socketed rune is counted too. */
  readonly limits?: ItemLimits;
}

/** One selectable tier of a mod, presented best-first (`display` 1 = T1 = best). */
export interface EngineTier {
  /** 1-based, 1 = best (T1). Equal to `tierCount` for the worst tier (⇒ "any tier"). */
  readonly display: number;
  readonly name: string;
  readonly ilvl: number;
  readonly label: string;
  /** The first roll range as "min–max" (e.g. "165–179"), a bare "5" when fixed, "" when value-less. */
  readonly range: string;
  /**
   * One formatted value per `#` in the mod's text, in order — 153 mods carry two or three.
   *
   * Kept beside `range` rather than replacing it because they answer different questions: `range` is a
   * compact suffix for a tier LABEL, these are what the sentence reads with the numbers filled in.
   */
  readonly values: readonly string[];
  /** The mod's words at this tier, where they are not the mod's own: a roll below zero that the game prints "slower" on a
   *  mod whose other tier is "faster" (`textFor`, signWords.ts). */
  readonly text?: string;
}

export interface EngineMod {
  readonly id: string;
  readonly text: string;
  readonly type: 'prefix' | 'suffix';
  /** Primary family-exclusion group — an item may hold at most one mod per family. */
  readonly family: string;
  /** All exclusion groups, when the mod spans more than one (a desecrated "+Str +Int" blocks both).
   * Absent for the ordinary single-family case; use `modFamilies()` rather than reading it directly. */
  readonly families?: readonly string[];
  /** 'normal' = rollable with currency; 'essence' = obtainable only by a regular essence (tiers = levels);
   * 'perfect' = a perfect-essence mod (added on a Rare by a Perfect Essence, which removes one random mod);
   * 'desecrated' = a mod from the base's desecrated pool — occupies a slot/family and is the sole
   * target an Omen of Light annul can remove for certain. */
  /**
   * Where the mod can come from. `'alloy'` is a Perfect Essence by MECHANIC — the engine's own source
   * stays `perfect_essence` and every planner treats the two identically — and a different currency by
   * NAME and PRICE, which is all this distinction is for.
   */
  readonly source: 'normal' | 'essence' | 'perfect' | 'alloy' | 'desecrated' | 'rune' | 'bloodforged';
  /**
   * The rune that offers it, when `source` is `'rune'` — its id in `packages/engine/src/runes.ts`.
   *
   * The engine's own source for these stays `'normal'`, because once the rune is socketed an Exalt
   * rolls them like anything else. This is the UI half of that split, as `'alloy'` is for a currency
   * whose mechanic is likewise unchanged: it exists so a picker can name where the modifier came from
   * and offer it only while its rune is ticked.
   */
  readonly rune?: string;
  /**
   * `'altered'`: this desecrated mod comes only from an ALTERED COLLARBONE (the Breach Genesis Tree mods,
   * `pools.altered`). Planned with that bone alone, at an assumed weight (`apply_altered.mjs`).
   */
  readonly bone?: 'altered';
  /**
   * A BLOODFORGED mod (`source: 'bloodforged'`): the Bloodvial(s) whose reforge makes it, by name ("Bloodvial of
   * Komaki"). Planned with that vial alone, each of its mods as likely as the next (assumed; apply_bloodforged.mjs).
   */
  readonly blood?: string;
  /** Tiers best-first (T1 … Tn); for essence mods these are the Greater→Lesser essence levels. */
  readonly tiers: readonly EngineTier[];
}

/** Where the cost numbers come from, so the UI can say how firm they are. Every "expected cost" the
 *  app shows is the probability math multiplied by this sheet — if the sheet is estimated, the costs
 *  are estimates too, however exact the probabilities are. */
export interface EnginePriceBasis {
  /** True when the sheet is hand-authored guesswork rather than observed market data. */
  readonly estimated: boolean;
  /** ISO date the sheet was last touched, if known. */
  readonly asOf?: string;
  readonly patch?: string;
  /** Exalt-equivalents, normally. */
  readonly unit?: string;
  /** Which parts are estimated, when the sheet is part-observed and part-guessed. */
  readonly caveat?: string;
  /** The league these prices are from — what a trade search has to be pointed at to mean anything. */
  readonly league?: string;
  /** Exalts per Chaos / per Divine, so the UI can show a huge cost in a unit a player can picture
   *  instead of a wall of digits. See `src/lib/currency.ts`. */
  readonly rates?: { readonly chaos?: number; readonly divine?: number };
}

/** Every exclusion group a UI mod belongs to — the single accessor the UI should use, so a
 * multi-family mod (a desecrated "+Str +Int") blocks and is blocked by all of its groups, not just
 * the primary one. Tolerates undefined so callers can pass a Map lookup straight in. */
export function modFamilies(
  mod: { family: string; families?: readonly string[] } | undefined,
): readonly string[] {
  if (!mod) return [];
  // The UI's mirror of `familiesOf` (pool.ts): the same groups whether a modifier was rolled or crafted.
  return mod.families && mod.families.length > 0 ? mod.families : mod.family ? [mod.family] : [];
}

/**
 * Can currency roll this modifier onto an item?
 *
 * `'rune'` counts, and that is the whole reason this exists rather than `source === 'normal'` written
 * out at each site. A rune-pool modifier is ordinary once its rune is socketed — the engine's own
 * source for it IS `normal`, and every planner already treats it that way — so a picker testing for
 * `'normal'` alone would offer a solve the engine is perfectly willing to run, and hide the modifiers
 * the player ticked the rune to get.
 *
 * Deliberately NOT used by the fracture checkbox: claiming you can buy a base with a rune-pool
 * modifier already carved on it is untraced, so that stays the narrower `'normal'`.
 */
export const isRollable = (source: EngineMod['source'] | undefined): boolean =>
  source === 'normal' || source === 'rune';

export interface EngineBaseMods {
  readonly prefixes: readonly EngineMod[];
  readonly suffixes: readonly EngineMod[];
}

/** A desired mod for the optimizer: which mod, and what tier (1-based from best). For an essence-only
 * mod the tier is the essence level (Greater = best); essence-ness is inherent to the mod, not a flag. */
export interface TargetInput {
  readonly modId: string;
  /** 1-based from best; `tierCount` = worst = "any tier". */
  readonly tierDisplay: number;
  /**
   * Which SLOT of the finished item this mod fills. Targets sharing a slot are ALTERNATIVES — any one
   * of them satisfies it — so a target may name more candidates than the six mods an item holds.
   *
   * Absent means a slot of its own, which is what every target meant before slots existed. Tiers stay
   * per candidate: `T1 Extra Cold or T3 Extra Lightning` is a legal slot.
   */
  readonly slot?: number;
  /** How many of this slot's mods the item needs ("any 2 of these 3"). Absent means one. */
  readonly need?: number;
  /**
   * The other mod of this group this one is a copy of (a rolled mod's Essence twin): the two count as one of the mods the
   * group needs. Set only where the group needs more than one (essenceTwins.ts `withTwins`), so no other request changed.
   */
  readonly copyOf?: string;
  /**
   * One of the mods left okay in "Anything except mods I don't want": the solve counts how many of them the item holds
   * instead of keeping track of each (okayMods.ts), and its cost is then an estimate.
   */
  readonly okay?: true;
}

export interface EngineStep {
  readonly n: number;
  readonly currency: PlanStep['currency'];
  readonly orb?: CurrencyTier;
  readonly label: string;
  readonly target: string;
  readonly prob: number;
}

export interface EnginePlan {
  readonly probability: number;
  readonly expected: number;
  readonly perAttempt: number;
  readonly expectedAttempts: number;
  readonly steps: readonly EngineStep[];
}

export interface EngineResult {
  readonly frontier: readonly EnginePlan[];
  readonly plansEvaluated: number;
  /** True when a search cap stopped the planner early — the UI must offer more Search effort. */
  readonly truncated?: boolean;
  /**
   * Why there is no frontier, when the planner DECLINED rather than searched and found nothing.
   *
   * The two are different answers and must not render alike: "nothing this search tried worked" sends
   * the reader off adjusting a tier, which is useless advice when the planner refused the craft's shape
   * outright (a lone essence-only target, say). `runSolve`'s `frontierOrReason` carries the planner's
   * own sentence here, and `FrontierView` prefers it over its generic hint.
   */
  readonly reason?: string;
  /** True when a shown number depends on an ASSUMED spawn weight. The UI must say so — see
   *  PriceBasisNote's `exactOdds`. */
  readonly assumedOdds: boolean;
  /** WHICH assumption, so the note can name it. Naming the wrong one is its own false claim: a craft
   *  with a pool rune socketed and no Desecration in it was still told it "uses a Desecration". */
  readonly assumedFrom?: 'desecration' | 'rune-pool' | 'both';
}

/** A modifier currently sitting on an item the user already holds. */
export interface ItemModInput {
  readonly modId: string;
  /** 1-based from best (matches the picker); only affects which tier ilvl is recorded. */
  readonly tierDisplay: number;
  /** Fractured: locked on the item — never removed, and out of the random-removal pool. */
  readonly fractured?: boolean;
  /**
   * This mod was placed by a Desecration.
   *
   * An item carries at most one, and while it does the Well of Souls will not touch the item again —
   * so removing it is what frees the item to be desecrated. The flag belongs to the MOD, not to the
   * pool it came from, so a bone that placed an ORDINARY mod marks it the same way; that mod is then
   * indistinguishable from an exalted one, which is why the player has to tell us. A desecrated-pool
   * mod is treated as flagged regardless.
   */
  readonly desecrated?: boolean;
  /**
   * A liquid emotion placed this mod on a jewel. A jewel holds one such crafted mod at a time, so no emotion can be
   * used while it is on. A mod only an emotion adds is read so regardless; on any other base this says nothing.
   */
  readonly crafted?: boolean;
}

/**
 * An item to craft from: a base carrying these prefixes/suffixes.
 *
 * `normal` is a bare white base with no mods. The Item tab never offers it — you do not "already own"
 * a white item in any interesting sense — but the Lab's from-scratch craft is exactly that, and it
 * needs the same shape to reach the true-cost model.
 */
export interface ExistingItem {
  readonly baseId: string;
  readonly level: number;
  readonly rarity: 'normal' | 'magic' | 'rare';
  readonly prefixes: readonly ItemModInput[];
  readonly suffixes: readonly ItemModInput[];
  /**
   * Runes socketed in it, by their poe.ninja id (`packages/engine/src/runes.ts`).
   *
   * They change what the item may HOLD — Astrid's Creativity a second crafted modifier, Serle's
   * Triumph a fourth suffix — so every planner has to see them. `buildItemState` applies them once.
   */
  readonly runes?: readonly string[];
}

/** Opts for a from-white call, which has no item to carry its runes. */
export interface RuneChoice {
  readonly runes?: readonly string[];
}

/**
 * What an "I already have this item" import hands the Item tab.
 *
 * `ExistingItem` with the tab's own narrower rarity — the tab offers Rare and Magic, and a white item
 * is not something anyone pastes — and with mutable lists, which is what the tab's setters take. It
 * exists so the paste box and the streamer picker fill the tab through ONE contract rather than two
 * inline prop types that could drift apart.
 */
export interface ImportedItem {
  readonly baseId: string;
  readonly level: number;
  readonly rarity: 'magic' | 'rare';
  readonly prefixes: ItemModInput[];
  readonly suffixes: ItemModInput[];
  /** Runes socketed in the item this was read from, as `ExistingItem.runes`. An imported item that
   *  dropped them would claim to hold less than it does — four suffixes would become illegal. */
  readonly runes?: readonly string[];
}

/**
 * Something to craft TOWARD: a base, its item level, and the targets. A target list rather than an
 * item, because a slot may name alternatives — "Extra Cold or Extra Lightning", whichever lands — and no
 * item can hold a disjunction. What the Lab and the Item tab's plan both take as a goal.
 */
export interface CraftGoal {
  readonly baseId: string;
  readonly level: number;
  readonly targets: readonly TargetInput[];
  /**
   * Runes the craft is planned WITH, when the goal came from a real item that has them socketed.
   *
   * Part of the goal rather than of the item because they change what the finished item may hold: aim
   * at four suffixes without naming the Serle's Triumph that allows them and every planner refuses a
   * craft the streamer has already done.
   */
  readonly runes?: readonly string[];
}

/** One currency's outcome on the current item: the exact per-use probability, plus feasibility. */
export interface CurrencyAction {
  readonly currency: PlanStep['currency'];
  readonly label: string;
  /** Human description of the outcome, e.g. "removes X, adds Y" or "adds Y to an open suffix". */
  readonly detail: string;
  /** Exact probability that ONE use produces this outcome (0 if the action can't apply here). */
  readonly prob: number;
  /** Price of a single orb, in exalt-equivalents (informational — not a total budget). Absent when the
   *  sheet does not price the orb or an omen it spends: shown with no price, never as 0. */
  readonly cost?: number;
  readonly feasible: boolean;
  /** Why the action can't apply (only when infeasible). */
  readonly reason?: string;
}

/** A desired mod for the alternatives search: pinned mods are never relaxed, swapped or dropped. */
export interface AltTargetInput extends TargetInput {
  readonly pinned?: boolean;
}

/** What became of one desired slot in an alternative (slot order matches your target). */
export interface EngineSlot {
  readonly kind: 'kept' | 'swapped' | 'dropped';
  /** The mod you'd end up with (for a drop, the mod you'd lose). */
  readonly text: string;
  /** What you originally asked for — set only when this slot changed. */
  readonly fromText?: string;
  /** 1-based from best; absent for a dropped slot. */
  readonly tierDisplay?: number;
  /** Compact tier label, e.g. "T2 · 125–149" or "T8 · any". */
  readonly tierLabel?: string;
}

export interface EngineAlternative {
  readonly slots: readonly EngineSlot[];
  /** True for the row that is exactly your target — no relaxation at all. */
  readonly isTarget: boolean;
  readonly dropped: number;
  readonly swapped: number;
  /** Mean fraction of the asked-for stat value still guaranteed, [0,1]. */
  readonly valueRetained: number;
  /** P(you finish inside the budget), conservative. Exact unless `exact` is false. */
  readonly inBudget: number;
  /** Upper bound — the true chance is in [inBudget, inBudgetMax]. */
  readonly inBudgetMax: number;
  /** False when the prices weren't commensurable, so the odds are a bracket, not a point. */
  readonly exact: boolean;
  /** The best way to spend the budget on THIS item. */
  readonly plan: EnginePlan;
}

export interface EngineAlternatives {
  /** Closest-first; the odds strictly rise down the list. */
  readonly rows: readonly EngineAlternative[];
  readonly nodesEvaluated: number;
  /** The node cap stopped the search early — farther alternatives may be missing. */
  readonly truncated: boolean;
}

// ── From-item MDP (true expected cost + optimal-policy graph) ──────────────────

/** One state (square) in the optimal-policy graph for a from-item craft. */
/**
 * One POSITION of a policy state, named for a reader.
 *
 * `text` is what it always was — the modifier, or several joined with "or" when same-family
 * alternatives merged into one position. The other two are what turn a comma-separated run-on into
 * something scannable: which side of the item it sits on, and the tier it was asked at.
 *
 * `tier` is the tier the TARGET named, not a roll the state records — a present position means "at
 * that tier or better", and the state deliberately does not remember which. Absent when the caller
 * gave no target list, and absent for a merged position whose members were asked at different tiers
 * (the case `mixedTierAlternatives` warns about), where one number would speak for two asks.
 */
export interface PolicyMod {
  /**
   * Which of the solver's mods this is: two items hold the same mod where it is the same, however alike two others read (`itemMoves.ts`).
   * Absent only in a plan saved before 2026-12-31.
   */
  readonly id?: string;
  readonly text: string;
  readonly type: 'prefix' | 'suffix';
  /** 1 = best. See above for when it is absent. */
  readonly tier?: number;
  /**
   * The position is a crafted mod (an essence's, or a Perfect Essence's). It prints the same words as
   * the rolled mod of its family: this tells the two lines apart.
   */
  readonly essence?: true;
  /** Any of the mods left okay in "Anything except mods I don't want" (okayMods.ts): no one mod, so no tier. */
  readonly okay?: true;
  /** A resistance the plan's Flux could turn, past the one that counts: junk to the player, drawn by name (engineMap.ts `pastTheOne`). */
  readonly extra?: true;
}

export interface EnginePolicyNode {
  readonly key: string;
  /** Target positions present (at ≥ their wanted tier) in this state. */
  readonly present: readonly PolicyMod[];
  /** Target positions whose family another roll holds — the mod below its wanted tier, or a DIFFERENT mod
   *  of the same family on the same side (markovSiblings.ts). Either way: annul before re-adding. */
  readonly blocked: readonly PolicyMod[];
  /** Mods nobody asked for that hold a target's family from the other side, or two targets' at once
   *  (markovSiblings.ts). Junk that also blocks. Absent when there are none. */
  readonly obstacles?: readonly PolicyMod[];
  readonly junkPrefixes: number;
  readonly junkSuffixes: number;
  /** Set on a jewel holding Potent Liquid Contempt's crafted mod: the side the mod SITS on (the prefix
   *  "+1 Suffix Modifier allowed" or the suffix "+1 Prefix Modifier allowed"). */
  readonly allowedMod?: 'prefix' | 'suffix';
  /** A jewel holding the crafted mod Potent Liquid Ferocity added that nobody asked for: its side. */
  readonly craftedJunk?: 'prefix' | 'suffix';
  /** The wanted mod that is on the item as the crafted mod a liquid emotion added. */
  readonly craftedTarget?: PolicyMod;
  /** The item's rarity in this state — a from-white craft climbs Normal → Magic → Rare, and a 2-mod
   *  Magic item must not render as the 2-mod Rare item it is not. */
  readonly rarity: 'normal' | 'magic' | 'rare';
  /** The item holds a Mark of the Abyssal Lord (Essence of the Abyss), which the next Desecration replaces. Its
   *  side is not tracked (the bone's side is free either way), so the junk counts leave it out. */
  readonly abyssMark?: true;
  /** Set when the mod a Desecration placed is JUNK, naming the side it sits on. It blocks
   *  re-desecrating until it's removed. */
  readonly desecratedJunk?: 'prefix' | 'suffix';
  /** Set when the mod a Desecration placed is one of your TARGETS — its text. Blocks re-desecrating
   *  just the same, which is why keeping it can cost more than it looks. */
  readonly desecratedTarget?: string;
  /** Its side, where the item also holds a mod with the same words on the other one ("increased Rarity of Items found"). */
  readonly desecratedSide?: 'prefix' | 'suffix';
  /** A Fracturing Orb locked one of the junk mods on this side. */
  readonly fracturedJunk?: 'prefix' | 'suffix';
  /** A Fracturing Orb locked this mod (its text). */
  readonly fracturedTarget?: string;
  /** Its side, as `desecratedSide`. */
  readonly fracturedSide?: 'prefix' | 'suffix';
  /** The lock is on the mod an Essence made: the item may hold a rolled one with the same words. */
  readonly fracturedMade?: true;
  /** The `PolicyMod.id` of the mod a Desecration placed, and of each locked one, where the plan knows them. */
  readonly boneId?: string;
  readonly lockedIds?: readonly string[];
  /** Several Forgemarks reforged together fractured these wanted mods too (their texts). */
  readonly fracturedAlso?: readonly string[];
  /** On a plan that plays the Omen of Whittling: where the junk sits against the level lines, the distinct
   *  levels the wanted mods accept (`PolicyNode.lowJunk`). `under`: each line with junk just under it. */
  readonly lowJunk?: {
    readonly prefixes: number; readonly suffixes: number; readonly below: number;
    readonly under: readonly { readonly level: number; readonly prefixes: number; readonly suffixes: number }[];
    readonly lines: readonly number[];
  };
  readonly isStart: boolean;
  readonly isGoal: boolean;
  /** The white base a route from a BOUGHT item ends at when the policy starts over — drawn, never
   *  walked, because what follows is the from-scratch plan. Only on a Lab route from a starting item. */
  readonly isRestart?: true;
  /** Steps-to-goal ranking (0 = goal); used to lay the graph out left→right. */
  readonly depth: number;
  /**
   * How much this state matters to a run that SUCCEEDS — expected visits per successful attempt.
   *
   * This is what decides which states the graph draws, and the obvious metric is the wrong one. Plain
   * visit frequency ranks the FAILURES first: on a craft with a free base ~98% of states choose
   * "start over", so they are entered constantly while every one of them shows the same action and
   * the same cost (they all share V(start)). A real 6-target T2 craft drew ten boxes at 90% coverage
   * and nine read "Start over with a new base · 2,132 div" — statistically faithful and useless. The
   * spine a player needs sat below 99%.
   *
   * So it is weighted by the probability of reaching the goal from here. A state whose best move is
   * to restart has no route onward and drops out; what is left is the path the craft actually takes.
   * Restart edges are still DRAWN from the states that survive — they are the back-arrows, and how
   * often a step throws you back is precisely what the reader needs to see.
   *
   * Expected VISITS, not a probability: one attempt can pass through the same state twice, so this
   * can exceed 1. Ranking, not odds.
   */
  readonly visitRate: number;
  /** Minimum expected cost (exalt-equivalents) to reach the target from here. */
  readonly expectedCost: number;
  /** Human label of the optimal currency here (absent at the goal), e.g. "Annul (Sinistral)". */
  readonly action?: string;
  /** What playing `action` once costs on average (exalt-equivalents) — the omen's expected spend included. */
  readonly actionCost?: number;
  /**
   * The move is a Desecration: it OFFERS three modifiers and the player keeps one. Its edges are the odds
   * of what is KEPT, following the plan's rule — keep the one that is cheapest to finish from.
   */
  readonly keepsOne?: true;
  /**
   * With an Omen of Abyssal Echoes: throw the offer back when even its best costs more than this to
   * finish from (exalt-equivalents). Absent where the plan never rerolls.
   */
  readonly rerollAbove?: number;
  /** …and for three suffixes, where `rerollAbove` is for three prefixes: the bone settles the side, and a reroll stays on it. */
  readonly rerollSuffix?: number;
  /**
   * The move goes behind Hinekora's Lock (`action` ends "+ Hinekora's Lock"): the player sees what the orb would
   * do first, uses it only when the result is one of `lockUses` (state keys), and otherwise leaves the orb and
   * plays `lockElse` (a move label) on the item as it is.
   */
  readonly lockElse?: string;
  readonly lockUses?: readonly string[];
  /** The cheapest move of another kind here, and what finishing costs on average if it is played once and
   *  the plan followed after (≥ `expectedCost`). What a card's "why this move" compares against. Absent on a
   *  plan saved before it existed. */
  readonly nextBest?: { readonly action: string; readonly expectedCost: number };
}

/** One policy transition (arrow). `regress` marks a brick — the outcome that sends you backward. */
export interface EnginePolicyEdge {
  readonly from: string;
  readonly to: string;
  readonly action: string;
  readonly prob: number;
  readonly regress: boolean;
  /**
   * On an edge into the goal, when a finished item it stands for holds junk: each such item's junk per
   * side and its odds, likeliest first (`PolicyEdge.finishes`). The goal box is the clean one.
   */
  readonly finishes?: readonly { readonly junkPrefixes: number; readonly junkSuffixes: number; readonly prob: number }[];
  /** On an edge into the goal: the wanted mods that landed and came off in each way it finishes, likeliest first (`PolicyEdge.ends`). */
  readonly ends?: readonly { readonly landed: readonly string[]; readonly gone: readonly string[]; readonly prob: number }[];
}

/** One candidate starting item: target modifiers already on it, and what finishing then costs. */
export interface EngineHolding {
  /** Target-mod texts already on the item, one per filled slot; interchangeable alternatives read
   *  "Cold or Lightning". */
  readonly present: readonly string[];
  /** The same slots as modifier ids — each slot the alternatives any one of which fills it — for a trade search. */
  readonly positions: readonly (readonly string[])[];
  readonly cost: number;
  /** A Magic and a Rare holding the same mods finish differently — only the Magic one can Regal. */
  readonly rarity: 'magic' | 'rare';
  /** The solver's state for this item, so the Lab can draw the route from it. */
  readonly key: string;
}

export interface EngineMarkovResult {
  /** False when the MDP doesn't model this target (e.g. a perfect-essence/desecrate mod) — use the frontier. */
  readonly applicable: boolean;
  /** False when a target can't roll at this item level (cost ∞). */
  readonly feasible: boolean;
  readonly reason?: string;
  /** Set when there is no number because the solve ran out of clock or sweeps — the one failure a
   *  higher Search effort can fix. See MarkovResult.stoppedEarly. */
  readonly stoppedEarly?: true;
  /** The cost is the best plan WITHOUT Desecration's, given because the solve with it ran out: a ceiling
   *  (`bound: 'upper'`), since bones can only make the craft cheaper. See MarkovResult.withoutBones. */
  readonly withoutBones?: true;
  /** A finished plan from another day's prices, costed again at today's (checkAnswer.ts `recostAnswer`): its cost is a
   *  ceiling (`bound: 'upper'`), as a cheaper plan may exist now, but the plan is whole and nothing stopped early. */
  readonly recosted?: true;
  /** The tier each modifier of the plan is at, by its words: on a plan whose graph is packed (leanPlan.ts), so a route
   *  drawn from another item (`mapRoute`) is labelled without reading the graph. */
  readonly tiers?: readonly (readonly [string, number])[];
  /** True expected cost under the optimal policy. */
  readonly expectedCost: number;
  /** False when value iteration hit its sweep cap instead of converging — then `expectedCost` is a
   *  bound rather than an answer, and `bound` says which one. See MarkovResult.converged. */
  readonly converged: boolean;
  /** Which side of the truth `expectedCost` falls on: render "x", "≥ x" or "≤ x" from THIS, never
   *  from `converged` alone — a from-item solve truncates upward and a from-white solve downward, so
   *  assuming either direction prints a confidently wrong figure. See MarkovResult.bound. */
  readonly bound: 'exact' | 'lower' | 'upper';
  /** True when a shown number depends on an ASSUMED spawn weight. The UI must say so — see
   *  PriceBasisNote's `exactOdds`. */
  readonly assumedOdds: boolean;
  /** WHICH assumption, so the note can name it rather than guessing — see `EngineResult`. */
  readonly assumedFrom?: 'desecration' | 'rune-pool' | 'both';
  /**
   * What the same craft would cost from a BARE item of this rarity — none of the targets, no junk.
   *
   * The zero point `expectedCost` is progress against, and it is free: the solver already computes a
   * value for every state and this is one of them. It exists because "how many of my targets are
   * already on" is a bad proxy for how far along you are — holding four of six measured at 4.4% of
   * the cost, not 67% (docs/validation.md, 2026-09-03).
   *
   * `expectedCost` can EXCEED it — measured, not assumed: a Wand holding three junk mods and none of
   * the targets came out 489 ex WORSE than an empty base. Any UI must handle that sign. Absent when
   * the start is already the target, or unreachable.
   */
  readonly bareCost?: number;
  /**
   * The plan plays the Omen of Whittling. Where the planner cannot tell which mod is the lowest-level one,
   * it assumes the omen takes a wanted mod, so this cost may run a little high — the card says so.
   */
  readonly whittled?: true;
  /**
   * The craft was too big for the planner to track each off-tier mod's level, so it never plans a
   * Whittled Chaos while one is on the item: a cheaper plan may exist, and the card says so.
   */
  readonly offTierUntracked?: true;
  /**
   * The craft was too big to weigh the Omen of Whittling and the Fracturing Orb together: this plan is exact
   * without them, or the greedy search's (`gatedSearch`), but a cheaper plan may exist, and the card says so.
   */
  readonly gatedTooBig?: true;
  /** With `gatedTooBig`: the plan was found by the greedy search around the plan without the moves. */
  readonly gatedSearch?: true;
  /**
   * Too big to weigh the Omen of Whittling before the Fracturing Orb: the plan weighs both, but whittles only
   * after the fracture. Exact for that plan; a cheaper one may exist, and the card says so.
   */
  readonly whittledAfterFracture?: true;
  /** The plan may finish a wanted resistance with a Flux (flux.ts): which, at what price, and what it makes. */
  readonly flux?: { readonly name: string; readonly key: string; readonly price: number; readonly wanted: string; readonly members: readonly string[]; readonly estimate: boolean; /** The held item's Essence copies of `wanted`: the resistance asked for, already made. */ readonly kept?: readonly string[] };
  /** With no `flux`: the resistances one could have turned, which the plan tells apart though it never finishes on one. */
  readonly fluxSpare?: { readonly wanted: string; readonly members: readonly string[] };
  /** No state of the plan drawn needs a Flux: the resistances one could turn are named as junk (engineMap.ts `idleAsJunk`). */
  readonly fluxIdle?: true;
  /** The plan never carries on when the Fracturing Orb locks an unwanted mod, though a spare slot could keep it. */
  readonly junkLockRestarts?: true;
  /**
   * A held item priced in the plan from a new white base, read from the held item's state: cheaper than working
   * on the item alone, because the plan sets it aside for a new base where that pays (`SolveRequest.orFresh`).
   */
  readonly freshFallback?: true;
  /** …and its first move sets the item aside: nothing is played on it (heldInFresh.ts), so a craft begins on the new base. */
  readonly setAside?: true;
  /**
   * Every clean item the craft could START from, priced — "which of these should I already have?"
   *
   * Free: value iteration solves the whole lattice and each of these is one cell of it, so this is a
   * table lookup rather than a solve per candidate. Same `bound` as `expectedCost`. Magic and Rare
   * rows; the empty Rare is one, and equals `bareCost` only when the craft starts Rare. Each assumes
   * NO junk in the other slots, so a real listing costs at least this to finish — see
   * `startingItem.ts`, which is the only thing that should read it.
   */
  readonly holdings?: readonly EngineHolding[];
  /**
   * What another white base costs, as this solve priced it — present exactly when starting over was a
   * move (a from-white Lab craft). Read from the RESULT, not from the Base cost field, which the
   * player can edit after solving.
   */
  readonly restartCost?: number;
  /**
   * The solved policy over the whole lattice, opaque to the UI: `routeFor` walks it to draw the route
   * from any starting item, and `stepFor` reads it one move at a time (Craft along), without solving
   * again. Every exact solve carries it, and so does a ceiling without bones (`withoutBones`): the table of
   * the plan it names, which is exact in its own model and playable in the craft's.
   */
  readonly routes?: RouteTable;
  /** On a ceiling with no `routes`: the drawn plan's own table, read only for the item each result really leaves (realFinish.ts). */
  readonly drawnTable?: RouteTable;
  /**
   * The solved policy PLAYED on real items (markovReplay.ts), when the solve was asked to — what
   * following it really costs, and how often each watched modifier or combination turned up on the way.
   *
   * `seen[k]` lines up with the `watch` entries the request named, as a share of the crafts played:
   * `runs` is how many that was, which a caller showing the number has to weigh (a long craft plays
   * fewer). Absent when no replay was asked for, or when the route uses a move the replay declines to
   * approximate — `replayReason` then says which.
   */
  readonly replay?: {
    readonly runs: number;
    readonly seen: readonly number[];
    readonly meanCost: number;
    readonly stdErr: number;
    /** What one craft cost, 0th–100th percentile (101 values) — see `ReplayResult.costPercentiles`. */
    readonly costPercentiles: readonly number[];
    /** What selling priced sets on the way brought back, per craft — see `ReplayResult.sales`. */
    readonly sales?: { readonly revenue: number; readonly perEntry: readonly number[] };
    /** What following the plan spends, per craft on average, by currency (`restart` = a fresh base). */
    readonly movesPerCraft: Readonly<Record<string, number>>;
    /** The same, move by move as priced (strength and omens named): uses a craft and spend a craft. `rerolls`: of a Desecration's
     *  uses, how many spent their Omen of Abyssal Echoes; absent without one, and on a plan saved before 2026-12-30. */
    readonly spendByMove: readonly { readonly label: string; readonly count: number; readonly spent: number; readonly rerolls?: number }[];
    /** Of the items this step works on, the share that come as far as their first Exalt with the Omen of Catalysing Exaltation, by the
     *  catalyst and quality it uses: that quality's catalysts are in the move's cost (qualityPlan.ts `omenRaise`). */
    readonly raised?: readonly { readonly name: string; readonly quality: number; readonly share: number }[];
  };
  readonly replayReason?: string;
  readonly nodes: readonly EnginePolicyNode[];
  readonly edges: readonly EnginePolicyEdge[];
}
