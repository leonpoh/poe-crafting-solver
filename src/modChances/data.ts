// What the modifier chance pages (public/mods/) show, read from the game data the site ships and worked out by the
// engine's own draws: `transmuteProbability` (one random normal modifier on an empty item, both sides open) and
// `desecrationOfferChance` (one unomened Desecration on an empty item: whether its three offers include the mod) —
// the numbers src/simple/rarity.ts gives the planner, so the pages and the planner never disagree. The page's own
// script re-works the normal chances at any item level from the tier weights it prints (`chanceAt` here is that same
// sum, and mods.test.ts checks it against the engine at every item level), so nothing on the page is a guess of ours.
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { desecrationOfferChance } from '../../packages/engine/src/bone.ts';
import { transmuteProbability } from '../../packages/engine/src/probability.ts';
import { whiteItem } from '../../packages/engine/src/item.ts';
import type { ItemBase, Mod, PatchData, Tier } from '../../packages/engine/src/types.ts';
import baseArt from '../../data/simple/base_art.json';
import essencesJson from '../../data/patches/0.5.0/essences.json';
import { namedTemplate } from '../lib/modTemplate.ts';
import { BASE_PLACEHOLDER_DIV, NEW_CRAFT_SPARE, encodeCraft } from '../simple/share.ts';

let patch: PatchData | undefined;
export const data = (): PatchData => (patch ??= loadShippedPatch('data/patches/0.5.0'));

/** The item levels the page has buttons for; the default is the last. Any other level is worked out on the page. */
export const LEVELS = [65, 75, 82] as const;
export const DEFAULT_LEVEL = 82;

/** A weight the game doesn't publish (apply_weights.mjs): the planner marks a plan aiming for it an estimate. */
export const assumedTier = (t: Tier): boolean => t.weightSource !== undefined && t.weightSource !== 'craftofexile';

export interface TierRow { readonly tier: number; readonly roll: string; readonly ilvl: number; readonly weight: number; readonly assumed: boolean }

export interface ModRow {
  readonly id: string;
  readonly side: 'prefix' | 'suffix';
  /** The words with every tier's span in the numbers ("+10–189 to maximum Mana"). */
  readonly label: string;
  /** The best tier's numbers ("180–189"). */
  readonly best: string;
  readonly bestIlvl: number;
  /** Best first. */
  readonly tiers: readonly TierRow[];
  readonly tags: readonly string[];
  /** Any tier's weight is assumed, or the whole base's weights are. */
  readonly estimate: boolean;
  /** The engine's chances at `DEFAULT_LEVEL`: any tier, and the best tier. */
  readonly pAny: number;
  readonly pBest: number;
  /** A planner link that opens a white base of this kind aiming for the best tier. */
  readonly plan: string;
}

export interface DesRow {
  readonly id: string; readonly side: 'prefix' | 'suffix'; readonly label: string; readonly ilvl: number;
  /** The chance to be offered at each item level where it changes: [level, chance] from level 1 up. */
  readonly steps: readonly (readonly [number, number])[];
}

export interface EssRow { readonly id: string; readonly side: 'prefix' | 'suffix'; readonly label: string; readonly essences: string }

export interface Dataset {
  /** The base family the planner uses ("Rings_genesis_caster"). */
  readonly pool: string;
  /** Set for a Genesis Tree ring or belt: which nodes grew it. */
  readonly genesis?: 'caster' | 'minion';
  readonly mods: readonly ModRow[];
  readonly des: readonly DesRow[];
  readonly ess: readonly EssRow[];
  /** Every weight on this family is assumed (jewels, Genesis Tree items, some armour and weapons). */
  readonly assumed: boolean;
}

export interface BaseChip {
  /** The planner's own base family: a base that holds another number of modifiers has one of its own, on the same `pool` of chances. */
  readonly id: string;
  readonly name: string; readonly pool: string; readonly drop: number; readonly implicits: readonly string[];
  readonly prefixes: number; readonly suffixes: number; readonly art?: string;
}

