// Data model — what the app READS out of data/patches/<patch>/{mods,base_items}.json.
// Probabilities are f64 in [0,1] internally; format % only at the UI edge.
//
// It used to say "mirrors ... exactly", and that was the problem: `mods.json` carries four fields no
// code has ever read (`group`, `field`, `categories`, `tiers[].stats`), and while the type declared
// them nothing could tell that from the outside. They stay in the FILE — it is the versioned record,
// `group`/`field` are the RePoE provenance `dataIntegrity.test.ts` checks the import against, and
// `stats` is the named route to cross-family similarity (see alternatives.ts). They are gone from
// this type, which is now the app's contract: `shipMods.ts` projects the file onto exactly these
// fields for the browser, so anything this type does not declare is not in the asset the app loads.
// Add a field here and you must add it there, or the build will ship data the type promises.

export type AffixType = 'prefix' | 'suffix';
export type ModSource = 'normal' | 'desecrated' | 'essence' | 'perfect_essence' | 'bloodforged';
export type Rarity = 'normal' | 'magic' | 'rare';

/** One tier of a modifier. `ilvl` is the item-level gate; `ranges` are [min,max] stat ranges. */
export interface Tier {
  readonly name: string;
  readonly ilvl: number;
  readonly weight: number;
  /** Read by `valueRatio` (alternatives.ts) to rank how much of the asked-for stat a relaxed tier
   * still guarantees — solver data, not decoration, despite also feeding the picker's labels. */
  readonly ranges: readonly (readonly number[])[];
  /**
   * Where the weight came from, when poe2db publishes only a placeholder 1 for this tier
   * (apply_weights.mjs): Craft of Exile's own weight, or — ASSUMED — the same tier on a sibling base, the
   * nearest real tier of this mod, or a default 1000. A plan aiming for a mod with an assumed tier is
   * labelled an estimate (`assumedTargets`, src/lib/engine.ts); a Craft of Exile weight is not.
   */
  readonly weightSource?: 'craftofexile' | 'previous-patch' | 'sibling' | 'other-weapon' | 'other-class' | 'neighbour-tier' | 'patch-notes' | 'default';
}

export interface Mod {
  readonly id: string;
  readonly source: ModSource;
  readonly type: AffixType;
  /** Primary family-exclusion group: an item may hold at most one mod per family. Also the key the
   * poe2db weight join uses and the label the UI shows — keep it stable. */
  readonly family: string;
  /** Present only when a mod spans MORE than one exclusion group (e.g. a desecrated "+Str +Int" sits
   * in both Strength and Intelligence). `families[0]` === `family`. Read it via `familiesOf(mod)` in
   * pool.ts rather than directly — that helper is what makes single- and multi-family mods uniform. */
  readonly families?: readonly string[];
  /** Desecration boss pools are selected by tag (`DES_BOSS_TAG`, probability.ts) — solver data. */
  readonly tags: readonly string[];
  /**
   * This mod comes from an ALLOY, a Runes of Aldur currency, rather than from a Perfect Essence.
   *
   * Present only on `source: 'perfect_essence'` mods, and it changes nothing the solver does — the two
   * share a mechanic (poe2db marks both `Removes: true`), which is why they share a source. It exists
   * so the UI can name the currency correctly: an Alloy is "Sovereign Alloy", not "Perfect Essence of
   * Sovereign Alloy", and it is priced from an entirely different poe.ninja feed.
   */
  readonly alloy?: boolean;
  /**
   * This modifier is unlocked by a socketed RUNE — the id of the one that offers it (`runes.ts`).
   *
   * Present only on mods from a `pools.rune` pool. Its `source` stays `'normal'`, and that is the
   * point: once the rune is in, an Exalt rolls it like any other modifier, so every planner must treat
   * it as ordinary. This marks it so the UI can say where it came from and offer it only while its
   * rune is chosen — exactly the split `alloy` makes for a currency whose mechanic is unchanged.
   */
  readonly rune?: string;
  /**
   * This modifier comes only from an ALTERED COLLARBONE ("Desecrates a Rare Amulet, Ring or Belt with a
   * chance for otherworldly modifiers", poe2db) — the Breach Genesis Tree mods, in `pools.altered`.
   * Present only there (`apply_altered.mjs`). Its `source` is `'desecrated'`, as it is a desecration's.
   */
  readonly bone?: 'altered';
  /**
   * A BLOODFORGED modifier: what a Bloodvial reforges a suffix into at the Reforging Bench (1.0), the faction
   * whose Bloodvial makes it ('komaki', 'eldra', 'rithva', 'sevira'; data/reforge/forgemarks.json; the first, for the
   * two amulet mods both Rithva's and Sevira's vials make: `pools.bloodforged` says which). Present only
   * on `source: 'bloodforged'` mods, in `pools.bloodforged` (`apply_bloodforged.mjs`): no orb rolls one.
   */
  readonly blood?: string;
  /**
   * Not a game mod: one of the equal stand-ins the "mods I don't want" solve puts in the pool for every mod left okay
   * (src/lib/okayMods.ts). Every tier of one is okay and its family is its own, so it is on the item or it isn't,
   * never "taken by a low roll". No shipped mod carries this.
   */
  readonly standIn?: true;
  /**
   * Not a game mod: the rolls of a mod left okay that are below its okay tier (src/lib/okayMods.ts). The mod's best
   * tier is among its stand-ins, so an orb's Minimum Modifier Level leaves this part out like any low roll (`floorFor`).
   */
  readonly lowPart?: true;
  readonly text: string | null;
  /** Ascending by ilvl: tiers[0] = lowest ilvl (worst), tiers[last] = highest ilvl (best). */
  readonly tiers: readonly Tier[];
}

