import type { ItemBase, Mod, PatchData } from './types.ts';
import { ALLOWED_PREFIX_MOD, ALLOWED_SUFFIX_MOD } from './comesFractured.ts';
import { CRAFTED_SOURCES, resolveMod } from './pool.ts';
// The tier half is shared with `statLookup`, which finds the same mods a different way. One copy, so
// the two can never disagree about which tier a roll came from.
import { couldPrint, fitsTier, SANCTIFY_HIGH, SANCTIFY_LOW, type TierFit } from './tierFit.ts';
import { raisedFit, raisedRange, type RaisedBy } from './raisedRoll.ts';
import { ANY_ATTRIBUTE, attributeOf, fromTheInfinite } from './attributeWords.ts';
import { sameSign, signedPlaces, textBelow } from './signWords.ts';
import { unwrapped } from './unwrapped.ts';

/**
 * "Which mod is this line?" — the printed text on an item -> a mod id and tier in the pools.
 *
 * An item read from anywhere outside this app — a Ctrl+C paste, a poe.ninja profile — arrives as
 * rendered English: `+42% of Armour also applies to Elemental Damage`. The engine needs
 * `Helmets_str/ArmourAppliesToElementalDamage` at tier `of Furring`, because a mod id is what the
 * pools, the weights and every probability are keyed by. This is the bridge, and it is the only
 * place that knows how a mod's stored template relates to what the game prints.
 *
 * SCOPED TO ONE BASE, which is what makes it tractable. `+#% to Cold Resistance` is 64 different
 * mods across the shipped data — one per base, plus the essence twin — and a global text index would
 * be ambiguous on nearly every line. Inside a single base's pools it is at most a handful, and the
 * rolled values usually settle the rest.
 *
 * AMBIGUITY IS REPORTED, NOT GUESSED, exactly as `baseLookup` reports it: `modIds` names every
 * candidate and `modId` is set only when one survives. A caller that silently took the first would
 * plan against the wrong tier weights, and the numbers it printed would be wrong in a way nothing
 * on screen could reveal.
 *
 * IT RESOLVES ONLY WHAT THE POOLS CONTAIN. Runes, enchants and corruption implicits are not craftable
 * and are not in any pool, so they land in `unresolved` — which is the correct answer for them, not a
 * failure. A caller must not feed them to the planner as targets: no orb can produce them.
 */

/** One modifier, read off the item and located in the base's pools. */
export interface ResolvedLine {
  /** The printed lines this one modifier occupied — two for a hybrid roll (see `linesOf`). */
  readonly lines: readonly string[];
  /**
   * Every candidate the ROLL leaves standing, in pool order — the mods whose text matches and whose
   * ranges could have produced these values. More than one here is real ambiguity in the data, not a
   * shortcut: three shipped mods read `#% increased Strength, Dexterity or Intelligence` with the
   * same range, and nothing printed on the item tells them apart.
   */
  readonly modIds: readonly string[];
  /**
   * The mod to plan against. Set even when `modIds` has several, if a documented preference settles
   * it (see `narrow`) — so `modIds.length > 1 && modId !== undefined` reads as "we chose, and here is
   * what we chose between". Undefined when nothing settles it.
   */
  readonly modId: string | undefined;
  /** The numbers read off the lines, in printed order. */
  readonly values: readonly number[];
  /**
   * Every tier each candidate in `modIds` allows, keyed by mod id.
   *
   * Per CANDIDATE rather than only for the pick, because a caller that asks the player "which of
   * these mods is it?" needs the tiers of whichever they answer — and where the mod is undecided
   * there is no pick to have computed them from. This is worked out for every candidate anyway;
   * reporting only the winner's used to throw the rest away and left an answered question with no
   * tier at all.
   */
  readonly tiersOf: ReadonlyMap<string, readonly string[]>;
  /** The tiers of `modId` — `tiersOf.get(modId)`, which is the common case. Empty when `modId` is. */
  readonly tierNames: readonly string[];
  /** The tier, when the values pin exactly one. Undefined when they do not — offer `tierNames`. */
  readonly tierName: string | undefined;
  /**
   * The roll is HIGHER than this mod can roll, which means it was Sanctified.
   *
   * Sanctification raises a modifier's value above what any tier of it produces (user ruling,
   * 2026-09-09 — it is not derivable from the shipped data, which only knows what can be rolled). So
   * a value over the top tier's maximum is not bad data and not a stale patch: it is a mod that was
   * already at its best and then pushed further. `tierName` is the best tier accordingly, because
   * that is the truthful reading — the mod is at least T1 — and leaving it unresolved would report a
   * player's finest item as unreadable.
   *
   * Measured on fubgun's gear the day this was added: 7 of 52 modifier lines. Every one of those
   * items was desecrated.
   *
   * It is only claimed when the roll is above the best tier's max and below NOTHING — a value under
   * the bottom of a range is evidence of a misread, not of Sanctification, and two of the nine
   * over-range lines on that character were exactly that (a hybrid grouping taken wrongly).
   */
  readonly sanctified: boolean;
  /**
   * The same lines read as ONE MOD PER LINE, when that reading also resolves.
   *
   * Present only on a multi-line group, and it means the grouping itself is undecidable. `Bows`
   * carries a hybrid `#% increased Physical Damage` / `+# to Accuracy Rating` AND standalone mods for
   * each half, so a bow printing those two lines together is either one hybrid or two ordinary mods
   * and nothing in the text says which. Silently taking the hybrid is a guess wearing a fact's hat —
   * it changes which pool the craft plans against and how many affix slots the item is using.
   *
   * A Ctrl+Alt+C paste settles it: its braces say which lines belong together, so resolve those lines
   * as their own call and this never arises.
   */
  readonly alternative?: readonly ResolvedLine[];
  /**
   * OTHER mods whose values the game added into these same lines.
   *
   * The game prints one line per stat, so two mods granting the same stat show as one summed line:
   * a bow with the hybrid `#% increased Physical Damage` / `+# to Accuracy Rating` AND the plain
   * `#% increased Physical Damage` prints `254% increased Physical Damage` / `+177 to Accuracy
   * Rating` — the 254 is 75–79 from the hybrid plus 175–179 from the plain mod (a player's bow,
   * 2026-11-18). Read alone, the hybrid's 254 is far above anything it rolls and was taken as
   * Sanctified, losing a whole prefix.
   *
   * Only tried when the lines read as a hybrid that its ordinary tiers cannot explain (see `summed`).
   * When present, this row's `tierNames` are the hybrid's tiers that leave room for the partners, and
   * each partner's `lines` is the one printed line it shares.
   */
  readonly alongside?: readonly ResolvedLine[];
  /** No candidate has a tier of the item's level that prints these numbers: a higher one does ("above"), or none ("none"). */
  readonly unfit?: 'above' | 'none';
  /** For a line two modifiers share: the tier this one most likely has, where the sum allows several. */
  readonly likely?: string;
}

