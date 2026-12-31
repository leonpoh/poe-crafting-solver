// The benchmark's COVERAGE crafts: small crafts, each on a test price sheet of its own (the pinned sheet with a
// few prices changed or moves excluded), chosen so that between them every move variant the true-cost solver can
// play is played: every orb at every strength, every omen, every bone, Essences, Perfect Essences and liquid
// emotions, the Fracturing Orb, Hinekora's Lock on each orb it can preview, and starting over. A speed-up is
// proved on a move only where some plan plays it (the maintainer's rule, 2026-12-04: a speed-up is a straight
// improvement on every craft, whatever it uses). THE PRICES HERE ARE NOT REAL: they are set so a move pays.
//
// `MOVES` lists every variant; `movesOf` names the variants a plan's move plays. `compare` (speed-bench.mts) fails
// when a variant no checked row plays is left (a new move added to the solver belongs in `MOVES` and a case).
import type { Prices } from '../packages/optimizer/src/cost.ts';
import type { SolveRequest } from '../src/lib/solve.ts';
import { restartable } from '../src/simple/restartStep.ts';

/** Every move variant of the true-cost solver (markovActions.ts `McAction`). */
export const MOVES = [
  'transmute:base', 'transmute:greater', 'transmute:perfect', 'augment:base', 'augment:greater', 'augment:perfect',
  'regal:base', 'regal:greater', 'regal:perfect', 'alchemy',
  'exalt:base', 'exalt:greater', 'exalt:perfect', 'exalt:side omen', 'exalt:Greater Exaltation', 'exalt:catalysts',
  'annul', 'annul:side omen', 'annul:Light',
  'chaos', 'chaos:Erasure', 'chaos:Whittling', 'chaos:Whittling:greater', 'chaos:Whittling:perfect',
  'bone:preserved', 'bone:ancient', 'bone:gnawed', 'bone:altered collarbone', 'bone:boss omen', 'bone:Necromancy',
  'bone:Abyssal Echoes', 'bone:on Abyssal Mark', 'bone:on a full item',
  'essence', 'perfect essence', 'perfect essence:Crystallisation', 'perfect essence:liquid emotion',
  'fracture', 'forgemark', 'bloodmark', 'Lock:exalt', 'Lock:chaos', 'Lock:annul', 'Lock:fracture', 'Lock:perfect-essence', 'restart',
] as const;
export type Move = (typeof MOVES)[number];

interface A {
  currency: string; strength?: string; side?: string; double?: boolean; light?: boolean; whittle?: boolean;
  ancient?: boolean; gnawed?: boolean; altered?: boolean; boss?: string; echoes?: boolean; mark?: boolean; over?: number; via?: string;
  orb?: A; catalyst?: unknown; alsoOn?: unknown[];
}
/** The variants one move plays (a move key: the action as JSON, without its cost). */
export function movesOf(kind: string): string[] {
  const a = JSON.parse(kind) as A;
  const c = a.currency;
  switch (c) {
    case 'transmute': case 'augment': case 'regal': return [`${c}:${a.strength ?? 'base'}`];
    // Several Forgemarks reforged at once: off in every plan since 2026-12-16, so not a variant of their own in MOVES.
    case 'forgemark': return [c];
    case 'alchemy': case 'fracture': case 'bloodmark': case 'restart': case 'essence': return [c];
    case 'exalt': return [`exalt:${a.strength ?? 'base'}`, ...(a.side ? ['exalt:side omen'] : []), ...(a.double ? ['exalt:Greater Exaltation'] : []), ...(a.catalyst ? ['exalt:catalysts'] : [])];
    case 'annul': return [a.light ? 'annul:Light' : a.side ? 'annul:side omen' : 'annul'];
    case 'chaos': return [a.whittle ? `chaos:Whittling${a.strength ? `:${a.strength}` : ''}` : a.side ? 'chaos:Erasure' : 'chaos'];
    case 'desecrate': return [
      `bone:${a.ancient ? 'ancient' : a.gnawed ? 'gnawed' : a.altered ? 'altered collarbone' : 'preserved'}`,
      ...(a.boss ? ['bone:boss omen'] : []), ...(a.side ? ['bone:Necromancy'] : []),
      ...(a.echoes ? ['bone:Abyssal Echoes'] : []), ...(a.mark ? ['bone:on Abyssal Mark'] : []), ...(a.over !== undefined ? ['bone:on a full item'] : []),
    ];
    case 'perfect-essence': return [a.via ? 'perfect essence:liquid emotion' : 'perfect essence', ...(a.side ? ['perfect essence:Crystallisation'] : [])];
    case 'lock': return [`Lock:${a.orb?.currency ?? '?'}`];
    default: return [`unknown:${c}`];
  }
}