export interface Pool {
  readonly prefixes: readonly string[];
  readonly suffixes: readonly string[];
}

/**
 * How many modifiers of each kind an item on this base can hold.
 *
 * The game's defaults are three a side and ONE crafted modifier — 0.5.0's "items can only have 1
 * crafted modifier at a time", where crafted covers Essences, Perfect Essences and Alloys alike.
 * A socketed rune raises one of them (Astrid's Creativity a crafted modifier, Serle's Triumph a
 * suffix), which is why this belongs to the item rather than to a constant in the engine.
 */
export interface ItemLimits {
  readonly prefixes: number;
  readonly suffixes: number;
  readonly crafted: number;
  /**
   * What each side holds while the item is MAGIC, where it is not one and one: a base (or Serle's Triumph) that changes
   * the number of modifiers allowed changes the Magic limit by the same amount, never below none. The game's glossary,
   * "Changes to Allowed Modifier Count" (client 1.0.1): "+1 Suffix Modifier Allowed" is 1 prefix and 2 suffixes when
   * Magic, "-1 Prefix Modifier allowed, -1 Suffix Modifier allowed" is none at all when Magic, 2 and 2 when Rare.
   * Absent: one and one, jewels and tablets included (their two a side when Rare is the class's own limit).
   */
  readonly magic?: SideCounts;
}

/** A number of prefixes and of suffixes. */
export interface SideCounts { readonly prefixes: number; readonly suffixes: number }