/** A line no mod in the base's pools claims. Not necessarily an error — see the note above. */
export interface UnresolvedLine {
  readonly line: string;
}

export interface ResolveResult {
  readonly resolved: readonly ResolvedLine[];
  readonly unresolved: readonly UnresolvedLine[];
}

export interface ResolveOptions {
  /**
   * The item's level. A tier above it cannot have rolled, so this narrows candidates — and where two
   * tiers of one mod share a value it is the only thing that can. Omit and every tier is allowed.
   */
  readonly level?: number;
  /**
   * Per entry of `lines`, index-aligned: the game printed `(desecrated)` after it.
   *
   * A desecrated line was placed by a bone, which draws from the normal and desecrated pools — never
   * from an essence's. So no CRAFTED mod (`CRAFTED_SOURCES`) may claim it. Without this, a carved
   * `42% increased Movement Speed` on boots was read as the Perfect Essence of Hysteria's fixed-text
   * line (it has no ranges to rule the roll out), and the item then "held two crafted modifiers"
   * beside its real one and every plan was refused.
   */
  readonly desecrated?: readonly boolean[];
  /**
   * Per entry of `lines`, index-aligned: the game calls it crafted, whatever else it calls it. A "Fractured Crafted" modifier
   * is still the item's one crafted one: read as the rolled mod it prints like, its slot seemed free (2026-12-30).
   */
  readonly crafted?: readonly boolean[];
  /**
   * Per entry of `lines`, index-aligned: what the game printed after it ("fractured", "desecrated", "crafted"), as one
   * string, or none (''). A mark is true of a whole modifier, so lines marked differently are not one modifier's, as long as
   * each reads on its own: a bought base's `72% increased Physical Damage (fractured)` above a plain `+152 to Accuracy
   * Rating` was read as the hybrid of both, fractured, and planned from as such (2026-12-28).
   */
  readonly marks?: readonly string[];
  /**
   * Try reading a hybrid as sharing its lines with another mod (`ResolvedLine.alongside`). Default
   * true. A Ctrl+Alt+C paste passes false: its braces print every modifier on its own lines with its
   * own value, so nothing is ever summed — and a Sanctified hybrid there (`73(75-79)%` / `+177`) was
   * read as a lower hybrid tier plus an accuracy mod the item does not have (a player's staff,
   * 2026-11-19).
   */
  readonly sums?: boolean;
  /**
   * The item is Sanctified: every roll was scaled to 78–122%. A hybrid that scaling explains is read
   * as the hybrid alone, not as a sum — only a roll beyond even that (the hybrid's 79% can't scale to
   * 254%) is taken as two mods.
   */
  readonly sanctified?: boolean;
  /** Lines that say no "(crafted)" or "(desecrated)" are rolled ones, where they read as rolled ones: a paste marks the others. */
  readonly unmarkedRolled?: boolean;
  /** Per entry of `lines`, index-aligned: the side the trade site's label ("P1", "S2") gives it, where it has one. */
  readonly sides?: readonly ('prefix' | 'suffix' | undefined)[];
  /** An advanced paste's header for these lines (one modifier per call): its side and tier name. */
  readonly stated?: Stated;
  /** The item's catalyst quality, which the printed numbers include (raisedRoll.ts): it comes off before a roll is read. */
  readonly raisedBy?: RaisedBy;
}

/**
 * How many printed lines a mod occupies. 142 of the shipped mods print as two (a few as three): a
 * hybrid defence roll is stored as one modifier and rendered as `+# to Armour` / `+# to Evasion
 * Rating` on separate lines, so a line-at-a-time reader sees two mods that do not exist and misses
 * the one that does.
 */
export function linesOf(mod: Mod): number {
  return mod.text === null ? 0 : mod.text.split('\n').length;
}

/**
 * A number as the game prints it, with the sign the template carries folded in.
 *
 * The sign belongs to the capture rather than staying a literal because a template's `+#` prints as
 * `-4` when the roll is negative, and a `\+` in the pattern would simply fail to match that line.
 */
const NUM = String.raw`([+-]?\d+(?:\.\d+)?)`;