export interface KindPage {
  readonly slug: string;
  /** "Amulet", "Evasion body armour". */
  readonly name: string;
  /** "amulets", "Evasion body armours": how a sentence names them. */
  readonly plural: string;
  /** The item strip's kind this page sits under. */
  readonly kind: string;
  /** "Evasion" for an armour page: the defence type row's label. */
  readonly variant?: string;
  readonly datasets: readonly Dataset[];
  readonly bases: readonly BaseChip[];
}

const host = baseArt.host;
const art = (name: string): string | undefined => {
  const p = (baseArt.art as Record<string, string>)[name];
  return p ? `${host}${p}` : undefined;
};

/** Numbers as the game prints them: 29.1, 12, -5. */
const num = (n: number): string => String(Math.round(n * 100) / 100);
/** A range, smallest first. A roll below zero is said by the words ("reduced", "faster"), so its sign is dropped: "15–35% reduced". */
const span = (a: number, b: number): string => {
  const [lo, hi] = (Math.max(a, b) <= 0 ? [-a, -b] : [a, b]).sort((x, y) => x - y) as [number, number];
  return lo === hi ? num(lo) : `${num(lo)}–${num(hi)}`;
};

/**
 * The words with a # for every number a tier rolls. "Loads an additional bolt" is the game's wording for one bolt; its
 * best tier prints "Loads 2 additional bolts".
 */
export function wordsOf(m: Mod): string {
  const text = m.text ?? '';
  const most = Math.max(...m.tiers.map((t) => Math.max(...(t.ranges[0] ?? [0]))));
  return /#/.test(text) || m.tiers.length < 2 || most <= 1 ? namedTemplate(text, m.tiers[0]!.ranges.length)
    : text.replace(/\ban additional (\w+)$/, '# additional $1s');
}