export interface ItemBase {
  readonly id: string;
  /** The picker's caption for this row. Not a lookup key — see `bases`. */
  readonly name: string;
  /**
   * The concrete base names this row covers, as printed on an item: "Knightly Mitts", "Gold Ring".
   *
   * Needed to read an item somebody pasted or that was fetched for them, where all you are given is
   * the base's own name and you have to work back to which row of the picker it belongs to. `name`
   * cannot do that job: for 40 of the 52 shipped bases it is just the id repeated ("Gloves_str"),
   * and where it is a real list it is comma-joined for display rather than structured.
   *
   * OPTIONAL because a synthetic base in a test legitimately has no real-world name. The shipped data
   * must carry it for every base, which `dataIntegrity.test.ts` asserts — the type says "may be
   * absent", the test says "never absent in what we publish".
   */
  readonly bases?: readonly string[];
  readonly category: string;
  readonly pools: {
    readonly normal: Pool;
    readonly desecrated: Pool;
    readonly essence: Pool;
    /**
     * What a socketed "Can roll … modifiers" rune adds, by rune id — Thrud's Might's Destruction pool,
     * Kolr's Hunt's Marksman pool, and the four others (`apply_runes.mjs`).
     *
     * A MAP of pools rather than a pool, because which one applies depends on what the player has
     * socketed, and a base can take more than one (Gloves take two). `withRunes` merges the chosen
     * ones into `normal`, so no planner ever reads this directly. Absent where no rune fits the base.
     */
    readonly rune?: Readonly<Record<string, Pool>>;
    /**
     * The Altered Collarbone's otherworldly modifiers (`apply_altered.mjs`). Only that bone's draw reads
     * this pool (`desecrationProbability`'s `altered`, the MDP's `altered` bone); its weights are ASSUMED,
     * as no source gives the chance. A pasted or profile item holding one is resolved through it too.
     * Absent on everything but amulets, rings, belts.
     */
    readonly altered?: Pool;
    /**
     * The Bloodforged suffixes a Bloodvial can reforge a suffix into, by faction (`apply_bloodforged.mjs`): only
     * the Bloodvial move reads it, drawing evenly (an assumption). Absent where no Bloodvial fits the base.
     */
    readonly bloodforged?: Readonly<Record<string, Pool>>;
  };
  /** Absent means the game's own limits — see `ItemLimits` and `limitsOf` (item.ts). */
  readonly limits?: ItemLimits;
  /**
   * Every modifier weight on this base is ASSUMED, not published (jewels: RePoE and poe2db list 1 for
   * all of them). Every plan on it is then qualified on screen, like a pool rune's (`usesAssumedPool`).
   */
  readonly assumedWeights?: true;
  /**
   * A ring the Breach Genesis Tree grew with its caster or minion nodes (`apply_genesis.mjs`): the plain
   * Rings row's names and pools plus the mods the tree's tag adds. It shares the Rings row's names, so a
   * pasted ring never resolves to it (`baseNameIndex`); the player picks it.
   */
  readonly genesis?: 'caster' | 'minion';
  /**
   * Liquid emotions on a jewel: modifier id → the emotion that adds it ("Liquid Paranoia"). An emotion
   * "Removes a random modifer and Augments a Rare Basic Jewel with a new guaranteed Crafted modifier" —
   * a Perfect Essence by mechanic, so the solver plays it as one, priced as the emotion.
   */
  readonly emotions?: Readonly<Record<string, string>>;
  /** The Potent Liquid Contempt that reshapes this jewel: the basic one, or the Ancient one on a Time-Lost jewel. */
  readonly contempt?: string;
  /**
   * Emotions in `emotions` that add ONE OF TWO mods — a prefix or a suffix, 50/50 between the sides with
   * room (Potent Liquid Ferocity) — rather than one for certain. Both mods are listed in `emotions`.
   */
  readonly pairedEmotions?: readonly string[];
}

/** A parsed, indexed data snapshot for one patch. The engine takes this — it never does I/O. */
export interface PatchData {
  readonly patch: string;
  readonly mods: ReadonlyMap<string, Mod>;
  readonly bases: ReadonlyMap<string, ItemBase>;
}

/** A modifier currently on an item, at a specific tier. */
export interface PlacedMod {
  readonly modId: string;
  readonly tierName: string;
  /** A fractured mod is locked on the item: it can never be removed and is excluded from the random-
   * removal pool of annul / chaos / essence (so those removal odds improve). Default false. */
  readonly fractured?: boolean;
  /**
   * This mod was placed by a Desecration.
   *
   * An item may carry one such mod, and while it does the Well of Souls will not touch the item again
   * — so removing or rerolling it is what frees the item to be desecrated. The flag belongs to the MOD,
   * not to the pool it came from: a bone that placed an ORDINARY mod marks it exactly the same way,
   * and that mod is then indistinguishable from an exalted one by inspection, which is why this has to
   * be told to the app rather than inferred. A desecrated-pool mod is treated as flagged regardless,
   * since a Desecration is the only way one reaches an item. Default false.
   */
  readonly desecrated?: boolean;
  /**
   * A THROWAWAY: a mod a plan rolls on purpose, "anything on this side", for the Perfect Essence or
   * Alloy right after it to remove. Which mod it is is unknown, so `modId` is a placeholder that names
   * nothing in the data — and nothing may resolve it. See `Throwaway` for why it never needs to be.
   */
  readonly throwaway?: true;
  /**
   * A throwaway rolled onto EITHER side (`Throwaway.side` 'any'): the side it records is bookkeeping, not
   * a fact, so nothing may read it — no side omen may be aimed at it and no Perfect Essence may eat it.
   */
  readonly sideUnknown?: true;
  /**
   * A CRAFTED mod a liquid emotion (or Potent Liquid Contempt) placed on a jewel. An item holds one crafted
   * mod at a time, so while this one is on it no emotion can be used. Set by a played-out craft
   * (markovReplay.ts); `classifyStart` reads it into the state's crafted mark.
   */
  readonly crafted?: true;
}