const effort = { maxMillis: Infinity, maxNodes: 200, maxSweeps: 10_000_000, solver: 'policy' as const, fractureOrb: true };
/** Several Forgemarks reforged at once are off in every plan since 2026-12-16 (one mark per reforge, the maintainer's
 * call); kept, inactive, and still built here (the `forgemarks` case) so the Rust's outcomes stay checked against the
 * TypeScript's (rustSpaceShadow.test.ts). With marks only on a fresh base, this craft's plan no longer plays them. */
const severalMarks = { ...effort, severalForgemarks: true };
type Target = { readonly modId: string; readonly tierDisplay?: number };
const t = (base: string, tier?: number) => (id: string): Target => ({ modId: `${base}/${id}`, ...(tier === undefined ? {} : { tierDisplay: tier }) });
const STRENGTHS = ['transmute', 'augment', 'regal'];
/** Exclude every add strength but `keep` (and Alchemy, which would stand in for them). */
const onlyAdds = (keep: 'base' | 'greater' | 'perfect'): string[] => [
  'alchemy',
  ...STRENGTHS.flatMap((c) => (['base', 'greater', 'perfect'] as const).filter((s) => s !== keep).map((s) => (s === 'base' ? c : `${c}_${s}`))),
];
/** The slow gated moves, left out where a case is not about them. */
const NO_GATED = ['fracturing', 'OmenofWhittling', 'hinekora_lock'];

export interface Case {
  readonly name: string;
  /** What it is there to play, in words. */
  readonly why: string;
  // eslint-disable-next-line no-unused-vars -- a parameter name in a type, which base no-unused-vars misreads
  readonly prices: (sheet: Prices) => Prices;
  // eslint-disable-next-line no-unused-vars -- a parameter name in a type, which base no-unused-vars misreads
  readonly req: (divine: number) => SolveRequest;
}
const set = (currency: Record<string, number> = {}, omens: Record<string, number> = {}, bones: Record<string, number> = {}) =>
  (p: Prices): Prices => ({ ...p, currency: { ...p.currency, ...currency }, omens: { ...p.omens, ...omens }, bones: { ...p.bones, ...bones } });

const amulet = t('Amulets', 2);
const white = (baseId: string, level: number, targets: Target[], excluded: string[], spare = { prefixes: 2, suffixes: 2 }) =>
  (div: number): SolveRequest => ({ kind: 'lab', from: { baseId, level }, targets, effort, spare, excluded, baseCost: div }) as unknown as SolveRequest;
const held = (baseId: string, level: number, prefixes: Target[], suffixes: Target[], targets: Target[], excluded: string[], spare = { prefixes: 0, suffixes: 0 }, eff: object = effort, rarity = 'rare') =>
  (): SolveRequest => ({ kind: 'item', item: { baseId, level, rarity, prefixes, suffixes }, targets, effort: eff, spare, excluded }) as unknown as SolveRequest;

const wandT1 = t('Wands', 1);
/** The benchmark Wand's step 2 (speed-bench.mts `wand`, prefixes first), held with its prefix, nothing excluded. */
const wandHeld = held('Wands', 82, [wandT1('WandMoreSpellDamage')], [], [wandT1('WandMoreSpellDamage'), wandT1('IncreasedCastSpeed')], [], { prefixes: 2, suffixes: 2 });