/** The words with each # replaced, ranges from `lo` and `hi` tiers' numbers. */
function fill(text: string, lo: Tier, hi: Tier): string {
  let i = 0;
  return text.replace(/#/g, () => {
    const a = lo.ranges[i], b = hi.ranges[i];
    i += 1;
    return a && b ? span(Math.min(a[0]!, a[1]!, b[0]!, b[1]!), Math.max(a[0]!, a[1]!, b[0]!, b[1]!)) : '#';
  }).replace(/\n/g, ', ');
}
/** Only what a tier rolls, with its sign and percent ("+10–19%"); the whole words where they hold no number. */
const rollOf = (text: string, t: Tier): string => fill(text, t, t) === text ? text : fill((text.match(/# to #|[+-]?#%?/g) ?? []).join(' / '), t, t);
const bestNumbers = (text: string, t: Tier): string => rollOf(text, t).replace(/[+%]/g, '');

/** The tag buttons a page offers, in order: the word on the button, and the data tag it matches. */
export const TAGS: readonly (readonly [string, string])[] = [
  ['life', 'Life'], ['mana', 'Mana'], ['defences', 'Defences'], ['resistance', 'Resistance'], ['attribute', 'Attributes'],
  ['physical', 'Physical'], ['elemental', 'Elemental'], ['chaos', 'Chaos'], ['caster', 'Caster'], ['attack', 'Attack'],
  ['critical', 'Critical'], ['speed', 'Speed'], ['gem', 'Skill levels'], ['minion', 'Minion'], ['drop', 'Rarity'],
];
const tagsOf = (m: Mod): string[] => {
  const t = new Set(m.tags);
  if (/to Level of all/.test(m.text ?? '')) t.add('gem');
  return TAGS.map(([k]) => k).filter((k) => t.has(k));
};

/** The sum the page's script does: a modifier's weight over the whole pool's, tiers allowed at `level` only. */
export function chanceAt(mods: readonly { readonly tiers: readonly { readonly ilvl: number; readonly weight: number }[] }[], at: number, level: number, bestOnly = false): number {
  const w = (tiers: readonly { readonly ilvl: number; readonly weight: number }[]): number => tiers.reduce((s, t) => s + (t.ilvl <= level ? t.weight : 0), 0);
  const total = mods.reduce((s, m) => s + w(m.tiers), 0);
  const own = mods[at]!.tiers;
  return total > 0 ? w(bestOnly ? own.slice(0, 1) : own) / total : 0;
}

const ESSENCES = (essencesJson as { essences: { name: string; tiers: Record<string, string[]> }[] }).essences;
const GRADE: Record<string, string> = { LESSER: 'Lesser', NORMAL: '', GREATER: 'Greater', PERFECT: 'Perfect' };

/** A planner link on this base: aiming for a modifier's best tier, or with none picked yet. mods.js keeps it on the picked base and item level. */
export function planLink(baseId: string, modId?: string, baseName?: string): string {
  return `/?c=${encodeCraft({
    startMode: 'white', baseId, ...(baseName ? { baseName } : {}), level: DEFAULT_LEVEL, startText: '', targets: modId ? [{ modId, tierDisplay: 1 }] : [], runes: [],
    baseDiv: BASE_PLACEHOLDER_DIV, budgetDiv: '', spare: NEW_CRAFT_SPARE, split: 'auto', fracture: false, whittle: false,
  })}`;
}

function dataset(base: ItemBase): Dataset {
  const d = data();
  const assumed = base.assumedWeights === true;
  const mods: ModRow[] = [];
  for (const side of ['prefixes', 'suffixes'] as const) {
    for (const id of base.pools.normal[side]) {
      const m = d.mods.get(id);
      if (!m || m.tiers.length === 0 || !m.text) continue;
      const n = m.tiers.length;
      const words = wordsOf(m);
      const best = m.tiers[n - 1]!;
      const pAny = transmuteProbability(d, base, id, { level: DEFAULT_LEVEL });
      if (m.tiers.every((t) => t.weight <= 0)) continue;
      mods.push({
        id, side: side === 'prefixes' ? 'prefix' : 'suffix',
        label: fill(words, m.tiers[0]!, best), best: words.includes('#') ? bestNumbers(words, best) : best.ranges.map((r) => span(r[0]!, r[1]!)).join(' / '), bestIlvl: best.ilvl,
        tiers: m.tiers.map((t, i) => ({ tier: n - i, roll: rollOf(words, t), ilvl: t.ilvl, weight: t.weight, assumed: assumedTier(t) })).reverse(),
        tags: tagsOf(m), estimate: assumed || m.tiers.some(assumedTier),
        pAny, pBest: transmuteProbability(d, base, id, { level: DEFAULT_LEVEL, minTierIndex: n - 1 }),
        plan: planLink(base.id, id),
      });
    }
  }
  const des: DesRow[] = [];
  for (const side of ['prefixes', 'suffixes'] as const) {
    for (const id of base.pools.desecrated[side]) {
      const m = d.mods.get(id);
      if (!m || m.tiers.length === 0 || !m.text) continue;
      const best = m.tiers[m.tiers.length - 1]!;
      // The offer chance moves only where a tier of the draw opens, and a bone draws the ordinary modifiers beside the
      // desecrated ones: work it out at each level either kind has a tier at.
      const { normal, desecrated } = base.pools;
      const opens = [...new Set([1, ...[...normal.prefixes, ...normal.suffixes, ...desecrated.prefixes, ...desecrated.suffixes]
        .flatMap((x) => d.mods.get(x)?.tiers.map((t) => t.ilvl) ?? [])])].filter((l) => l >= 1 && l <= 100).sort((a, b) => a - b);
      const steps: [number, number][] = [];
      for (const l of opens) {
        // Ten digits: two modifiers of one weight sum the draw in a different order, so their chances can differ in the
        // last bits, and the page says "Each one: 1 in N" only where every chance is the same number.
        const p = Number(desecrationOfferChance(d, whiteItem(base, l), id, {}).toPrecision(10));
        if (steps.length === 0 || steps[steps.length - 1]![1] !== p) steps.push([l, p]);
      }
      des.push({ id, side: side === 'prefixes' ? 'prefix' : 'suffix', label: fill(wordsOf(m), best, best), ilvl: m.tiers[0]!.ilvl, steps });
    }
  }
  const ess: EssRow[] = [];
  for (const side of ['prefixes', 'suffixes'] as const) {
    for (const id of base.pools.essence[side]) {
      const m = d.mods.get(id);
      if (!m || m.tiers.length === 0 || !m.text) continue;
      const names = ESSENCES.flatMap((e) => Object.entries(e.tiers).filter(([, ids]) => ids.includes(id)).map(([g]) => `${GRADE[g] ?? ''} Essence of ${e.name}`.trim()));
      if (names.length === 0) continue;
      const best = m.tiers[m.tiers.length - 1]!;
      ess.push({ id, side: side === 'prefixes' ? 'prefix' : 'suffix', label: fill(wordsOf(m), m.tiers[0]!, best), essences: [...new Set(names)].join(', ') });
    }
  }
  mods.sort((a, b) => b.pAny - a.pAny || a.label.localeCompare(b.label));
  des.sort((a, b) => a.label.localeCompare(b.label));
  ess.sort((a, b) => a.label.localeCompare(b.label));
  return { pool: base.id, ...(base.genesis ? { genesis: base.genesis } : {}), mods, des, ess, assumed };
}

const RUNE = /^Rune(forged|mastered) /;
const sig = (b: ItemBase): string => JSON.stringify([b.pools.normal, b.pools.desecrated, b.pools.essence, b.genesis ?? null, b.assumedWeights ?? null]);

const ARMOUR_SLOTS: readonly (readonly [string, string, string])[] = [
  ['Body_Armours', 'body armour', 'body-armour'], ['Helmets', 'helmet', 'helmet'], ['Gloves', 'gloves', 'gloves'], ['Boots', 'boots', 'boots'],
];
const DEFENCES: readonly (readonly [string, string, string])[] = [
  ['str', 'Armour', 'armour'], ['dex', 'Evasion', 'evasion'], ['int', 'Energy Shield', 'energy-shield'],
  ['str_dex', 'Armour + Evasion', 'armour-evasion'], ['str_int', 'Armour + Energy Shield', 'armour-energy-shield'],
  ['dex_int', 'Evasion + Energy Shield', 'evasion-energy-shield'], ['str_dex_int', 'Armour + Evasion + Energy Shield', 'armour-evasion-energy-shield'],
];

/** The item strip: every kind, its word, the page it opens, and the base whose picture stands for it. */
export interface Kind { readonly kind: string; readonly word: string; readonly slug: string; readonly art?: string }

interface Spec { slug: string; name: string; plural: string; kind: string; variant?: string; pools: string[] }

function specs(d: PatchData): Spec[] {
  const ids = [...d.bases.keys()];
  const cat = (c: string): string[] => ids.filter((id) => d.bases.get(id)!.category === c);
  const out: Spec[] = [
    { slug: 'amulets', name: 'Amulet', plural: 'amulets', kind: 'Amulet', pools: cat('Amulets') },
    { slug: 'rings', name: 'Ring', plural: 'rings', kind: 'Ring', pools: cat('Rings') },
    { slug: 'belts', name: 'Belt', plural: 'belts', kind: 'Belt', pools: cat('Belts') },
  ];
  for (const [c, word, slug] of ARMOUR_SLOTS) {
    for (const [def, label, dslug] of DEFENCES) {
      const id = `${c}_${def}`;
      if (!d.bases.has(id)) continue;
      const plural = word.endsWith('s') ? word : `${word}s`;
      out.push({ slug: `${slug}-${dslug}`, name: `${label} ${word}`, plural: `${label} ${plural}`, kind: word[0]!.toUpperCase() + word.slice(1), variant: label, pools: [id] });
    }
  }
  for (const [def, label, dslug] of DEFENCES) {
    const id = `Shields_${def}`;
    if (d.bases.has(id)) out.push({ slug: `shield-${dslug}`, name: `${label} shield`, plural: `${label} shields`, kind: 'Shield', variant: label, pools: [id] });
  }
  const one = (c: string, slug: string, name: string, plural: string): void => { out.push({ slug, name, plural, kind: name, pools: cat(c) }); };
  one('Bucklers', 'bucklers', 'Buckler', 'bucklers');
  one('Foci', 'foci', 'Focus', 'foci');
  one('Quivers', 'quivers', 'Quiver', 'quivers');
  one('Wands', 'wands', 'Wand', 'wands');
  one('Sceptres', 'sceptres', 'Sceptre', 'sceptres');
  one('Staves', 'staves', 'Staff', 'staves');
  one('Quarterstaves', 'quarterstaves', 'Quarterstaff', 'quarterstaves');
  one('Bows', 'bows', 'Bow', 'bows');
  one('Crossbows', 'crossbows', 'Crossbow', 'crossbows');
  one('Spears', 'spears', 'Spear', 'spears');
  one('Daggers', 'daggers', 'Dagger', 'daggers');
  one('OneHand_Maces', 'one-hand-maces', 'One-hand mace', 'one-hand maces');
  one('OneHand_Swords', 'one-hand-swords', 'One-hand sword', 'one-hand swords');
  one('TwoHand_Maces', 'two-hand-maces', 'Two-hand mace', 'two-hand maces');
  one('TwoHand_Swords', 'two-hand-swords', 'Two-hand sword', 'two-hand swords');
  one('Talismans', 'talismans', 'Talisman', 'talismans');
  one('Traps', 'traps', 'Trap', 'traps');
  for (const id of cat('Jewels')) {
    const b = d.bases.get(id)!;
    const name = b.name;
    out.push({ slug: `jewel-${name.toLowerCase().replace(/[^a-z]+/g, '-')}`, name, plural: name.replace(/y$/, 'ie') + 's', kind: 'Jewel', variant: name, pools: [id] });
  }
  return out;
}

/** Every kind page, in the order the list page shows them. Tablets have no page (the Tablets tab covers them). */
export function kindPages(): KindPage[] {
  const d = data();
  return specs(d).map((s) => {
    const datasets: Dataset[] = [];
    const bySig = new Map<string, string>();
    const bases: BaseChip[] = [];
    for (const id of s.pools) {
      const b = d.bases.get(id)!;
      const k = sig(b);
      let pool = bySig.get(k);
      if (!pool) { pool = id; bySig.set(k, id); datasets.push(dataset(b)); }
      if (b.genesis) continue;
      for (const name of b.bases ?? []) {
        bases.push({
          id, name, pool, drop: (baseArt.drops as Record<string, number>)[name] ?? 1,
          implicits: (baseArt.implicits as Record<string, string[]>)[name] ?? [],
          prefixes: b.limits?.prefixes ?? 3, suffixes: b.limits?.suffixes ?? 3, ...(art(name) ? { art: art(name)! } : {}),
        });
      }
    }
    // Plain bases first, the best (highest drop level) leading; Runeforged and Runemastered ones, then bases that hold a
    // different number of prefixes and suffixes, after them.
    const rank = (b: BaseChip): number => (b.prefixes === 3 && b.suffixes === 3 ? 0 : 2) + (RUNE.test(b.name) ? 1 : 0);
    bases.sort((a, b) => rank(a) - rank(b) || b.drop - a.drop || a.name.localeCompare(b.name));
    return { slug: s.slug, name: s.name, plural: s.plural, kind: s.kind, ...(s.variant ? { variant: s.variant } : {}), datasets, bases };
  });
}

/** The item strip, one entry per kind, each opening its kind's first page. */
export function kinds(pages: readonly KindPage[]): Kind[] {
  const seen = new Map<string, Kind>();
  for (const p of pages) {
    if (seen.has(p.kind)) continue;
    const pic = p.bases.find((b) => b.art)?.art;
    seen.set(p.kind, { kind: p.kind, word: p.kind, slug: p.slug, ...(pic ? { art: pic } : {}) });
  }
  return [...seen.values()];
}