/**
 * A throwaway as a plan step names it: the placeholder id its mod carries on the item (what the
 * removing step's `remove` points at), and the side it lands on.
 *
 * Its life is kept short, and that is what keeps a route's odds exact rather than approximate: while
 * an item holds one, `stepProbability` scores 0 every step but the ones whose odds cannot depend on
 * which mod it turned out to be. Those are:
 *  - a Perfect Essence or an Annulment that removes it. Both count mods (`perfectEssenceProbability`,
 *    `annulProbability`), and an essence's add is crafted, so no rolled family can block it
 *    (`familiesOf`). Which mod landed never changes a number, and after that step it is gone.
 *  - on an item holding NOTHING but 'any' throwaways, another 'any' throwaway (it lands, whatever is
 *    there: the item has room and the pool has mods) and a plain Annulment (whatever it takes is a
 *    throwaway). That is the "roll filler, annul it off, then Desecrate" opener (`buildParetoSteps`,
 *    optimize.ts): a Transmutation and a Regal on anything make a white base Rare, two Annulments
 *    leave it Rare with no modifiers (an Annulment never lowers rarity), and a Desecration or an
 *    Exalt follows.
 *
 * `side: 'any'` lands anything on either side, at the odds of the whole pool — 1 on an item with room.
 */
export interface Throwaway {
  readonly id: string;
  readonly side: AffixType | 'any';
}

/** Mutable item being crafted. Max 3 prefixes + 3 suffixes. */
export interface ItemState {
  readonly base: ItemBase;
  /** Item level — gates which tiers can roll. Defaults to 100 (matches the Java engine default). */
  readonly level: number;
  readonly rarity: Rarity;
  readonly prefixes: readonly PlacedMod[];
  readonly suffixes: readonly PlacedMod[];
  /** Whether the item currently carries a desecrated mod (gates the Omen of Light). Default false. */
  readonly desecrated?: boolean;
}

/**
 * The category of the Precursor Tablets (tools/refresh/apply_tablets.mjs). A tablet is an item in every
 * sense the engine has — pools, limits, orbs — so nothing in the solvers branches on it; what differs is
 * which bone fits it (none) and which tab crafts it (its own). Read this rather than the string.
 */
export const TABLET_CATEGORY = 'Tablets';

/** Currency strength — restricts rolls to higher-ilvl tiers (Greater/Perfect orbs). */
export type CurrencyTier = 'base' | 'greater' | 'perfect';

/** The orbs sold at Greater and Perfect strength, where the strength sets a minimum modifier level. */
export type StrengthCurrency = 'transmute' | 'augment' | 'regal' | 'exalt';

/**
 * Minimum modifier level each orb strength imposes — PER CURRENCY, because the ladders differ.
 *
 *   • Regal and Exalted: Greater 35, Perfect 50 (ExaltAndRegalProbability.java).
 *   • Transmutation and Augmentation: Greater **44**, Perfect **70** — poe2db's item pages, checked
 *     2026-12-18: "Minimum Modifier Level: 44" on the Greater Orb of Transmutation and of Augmentation,
 *     70 on both Perfect ones (Regal and Exalted read 35 / 50 there too). The Greater floor was 55 from a
 *     verbal report (2026-09-10), which poe2db does not bear out. One shared table used to give them the
 *     Exalt's ladder, which let them land tiers they cannot.
 */
export const CURRENCY_FLOOR: Record<StrengthCurrency, Record<CurrencyTier, number>> = {
  transmute: { base: 0, greater: 44, perfect: 70 },
  augment: { base: 0, greater: 44, perfect: 70 },
  regal: { base: 0, greater: 35, perfect: 50 },
  exalt: { base: 0, greater: 35, perfect: 50 },
};