/** `#`, or a number already baked into the template, with an optional sign; or a run of whitespace. */
const TOKEN = /[+-]?(?:#|\d+(?:\.\d+)?)|\s+/g;

const escapeRe = (s: string): string => s.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');

/**
 * Compile a mod's stored text into a matcher for the printed line.
 *
 * EVERY number in the template becomes a capture, not only the `#`s. Ten shipped texts have a roll
 * baked in as a literal — `Adds 1 to # Lightning Damage` carries ranges `[[1,3],[55,60]]`, so the
 * `1` is a real roll the text renders as fixed — and a pattern that insisted on a literal `1` would
 * refuse every item that rolled anything else. Templates whose numbers really are prose (`further
 * than 6m`) are unharmed: the line prints the same number back.
 *
 * Whitespace is matched as a run, so a two-line template matches lines joined by anything.
 */
export function compileWords(text: string): RegExp {
  let out = '';
  let last = 0;
  let counted = false;
  // Words after a number may be the noun it counts, so they read in either number (`countedNoun`).
  const literal = (s: string): string => (counted ? countedNoun(escapeRe(s)) : escapeRe(s));
  TOKEN.lastIndex = 0;
  for (let m = TOKEN.exec(text); m !== null; m = TOKEN.exec(text)) {
    out += literal(text.slice(last, m.index));
    if (/\s/.test(m[0])) out += String.raw`\s+`;
    else { out += NUM; counted = true; }
    last = m.index + m[0].length;
  }
  out += literal(text.slice(last));
  return new RegExp(`^${out}$`, 'i');
}

/**
 * The game words a counted noun by its value — `+1 Cooldown Use`, `+2 Cooldown Uses` — and a stored text carries
 * one of the two: the grenade crossbow's `+# Cooldown Use` keeps its value-1 noun though its best tier prints 2,
 * and its desecrated twin is stored `+1 Cooldown Uses` though the game prints `+1 Cooldown Use` (a real crossbow
 * on poe.ninja, data/streamers/0.5.0.json, 2026-12-04). Read strictly, a T1 roll of the normal mod was taken for
 * the desecrated one and the desecrated one could not be read. So each word after a number takes or drops a
 * final `s`; the roll then settles between twins as it does for any two mods printing alike (`readRoll`).
 * Measured over every base's pools on the shipped data: the only lines this lets a second mod match are those
 * two twins and a tablet's `1 additional Azmeri Spirit` prefix and `# additional Azmeri Spirits` suffix, whose
 * texts differ only in that noun: a roll of 1 is now left to the player, a roll of 2 still reads as the suffix.
 * Words ending in `ss` are left whole.
 */
const countedNoun = (escaped: string): string =>
  escaped.replace(/[A-Za-z]{3,}/g, (w) => (w.endsWith('ss') ? w : w.endsWith('s') ? `${w}?` : `${w}s?`));

/**
 * The words an Essence of Enhancement's mod shares, and what the item prints: only the defences it has, as the rolled mod
 * does. "70% increased Energy Shield (crafted)" on an Ancestral Tiara (real items, 2026-12-30) matched no crafted mod, so it
 * was read as the rolled one and the item's one crafted place seemed free.
 */
const ANY_DEFENCE = 'Armour, Evasion and Energy Shield';
const DEFENCES: Readonly<Record<string, string>> = {
  str: 'Armour', dex: 'Evasion Rating', int: 'Energy Shield', str_dex: 'Armour and Evasion', str_int: 'Armour and Energy Shield', dex_int: 'Evasion and Energy Shield',
};
const defenceOf = (mod: Mod): string | undefined =>
  (/\/Essence_DefencesPercent$/.test(mod.id) ? DEFENCES[/^[A-Z][a-z]+(?:_[A-Z][a-z]+)*_([a-z_]+)\//.exec(mod.id)?.[1] ?? ''] : undefined);

/** The words a mod's text lists for several bases, and the ones its own item prints. */
const ownWords = (mod: Mod): readonly [string, string] | undefined => {
  const defence = (mod.text ?? '').includes(ANY_DEFENCE) ? defenceOf(mod) : undefined;
  return defence === undefined ? undefined : [ANY_DEFENCE, defence];
};

/** The words the ITEM prints for a mod: an Essence of Enhancement's names the defences the base has. */
export const itemWords = (mod: Mod): string => {
  const text = mod.text ?? mod.id;
  const own = ownWords(mod);
  return own ? text.replace(...own) : text;
};

/**
 * The matcher for a mod, with the game's plural wording where it has one, and an Essence of the Infinite's mod read
 * under its own attribute as well as under the essence's list of three.
 *
 * A stat the game words differently by value is stored with its value-1 wording: `Loads an
 * additional bolt` is what the crossbow's worse tier prints, but its best tier prints `Loads 2
 * additional bolts` (the stat translation's "min 2" string, read from RePoE's stat_descriptions
 * 2026-11-18), which the singular pattern refused — so a T1 crossbow pasted with one unreadable line.
 * Only for a template with no `#` whose tiers really roll different values: there the wording is the
 * whole roll, so `an additional` reads as 1 and the plural's number as itself.
 */
function matcher(mod: Mod): RegExp {
  const text = mod.text ?? '';
  const attribute = fromTheInfinite(mod) ? attributeOf(mod) : undefined;
  const own = ownWords(mod) ?? (attribute === undefined ? undefined : [ANY_ATTRIBUTE, attribute] as const);
  if (own) {
    // One capture list either way, so the choice sits on the words alone. The data holds the listed words or the printed.
    const inText = text.includes(own[0]) ? own[0] : own[1];
    const at = text.lastIndexOf(inText);
    const [before, listed, printed, after] = [text.slice(0, at), ...own, text.slice(at + inText.length)].map((w) => compileWords(w).source.slice(1, -1));
    return new RegExp(`^${before}(?:${printed}|${listed})${after}$`, 'i');
  }
  const re = compileWords(text);
  const rolls = new Set(mod.tiers.flatMap((t) => t.ranges.flat()));
  const one = /\ban additional (\w+)/i.exec(text);
  if (text.includes('#') || !one || rolls.size <= 1) return re;
  const noun = escapeRe(one[1]!);
  const src = re.source.replace(String.raw`an\s+additional\s+${noun}`, String.raw`(?:an\s+additional\s+${noun}|(\d+)\s+additional\s+${noun}s?)`);
  return src === re.source ? re : new RegExp(src, 'i');
}

/** Captured numbers; a capture the line did not use is the singular wording, which means 1. */
const numbersOf = (m: RegExpExecArray): number[] =>
  (m.slice(1) as (string | undefined)[]).map((v) => (v === undefined ? 1 : Number(v)));

/** Every mod id in a base's pools, in pool order, without repeats. */
function poolMods(base: ItemBase): readonly string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  // An Altered Collarbone's otherworldly mods are read here too (pools.altered), and a Bloodvial's Bloodforged ones.
  for (const pool of [base.pools.normal, base.pools.desecrated, base.pools.essence, ...(base.pools.altered ? [base.pools.altered] : []),
    ...Object.values(base.pools.bloodforged ?? {})]) {
    for (const id of [...pool.prefixes, ...pool.suffixes]) {
      if (!seen.has(id)) { seen.add(id); ids.push(id); }
    }
  }
  // Potent Liquid Contempt's two mods are in no pool: the emotion picks one of them itself (`ItemBase.contempt`).
  if (base.contempt !== undefined) ids.push(ALLOWED_SUFFIX_MOD, ALLOWED_PREFIX_MOD);
  return ids;
}

interface Candidate {
  readonly mod: Mod;
  readonly re: RegExp;
  readonly lines: number;
  /** The places of the numbers this wording prints below zero ("20% slower" is a roll of -20). */
  readonly below?: readonly number[];
}

/**
 * A mod's wordings: its own text, that text on one line where it is one sentence the game breaks over two (as this site's own
 * cards and simulator write it), and for a number that rolls both signs the text the game prints below zero.
 */
function wordings(mod: Mod): Candidate[] {
  const lines = linesOf(mod);
  const re = matcher(mod);
  // A run of whitespace matches any other, so only the number of lines differs.
  const whole = mod.text === null ? lines : unwrapped(mod.text).split('\n').length;
  const own: Candidate[] = [{ mod, re, lines }, ...(whole < lines ? [{ mod, re, lines: whole }] : [])];
  const below = signedPlaces(mod);
  if (below.length === 0) return own;
  return [...own, { mod, re: compileWords(textBelow(mod)), lines, below }];
}

/** One attempt at a window of lines: the mods that matched it, and what they say the tier is. */
interface Attempt {
  readonly modIds: string[];
  readonly values: readonly number[];
  /** Per candidate, index-aligned with `modIds`: the tiers its roll allows, and whether it is above
   *  them all. */
  readonly fits: TierFit[];
  /** Per candidate, index-aligned with `modIds`: the values ITS template read off the line. */
  readonly each: (readonly number[])[];
}

function attempt(cands: readonly Candidate[], window: string, level: number | undefined, raisedBy?: RaisedBy): Attempt | undefined {
  const modIds: string[] = [];
  const fits: TierFit[] = [];
  const each: (readonly number[])[] = [];
  let values: readonly number[] = [];
  for (const c of cands) {
    const m = c.re.exec(window);
    if (!m) continue;
    const { fit, values: vs } = raisedFit(c.mod, numbersOf(m).map((v, i) => (c.below?.includes(i) ? -v : v)), level, raisedBy);
    modIds.push(c.mod.id);
    fits.push(fit);
    each.push(vs);
    values = vs;
  }
  if (modIds.length === 0) return undefined;
  return { modIds, values, fits, each };
}

/**
 * Pick one of several candidates, or leave it open.
 *
 * The only preference applied is `normal` over anything else, and only among candidates the roll
 * already permits. Which currency placed a mod is not recorded on the item, so a normal roll and its
 * essence twin can print identically at a value both allow — and when they do, the normal one is what
 * an exalt would have added and what a recraft has to beat. Everything else stays undecided: two
 * normal mods with the same text (`increased Rarity of Items found`, prefix and suffix) are a
 * question only the player can answer, and answering it here would be a guess wearing a fact's hat.
 */
function pick(modIds: readonly string[], byId: (id: string) => Mod): string | undefined {
  if (modIds.length === 1) return modIds[0];
  const normal = modIds.filter((id) => byId(id).source === 'normal');
  return normal.length === 1 ? normal[0] : undefined;
}

/** Resolve exactly this window, or nothing. Shared by the main scan and by the split-reading check
 *  that decides whether a multi-line grouping was a real choice. */
function one(
  cands: readonly Candidate[], window: readonly string[], level: number | undefined,
  byId: (id: string) => Mod, how: OneOptions = {},
): ResolvedLine | undefined {
  const text = window.join('\n');
  const long = cands.filter((c) => c.lines === window.length);
  // The header's side, whenever a mod of that side prints these words. A copy in another language says the side and the
  // tier's number but no name this data knows, so nothing below settled which mod it was: a ring's Item Rarity suffix was
  // read as the prefix that prints the same line (2026-12-29).
  const side = how.stated?.side;
  const a = (side && attempt(long.filter((c) => c.mod.type === side), text, level, how.raisedBy)) ?? attempt(long, text, level, how.raisedBy);
  if (!a) return undefined;
  const stated = how.stated && statedReading(a, window, level, byId, how.stated);
  if (stated) return stated;
  const read = readRoll(a, window, level, byId);
  return how.sanctified ? scaledReading(read, a, level, byId) : read;
}

/** How `one` reads a window beyond the roll itself. */
interface OneOptions {
  /** The item is Sanctified: see `ResolveOptions.sanctified`. */
  readonly sanctified?: boolean;
  /** What an advanced paste's header says: see `ResolveOptions.stated`. */
  readonly stated?: Stated;
  /** The item's catalyst quality: see `ResolveOptions.raisedBy`. */
  readonly raisedBy?: RaisedBy;
}

/** A Ctrl+Alt+C header's side and tier name. */
export interface Stated {
  readonly side?: 'prefix' | 'suffix';
  readonly tierName?: string;
}

/**
 * The header settles the mod and tier when a candidate has a tier of that name on that side: on a
 * Sanctified item the roll is scaled to 78–122% and can sit in another tier's range or in none, so the
 * roll is no longer evidence the header must give way to. Measured 2026-11-19, every tier of every mod on
 * every base scaled to 78/90/110/122%: 2,360 of 103,464 advanced readings took the wrong mod (a rarity
 * prefix read as the suffix, a Perfect Essence twin taken for a scaled normal roll) before this.
 */
function statedReading(
  a: Attempt, window: readonly string[], level: number | undefined, byId: (id: string) => Mod, stated: Stated,
): ResolvedLine | undefined {
  if (stated.tierName === undefined) return undefined;
  const owns = a.modIds.filter((id) => {
    const mod = byId(id);
    return (stated.side === undefined || mod.type === stated.side) && mod.tiers.some((t) => t.name === stated.tierName);
  });
  if (owns.length === 0) return undefined;
  const modId = pick(owns, byId);
  const name = stated.tierName;
  const fit = modId === undefined ? undefined : a.fits[a.modIds.indexOf(modId)];
  return {
    lines: [...window], modIds: owns, modId, values: a.values,
    tiersOf: new Map(owns.map((id) => [id, [name]])), tierNames: modId === undefined ? [] : [name],
    tierName: modId === undefined ? undefined : name,
    sanctified: fit !== undefined && !fit.names.includes(name),
  };
}

/**
 * On a Sanctified item, every tier whose range scaled to 78–122% holds the roll is a tier it could be.
 * A scaled roll lands in a NEIGHBOUR'S range as easily as its own (Healthy +24–30 Life, scaled 0.78, prints
 * +19, inside Hale's 15–19) and was read as that neighbour alone. Measured the same day as `statedReading`:
 * 48,076 of 103,464 plain readings missed the true tier. Several tiers then stay a question, which is the
 * honest answer: the plain text cannot say which.
 */
function scaledReading(read: ResolvedLine, a: Attempt, level: number | undefined, byId: (id: string) => Mod): ResolvedLine {
  const scaledOf = (id: string): string[] => {
    const vs = a.each[a.modIds.indexOf(id)]!;
    return byId(id).tiers.filter((t) => (level === undefined || t.ilvl <= level) && t.ranges.length === vs.length && vs.length > 0
      && t.ranges.every((r, i) => {
        const lo = Math.min(...r.map(Math.abs));
        const hi = Math.max(...r.map(Math.abs));
        if (!sameSign(byId(id), i, r, vs[i]!)) return false;
        const v = Math.abs(vs[i]!);
        // The game prints the scaled roll rounded, so half a printed unit either side still holds it.
        const half = r.every(Number.isInteger) ? 0.5 : 0.005;
        return v >= lo * SANCTIFY_LOW - half && v <= hi * SANCTIFY_HIGH + half;
      })).map((t) => t.name);
  };
  // A candidate whose real ranges, scaled, hold the roll is evidence; one that only "fits" because it
  // has no ranges to check (a fixed-text Perfect Essence line) is not. On a Sanctified item the worst
  // tier of Movement Speed scaled down to 8% was read as the Perfect Essence of Hysteria for this.
  const evidenced = a.modIds.filter((id) => scaledOf(id).length > 0);
  const modIds = evidenced.length > 0 ? evidenced : read.modIds;
  const modId = evidenced.length > 0 ? pick(modIds, byId) : read.modId;
  // A roll's own fit counts only where it is ordinary: "above every tier" is the unscaled reader's guess
  // at Sanctification, and here the scaling itself is the test — 116% Physical Damage is beyond what any
  // hybrid tier scales to, so it is a sum (see `summed`), not a Sanctified Dictator's.
  const own = (id: string): readonly string[] => (a.fits[a.modIds.indexOf(id)]?.sanctified || a.fits[a.modIds.indexOf(id)]?.beyond ? [] : read.tiersOf.get(id) ?? []);
  const tiersOf = new Map(modIds.map((id) => [id, [...new Set([...own(id), ...scaledOf(id)])]] as const));
  const tierNames = modId === undefined ? [] : tiersOf.get(modId) ?? [];
  return { ...read, modIds, modId, tiersOf, tierNames, tierName: tierNames.length === 1 ? tierNames[0]! : undefined };
}

/** The roll-only reading of an attempt (see `one`). */
function readRoll(a: Attempt, window: readonly string[], level: number | undefined, byId: (id: string) => Mod): ResolvedLine {
  // The roll is EVIDENCE, not a preference: a candidate whose ranges cannot produce these values did
  // not produce them. Only drop them when something is left, so an off-range roll still resolves
  // rather than vanishing — a Sanctified mod is above every range by design and must not disappear
  // for it.
  // Narrowed in order of how much explaining each reading needs, which is what keeps the roll useful
  // as evidence. A candidate whose ordinary tiers produce these values wins outright; a candidate
  // that needs SANCTIFICATION to explain them is a weaker reading and is only taken when nothing
  // ordinary fits; and if the roll fits nothing at all, every candidate is still offered rather than
  // the line vanishing.
  //
  // Without the middle rung the roll stopped ruling anything out: any mod is possible if it may have
  // been Sanctified, so `19% increased Rarity of Items found` — which the prefix rolls plainly and
  // the suffix could only reach Sanctified — went from settled to ambiguous.
  const loose = a.modIds.filter((_, i) => a.fits[i]!.names.length > 0 && !a.fits[i]!.sanctified && !a.fits[i]!.beyond);
  // What the item's level could not roll, but some tier can print: weaker than an ordinary roll, stronger than Sanctified.
  const beyond = a.modIds.filter((_, i) => a.fits[i]!.beyond);
  // A ONE-tier mod fits any roll (`tiersFitting` keeps a lone tier, since its range may be no evidence),
  // so two one-tier mods printing alike both "fit" — a ring's carved Exposure Effect (10-15%) and the
  // Altered Collarbone's (25-35%). Between candidates, the one whose range really holds the roll wins;
  // with none or all of them holding it, nothing changes.
  // `fitsTier` is the strict test: a tier whose range count differs from what the line printed (a
  // fixed-text Perfect Essence line) is no evidence either way, and so holds.
  const holds = loose.filter((id) => {
    const vs = a.each[a.modIds.indexOf(id)]!;
    return byId(id).tiers.some((t) => (level === undefined || t.ilvl <= level) && fitsTier(byId(id), t, vs));
  });
  const within = holds.length > 0 && holds.length < loose.length ? holds : loose;
  // A crafted mod is no better a reading for being the only one its level allows: a fractured `+2 to Level of all Minion
  // Skills` on a level 19 helmet was read as the Perfect Essence's, since the rolled one needs a higher level (2026-12-30).
  const rolledBeyond = within.every((id) => CRAFTED_SOURCES.has(byId(id).source)) ? beyond.filter((id) => byId(id).source === 'normal') : [];
  const plain = within.length > 0 ? [...rolledBeyond, ...within] : within;
  const anyFit = a.modIds.filter((_, i) => a.fits[i]!.names.length > 0);
  const modIds = plain.length > 0 ? plain : beyond.length > 0 ? beyond : anyFit.length > 0 ? anyFit : a.modIds;
  const modId = pick(modIds, byId);
  const tiersOf = new Map(modIds.map((id) => [id, a.fits[a.modIds.indexOf(id)]!.names]));
  const fit = modId === undefined ? undefined : a.fits[a.modIds.indexOf(modId)];
  const tierNames = fit?.names ?? [];
  return {
    lines: [...window], modIds, modId, values: a.values, tiersOf, tierNames,
    tierName: tierNames.length === 1 ? tierNames[0]! : undefined,
    sanctified: fit?.sanctified ?? false, ...(plain.length > 0 ? {} : { unfit: beyond.length > 0 ? 'above' as const : 'none' as const }),
  };
}

/** How many numbers each line of a template prints, so a hybrid's captures can be told apart by line. */
const numbersPerLine = (text: string): number[] =>
  text.split('\n').map((l) => (l.match(/[+-]?(?:#|\d+(?:\.\d+)?)/g) ?? []).length);


/**
 * Read a multi-line window as a hybrid PLUS single-line mods whose values the game summed into its
 * lines (see `ResolvedLine.alongside`).
 *
 * For each hybrid the window's text matches, every combination is tried of: one of its tiers, and per
 * printed line either nothing or one single-line mod of the same text at one of its tiers. A
 * combination fits when every printed number lies between the sums of the tiers' minimums and
 * maximums. Partners from the hybrid's own family are ruled out (one mod per family), and so are
 * negative ranges ("reduced" mods print a magnitude, so summing them is not this arithmetic).
 *
 * The reading that needs the FEWEST partners wins; if two different line assignments tie (the extra
 * value could be on either line), nothing is claimed, because the text cannot say which.
 */
function summed(
  cands: readonly Candidate[], singlesFor: (k: number) => readonly Candidate[], window: readonly string[],
  level: number | undefined, byId: (id: string) => Mod, scaled = false,
): ResolvedLine | undefined {
  // On a Sanctified item every roll was scaled to 78–122%, so each sum's bounds stretch the same way.
  const lo = (r: readonly number[]): number => Math.min(...r) * (scaled ? SANCTIFY_LOW : 1) - (scaled ? 1e-9 : 0);
  const hi = (r: readonly number[]): number => Math.max(...r) * (scaled ? SANCTIFY_HIGH : 1) + (scaled ? 1e-9 : 0);
  const rollable = (m: Mod) => m.tiers.filter((t) => level === undefined || t.ilvl <= level);
  // Per line: the single-line mods that print the same text, with the numbers they read off it.
  const singles = window.map((line, k) => singlesFor(k)
    .filter((c) => c.lines === 1 && !c.below && c.re.test(line))
    .map((c) => ({ c, vs: numbersOf(c.re.exec(line)!) })));
  interface Fit { hybrid: string; tier: string; parts: { k: number; mod: string; tier: string }[] }
  const fits: Fit[] = [];
  for (const h of cands) {
    if (h.lines !== window.length || h.lines < 2 || h.below) continue;
    const m = h.re.exec(window.join('\n'));
    if (!m) continue;
    const vs = numbersOf(m);
    const per = numbersPerLine(h.mod.text ?? '');
    const starts = per.map((_, k) => per.slice(0, k).reduce((a, b) => a + b, 0));
    for (const t of rollable(h.mod)) {
      if (t.ranges.length !== vs.length || t.ranges.some((r) => Math.min(...r) < 0)) continue;
      // Per line, the ways it can be explained: by the hybrid alone (null), or with one partner tier.
      const ways = per.map((n, k) => {
        const from = starts[k] ?? 0;
        const own = t.ranges.slice(from, from + n);
        const at = vs.slice(from, from + n);
        const out: ({ mod: string; tier: string } | null)[] = [];
        if (own.every((r, i) => at[i]! >= lo(r) && at[i]! <= hi(r))) out.push(null);
        for (const { c, vs: pv } of singles[k]!) {
          if (c.mod.family === h.mod.family || pv.length !== n) continue;
          for (const u of rollable(c.mod)) {
            if (u.ranges.length !== n || u.ranges.some((r) => Math.min(...r) < 0)) continue;
            if (own.every((r, i) => at[i]! >= lo(r) + lo(u.ranges[i]!) && at[i]! <= hi(r) + hi(u.ranges[i]!))) {
              out.push({ mod: c.mod.id, tier: u.name });
            }
          }
        }
        return out;
      });
      if (ways.some((w) => w.length === 0)) continue;
      // Every combination across lines. At most three lines and a handful of partners each.
      let combos: { k: number; mod: string; tier: string }[][] = [[]];
      ways.forEach((w, k) => {
        combos = combos.flatMap((c) => w.map((x) => (x === null ? c : [...c, { k, ...x }])));
      });
      for (const parts of combos) if (parts.length > 0) fits.push({ hybrid: h.mod.id, tier: t.name, parts });
    }
  }
  if (fits.length === 0) return undefined;
  const fewest = Math.min(...fits.map((f) => f.parts.length));
  const best = fits.filter((f) => f.parts.length === fewest);
  // Which LINES carry a partner, and of which family: that has to be the same in every reading kept.
  const shape = (f: Fit) => f.parts.map((p) => `${p.k}:${byId(p.mod).family}`).join(',');
  if (new Set(best.map(shape)).size > 1) return undefined;

  const hybridIds = [...new Set(best.map((f) => f.hybrid))];
  const hybridId = pick(hybridIds, byId);
  const tiersOfHybrid = new Map(hybridIds.map((id) => [id, [...new Set(best.filter((f) => f.hybrid === id).map((f) => f.tier))]]));
  const printed = cands.find((c) => c.mod.id === hybridIds[0])!.re.exec(window.join('\n'))!;
  const values = numbersOf(printed);
  const alongside: ResolvedLine[] = best[0]!.parts.map(({ k }) => {
    const here = best.flatMap((f) => f.parts.filter((p) => p.k === k && (hybridId === undefined || f.hybrid === hybridId)));
    const modIds = [...new Set(here.map((p) => p.mod))];
    const modId = pick(modIds, byId);
    const tiersOf = new Map(modIds.map((id) => [id, [...new Set(here.filter((p) => p.mod === id).map((p) => p.tier))]]));
    const tierNames = modId === undefined ? [] : tiersOf.get(modId)!;
    return {
      lines: [window[k]!], modIds, modId, values: singles[k]!.find((x) => x.c.mod.id === modIds[0])?.vs ?? [],
      tiersOf, tierNames, tierName: tierNames.length === 1 ? tierNames[0]! : undefined, sanctified: false,
    };
  });
  const tierNames = hybridId === undefined ? [] : tiersOfHybrid.get(hybridId)!;
  return {
    lines: [...window], modIds: hybridIds, modId: hybridId, values, tiersOf: tiersOfHybrid, tierNames,
    tierName: tierNames.length === 1 ? tierNames[0]! : undefined, sanctified: false, alongside,
  };
}

/** How many ways two rolls, one from each range, add up to `v`, over how many rolls there are: the odds of that sum. */
function oddsOfSum(a: readonly number[], b: readonly number[], v: number): number {
  const [a0, a1, b0, b1] = [Math.min(...a), Math.max(...a), Math.min(...b), Math.max(...b)];
  return (Math.min(a1, v - b0) - Math.max(a0, v - b1) + 1) / ((a1 - a0 + 1) * (b1 - b0 + 1));
}

/**
 * One line that two rolled modifiers print together: Item Rarity is a prefix and a suffix, and an amulet with both prints
 * their sum, "32% increased Rarity of Items found" (24 of 1,090 real Rares, 2026-12-30). Read as one roll over the top of the
 * prefix, a suffix was lost. Asked only of a line no single tier explains. The pairs of tiers that add up are all offered,
 * with the likeliest named (`likely`): the two worst together would not reach the number printed.
 */
function sumOfTwo(
  cands: readonly Candidate[], line: string, level: number | undefined, byId: (id: string) => Mod, by: RaisedBy | undefined,
): ResolvedLine | undefined {
  const own = cands.filter((c) => c.lines === 1 && !c.below && c.mod.source === 'normal' && c.re.test(line))
    .map((c) => ({ mod: c.mod, vs: numbersOf(c.re.exec(line)!) }));
  const fits: { a: string; b: string; ta: string; tb: string; odds: number }[] = [];
  for (const [i, x] of own.entries()) {
    for (const y of own.slice(i + 1)) {
      if (x.mod.type === y.mod.type || x.mod.family === y.mod.family || x.vs.length === 0 || x.vs.length !== y.vs.length) continue;
      for (const t of x.mod.tiers) {
        for (const u of y.mod.tiers) {
          if (level !== undefined && Math.max(t.ilvl, u.ilvl) > level) continue;
          if (t.ranges.length !== x.vs.length || u.ranges.length !== x.vs.length || [...t.ranges, ...u.ranges].some((r) => Math.min(...r) < 0)) continue;
          const each = x.vs.map((v, k) => oddsOfSum(raisedRange(x.mod, t.ranges[k]!, by), raisedRange(y.mod, u.ranges[k]!, by), v));
          if (each.every((o) => o > 0)) fits.push({ a: x.mod.id, b: y.mod.id, ta: t.name, tb: u.name, odds: each.reduce((p, o) => p * o, t.weight * u.weight) });
        }
      }
    }
  }
  const best = fits.reduce<(typeof fits)[number] | undefined>((p, f) => (p && p.odds >= f.odds ? p : f), undefined);
  if (!best) return undefined;
  const row = (id: string, likely: string, tiers: readonly string[]): ResolvedLine => ({
    lines: [line], modIds: [id], modId: id, values: own[0]!.vs, tiersOf: new Map([[id, tiers]]), tierNames: tiers,
    tierName: tiers.length === 1 ? tiers[0]! : undefined, sanctified: false, likely,
  });
  const same = fits.filter((f) => f.a === best.a && f.b === best.b);
  const names = (of: (f: (typeof fits)[number]) => string, id: string): string[] => byId(id).tiers.map((t) => t.name).filter((n) => same.some((f) => of(f) === n));
  return { ...row(best.a, best.ta, names((f) => f.ta, best.a)), alongside: [row(best.b, best.tb, names((f) => f.tb, best.b))] };
}

/** A line without its numbers. */
const bare = (line: string): string => line.replace(/\d+(?:\.\d+)?/g, '#').toLowerCase();

/** The longest template in the shipped data is three lines; try the longest window first, so a
 *  hybrid roll is read as the one mod it is rather than as its first line plus a stray. */
const MAX_WINDOW = 3;

/**
 * Read an item's printed modifier lines against one base's pools.
 *
 * `lines` are the rendered lines in printed order, one per line — a hybrid modifier arrives as the
 * two lines the game prints and is rejoined here. Blank lines are ignored. `longest`: the most lines one modifier may take.
 */
export function resolveMods(
  data: PatchData, base: ItemBase, lines: readonly string[], opts: ResolveOptions = {}, longest = MAX_WINDOW,
): ResolveResult {
  const byId = (id: string) => resolveMod(data, id);
  const cands: Candidate[] = poolMods(base).flatMap((id) => wordings(byId(id)));
  const kept = lines.map((l, i) => ({ line: l.trim(), carved: opts.desecrated?.[i] === true, made: opts.crafted?.[i] === true, side: opts.sides?.[i], mark: opts.marks?.[i] ?? '' }))
    .filter((r) => r.line.length > 0);
  const rows = kept.map((r) => r.line);
  // A window holding a desecrated line can only be a mod a bone could place.
  const uncrafted = cands.filter((c) => !CRAFTED_SOURCES.has(c.mod.source));
  // One the game marks "(crafted)" was not rolled: an Essence's or an Alloy's mod, wherever one prints like it. Read as
  // the rolled mod, the item seemed to have its one crafted slot free, and plans put a second crafted mod on.
  const crafted = cands.filter((c) => CRAFTED_SOURCES.has(c.mod.source));
  const candsFor = (from: number, n: number): readonly Candidate[] => {
    const window = kept.slice(from, from + n);
    if (window.some((r) => r.carved)) return uncrafted;
    if (!window.every((r) => r.made)) return cands;
    const text = window.map((r) => r.line).join('\n');
    return crafted.some((c) => c.lines === n && c.re.test(text)) ? crafted : cands;
  };

  const resolved: ResolvedLine[] = [];
  const unresolved: UnresolvedLine[] = [];
  for (let i = 0; i < rows.length;) {
    let taken = 0;
    // Longest window first, so a hybrid roll is read as the one mod it is rather than as its first
    // line plus a stray.
    for (let n = Math.min(longest, rows.length - i); n >= 1 && taken === 0; n--) {
      const side = kept[i]!.side !== undefined && kept.slice(i, i + n).every((r) => r.side === kept[i]!.side) ? kept[i]!.side : undefined;
      const how = { ...(opts.sanctified ? { sanctified: true } : {}), ...(opts.stated ? { stated: opts.stated } : side ? { stated: { side } } : {}),
        ...(opts.raisedBy ? { raisedBy: opts.raisedBy } : {}) };
      let row = one(candsFor(i, n), rows.slice(i, i + n), opts.level, byId, how);
      if (!row) continue;
      // Marked differently, and each a modifier's own roll: not one modifier (`ResolveOptions.marks`).
      if (kept.slice(i, i + n).some((r) => r.mark !== kept[i]!.mark) && rows.slice(i, i + n).every((l, k) => {
        const alone = one(candsFor(i + k, 1), [l], opts.level, byId, how);
        return alone !== undefined && [...alone.tiersOf.values()].some((tiers) => tiers.length > 0);
      })) continue;
      // Nor where the odd line's words are printed elsewhere with the mark of the others: that one is the other half.
      if (kept.slice(i, i + n).some((r, k, own) => own.some((o) => o.mark !== r.mark
        && kept.some((x, j) => (j < i || j >= i + n) && x.mark === o.mark && bare(x.line) === bare(r.line))))) continue;
      // A hybrid its own tiers cannot explain may be sharing its lines with another mod.
      // On a Sanctified item `row.tierNames` already holds every tier the 78–122% scaling explains.
      const scaled = opts.sanctified === true && row.tierNames.length > 0;
      if (opts.sums !== false && !scaled && n > 1 && (row.unfit || row.tierNames.length === 0)) {
        row = summed(candsFor(i, n), (k) => candsFor(i + k, 1), rows.slice(i, i + n), opts.level, byId, opts.sanctified === true) ?? row;
      }
      if (opts.sums !== false && n === 1 && !opts.sanctified && !kept[i]!.carved && !kept[i]!.made && row.unfit) {
        row = sumOfTwo(cands, rows[i]!, opts.level, byId, opts.raisedBy)
          ?? (row.unfit === 'none' ? sumOfTwo(cands, rows[i]!, undefined, byId, opts.raisedBy) : undefined) ?? row;
      }
      // Numbers no modifier of these lines can print, while shorter ones each roll theirs: they are those, one after another. So
      // are lines only a crafted or a desecrated modifier prints together, with no mark on them: `+149 to maximum Mana` over `+1 to
      // Level of all Spell Skills` is two rolled modifiers on every wand that doesn't say otherwise (2026-12-30).
      const { alongside, modIds, values } = row;
      const unmarked = opts.unmarkedRolled === true && !kept.slice(i, i + n).some((r) => r.made || r.carved)
        && modIds.every((id) => CRAFTED_SOURCES.has(byId(id).source) || byId(id).source === 'desecrated');
      if (n > 1 && opts.stated === undefined && !alongside && (unmarked || !modIds.some((id) => couldPrint(byId(id), values, opts.sanctified === true)))) {
        const window = kept.slice(i, i + n);
        const apart = resolveMods(data, base, window.map((r) => r.line), {
          ...opts, desecrated: window.map((r) => r.carved), crafted: window.map((r) => r.made), marks: window.map((r) => r.mark), sides: window.map((r) => r.side),
        }, n - 1);
        if (apart.unresolved.length === 0 && apart.resolved.every((r) => !r.alongside && !r.sanctified
          && r.modIds.some((id) => (r.tiersOf.get(id)?.length ?? 0) > 0 && couldPrint(byId(id), r.values, opts.sanctified === true)))) continue;
      }
      // Does the split reading work too? Only then is the grouping a real question, and the caller
      // has to be told rather than handed the longer match as though it were the only one.
      const split = n > 1 ? row.lines.map((l, k) => one(candsFor(i + k, 1), [l], opts.level, byId, how)) : [];
      const alternative = split.length > 1 && split.every((x) => x !== undefined) ? split : undefined;
      // Two plain modifiers, each rolling its own line, need one fewer slot than a hybrid with a partner on
      // every line: `39% increased Spirit` / `+65 to maximum Mana` is two prefixes, not three low ones.
      const plainEach = alternative !== undefined && (row.alongside?.length ?? 0) >= alternative.length
        && alternative.every((x) => x.tierNames.length > 0 && !x.sanctified);
      if (plainEach) resolved.push(...alternative);
      else resolved.push(alternative ? { ...row, alternative } : row);
      taken = n;
    }
    if (taken === 0) { unresolved.push({ line: rows[i]! }); taken = 1; }
    i += taken;
  }
  return { resolved, unresolved };
}