export const CASES: readonly Case[] = [
  { name: 'adds-base', why: 'Transmute, Augment, Regal at base strength', prices: set({ augment: 0.001, exalt: 1000, exalt_greater: 1000, exalt_perfect: 1000 }),
    req: white('Amulets', 82, [amulet('IncreasedLife'), amulet('FireResistance'), amulet('ColdResistance')], [...onlyAdds('base'), ...NO_GATED], { prefixes: 2, suffixes: 1 }) },
  { name: 'adds-greater', why: 'Transmute, Augment, Regal at Greater strength', prices: (p) => p,
    req: white('Amulets', 82, [amulet('IncreasedLife'), amulet('FireResistance')], [...onlyAdds('greater'), ...NO_GATED]) },
  { name: 'adds-perfect', why: 'Transmute, Augment, Regal at Perfect strength', prices: (p) => p,
    req: white('Amulets', 82, [amulet('IncreasedLife'), amulet('FireResistance')], [...onlyAdds('perfect'), ...NO_GATED]) },
  { name: 'augment', why: 'an Orb of Augmentation at base strength, on a held Magic item (every Exalt priced out)', prices: set({ augment: 0.001, exalt: 1000, exalt_greater: 1000, exalt_perfect: 1000 }),
    req: held('Amulets', 82, [amulet('IncreasedLife')], [], [amulet('IncreasedLife'), amulet('FireResistance')], [...onlyAdds('base'), ...NO_GATED], { prefixes: 2, suffixes: 2 }, effort, 'magic') },
  { name: 'alchemy', why: 'an Orb of Alchemy (no Transmute)', prices: set({ alchemy: 0.1 }),
    req: white('Amulets', 82, [amulet('IncreasedLife'), amulet('FireResistance')], ['transmute', 'transmute_greater', 'transmute_perfect', ...NO_GATED]) },
  { name: 'essence', why: 'a regular Essence (an Essence-only target on a Wand)', prices: (p) => p,
    req: white('Wands', 82, [t('Wands', 2)('WandMoreSpellDamage'), t('Wands', 1)('Essence_IncreasedCastSpeed')], NO_GATED) },
  { name: 'side-omens', why: 'Sinistral/Dextral Annulment and Erasure, Crystallisation', prices: set({ annul: 400, chaos: 300 }, {
    OmenofSinistralAnnulment: 1, OmenofDextralAnnulment: 1, OmenofSinistralErasure: 1, OmenofDextralErasure: 1,
    OmenofSinistralCrystallisation: 1, OmenofDextralCrystallisation: 1 }),
    req: held('Amulets', 82, [amulet('IncreasedLife'), amulet('IncreasedMana')], [amulet('ColdResistance'), amulet('Dexterity')],
      [amulet('IncreasedLife'), amulet('FireResistance')], NO_GATED, { prefixes: 2, suffixes: 2 }) },
  { name: 'whittling-strengths', why: 'Greater and Perfect Chaos with the Omen of Whittling', prices: set({ chaos_greater: 70, chaos_perfect: 90 }, { OmenofWhittling: 1 }),
    req: held('Wands', 82, [t('Wands', 1)('WandMoreSpellDamage')], [], [t('Wands', 1)('WandMoreSpellDamage'), t('Wands', 1)('IncreasedCastSpeed')], ['fracturing', 'hinekora_lock'], { prefixes: 2, suffixes: 2 }) },
  { name: 'lock-orbs', why: "Hinekora's Lock on an Exalt, a Chaos Orb and a Perfect Essence", prices: set({ hinekora_lock: 1 }),
    req: held('Wands', 82, [t('Wands', 1)('WandMoreSpellDamage')], [], [t('Wands', 1)('WandMoreSpellDamage'), t('Wands', 1)('IncreasedCastSpeed')], ['annul', 'fracturing', 'OmenofWhittling'], { prefixes: 2, suffixes: 2 }) },
  { name: 'lock-essence', why: "Hinekora's Lock on a Perfect Essence (suffixes full of junk; no Chaos Orb or Annulment)", prices: set({ hinekora_lock: 1 }),
    req: held('Wands', 82, [t('Wands', 1)('WandMoreSpellDamage')], [t('Wands', 1)('Intelligence'), t('Wands', 1)('ManaRegeneration'), t('Wands', 1)('ShockChanceIncrease')],
      [t('Wands', 1)('WandMoreSpellDamage'), t('Wands', 1)('PerfectEssence_IncreasedCastSpeed')], ['annul', 'chaos', 'fracturing', 'OmenofWhittling'], { prefixes: 2, suffixes: 2 }) },
  // Since the Lock's fallback is valued as played (2b1d70c, 2026-12-16), no other case previews an Annulment.
  { name: 'lock-annul', why: "Hinekora's Lock on an Annulment (both sides full, junk beside each wanted mod; no Chaos Orb, the Exalts priced out)", prices: set({ hinekora_lock: 1, exalt: 1000, exalt_greater: 1000, exalt_perfect: 1000 }),
    req: held('Wands', 82, [t('Wands', 1)('WandMoreSpellDamage'), t('Wands', 1)('IncreasedMana'), t('Wands', 1)('DamageGainedAsFire')],
      [t('Wands', 1)('IncreasedCastSpeed'), t('Wands', 1)('Intelligence'), t('Wands', 1)('ManaRegeneration')],
      [t('Wands', 1)('WandMoreSpellDamage'), t('Wands', 1)('IncreasedCastSpeed')], ['chaos', 'fracturing', 'OmenofWhittling'], { prefixes: 1, suffixes: 1 }) },
  { name: 'catalysts', why: 'Exalts under the Omen of Catalysing Exaltation, the two at once of Greater Exaltation built beside them (catalysts and both omens at 0.1 ex here)',
    prices: set({ 'catalyst:xophs': 0.1, 'catalyst:tuls': 0.1 }, { OmenofCatalysingExaltation: 0.1, OmenofGreaterExaltation: 0.1 }),
    req: held('Rings', 82, [], [t('Rings', 1)('FireResistance')], [t('Rings', 1)('FireResistance'), t('Rings', 1)('ColdResistance')], NO_GATED, { prefixes: 2, suffixes: 2 }) },
  { name: 'ancient', why: 'an Ancient bone (priced at 1 ex here)', prices: set({}, {}, { jawbone_ancient: 1, rib_ancient: 1, collarbone_ancient: 1 }),
    req: held('Wands', 82, [t('Wands', 1)('WandMoreSpellDamage')], [], [t('Wands', 1)('WandMoreSpellDamage'), t('Wands', 1)('IncreasedCastSpeed')], NO_GATED, { prefixes: 2, suffixes: 2 }) },
  { name: 'gnawed', why: 'a Gnawed bone (item level 64 or lower)', prices: set({}, {}, { jawbone_gnawed: 0.5, rib_gnawed: 0.5, collarbone_gnawed: 0.5 }),
    req: held('Wands', 60, [t('Wands', 3)('WandMoreSpellDamage')], [], [t('Wands', 3)('WandMoreSpellDamage'), t('Wands', 3)('IncreasedCastSpeed')], NO_GATED, { prefixes: 2, suffixes: 2 }) },
  { name: 'full-bone', why: 'a bone on a full item, which takes a random mod off first (the Necromancy and boss omens at 0.1 ex here)', prices: set({}, { OmenofDextralNecromancy: 0.1, OmenofSinistralNecromancy: 0.1, OmenoftheSovereign: 0.1 }),
    req: held('Rings', 82, [t('Rings', 1)('IncreasedLife'), t('Rings', 1)('IncreasedMana'), t('Rings', 1)('EvasionRating')],
      [t('Rings', 1)('FireResistance'), t('Rings', 1)('Strength'), t('Rings', 1)('Dexterity')],
      [t('Rings', 1)('IncreasedLife'), t('Rings', 1)('ColdResistance')], NO_GATED, { prefixes: 2, suffixes: 2 }) },
  { name: 'forgemark', why: 'a Forgemark (Crimson Iron, item level 64 or lower, priced at 0.01 ex here)', prices: set({ 'forgemark:iron': 0.01 }),
    // Restartable: a mark can lock junk, and a craft that cannot start over never risks that (`worthWeighing`).
    req: (div) => restartable(held('Wands', 60, [t('Wands', 3)('WandMoreSpellDamage')], [], [t('Wands', 3)('WandMoreSpellDamage'), t('Wands', 3)('IncreasedCastSpeed')],
      ['OmenofWhittling', 'hinekora_lock'], { prefixes: 2, suffixes: 2 })(), 2 * div)! },
  { name: 'forgemarks', why: 'several Perfect Forgemarks reforged at once, built but no longer played (two wanted prefixes below their tier, suffixes full, the marks priced at 0.001 ex here)',
    prices: set({ 'forgemark:iron_perfect': 0.001 }),
    req: (div) => restartable(held('Wands', 82, [t('Wands', 11)('IncreasedMana'), t('Wands', 6)('DamageGainedAsFire')],
      [t('Wands', 1)('Intelligence'), t('Wands', 1)('ManaRegeneration'), t('Wands', 1)('IncreasedCastSpeed')],
      [t('Wands', 4)('IncreasedMana'), t('Wands', 2)('DamageGainedAsFire'), t('Wands', 1)('Intelligence'), t('Wands', 1)('ManaRegeneration'), t('Wands', 1)('IncreasedCastSpeed')],
      ['OmenofWhittling', 'hinekora_lock'], { prefixes: 1, suffixes: 0 }, severalMarks)(), 0.01 * div)! },
  { name: 'bloodmark', why: 'a Bloodvial (a Bloodforged target on a Ring, Rithva priced at 20 ex here)', prices: set({ 'bloodmark:rithva': 20 }),
    req: (div) => restartable(held('Rings', 82, [t('Rings', 2)('IncreasedLife')], [],
      [t('Rings', 2)('IncreasedLife'), t('Rings', 1)('Blood_MarakethRingWindSkillLevel1')], NO_GATED, { prefixes: 2, suffixes: 2 })(), 2 * div)! },
  { name: 'altered', why: 'an Altered Collarbone (an otherworldly target on a Ring)', prices: set({}, {}, { collarbone_altered: 50 }),
    req: held('Rings', 82, [t('Rings', 2)('IncreasedLife')], [t('Rings', 2)('FireResistance')],
      [t('Rings', 2)('IncreasedLife'), t('Rings', 2)('FireResistance'), t('Rings', 1)('Altered_RingMinionCooldownRecovery')], NO_GATED) },
  { name: 'boss', why: 'a boss omen on a bone (a desecrated target on a Wand)', prices: (p) => p,
    req: held('Wands', 82, [], [t('Wands', 2)('IncreasedCastSpeed')], [t('Wands', 1)('Desecrated_WeaponDamageTypePrefix'), t('Wands', 2)('IncreasedCastSpeed')], NO_GATED, { prefixes: 1, suffixes: 1 }) },
  { name: 'emotion', why: 'a liquid emotion on a Jewel', prices: set({ 'emotion:Liquid Paranoia': 5 }),
    req: held('Jewels_ruby', 82, [t('Jewels', 1)('JewelBlock')], [t('Jewels', 1)('JewelKnockback'), t('Jewels', 1)('JewelIncreasedDuration')], [t('Jewels', 1)('JewelAttackDamage')], NO_GATED, { prefixes: 1, suffixes: 2 }) },
  // The benchmark Wand on the coverage sheet's two changes (prices-coverage): the Lock previews a Fracturing Orb
  // and an Annulment there, and plain Chaos with Whittling pays.
  { name: 'wand-held', why: "Hinekora's Lock on a Fracturing Orb and an Annulment; Chaos with Whittling",
    prices: (p) => set({ hinekora_lock: 3 * (p.currency.divine ?? 0) }, { OmenofWhittling: 300 })(p), req: wandHeld },
  { name: 'wand-restart', why: 'starting over on a new base, and the Fracturing Orb (a restart at 53 div, about step 1 and a base)', prices: (p) => p,
    req: (div) => restartable(wandHeld(), 53 * div)! },
];
