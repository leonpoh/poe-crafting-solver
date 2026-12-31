import { describe, it, expect } from 'vitest';
import { withPrices } from '../test/simplePage.tsx';
import { cardProblems } from '../test/cardRules.ts';
import { runSolve, type SolveRequest } from '../lib/solve.ts';
import { LADDER_CARDS, walkOf, type WalkStep } from './words.ts';

// EVERY CARD OF REAL PLANS KEEPS THE RULES (cardRules.ts): the chances add up, a link opens the item it shows, an orb changes only
// what it can, an item holds no more than its base allows, a fractured mod stays on. No page is drawn, so all of a plan's cards
// are read, not the few a player clicks.
// Priced low, or no plan here plays a Fracturing Orb and its cards go unread.
const engine = withPrices({ fracturing: 20 }), locks = withPrices({ hinekora_lock: 3 });
const effort = { maxMillis: 120_000, maxNodes: 50, stepRoutes: false } as const;
const t = (base: string) => (name: string, tierDisplay: number) => ({ modId: `${base}/${name}`, tierDisplay });
const boots = t('Boots_dex'), wand = t('Wands'), ring = t('Rings');
const speed = boots('MovementVelocity', 4), fire = boots('FireResistance', 4), cold = boots('ColdResistance', 4);
const spell = wand('WandMoreSpellDamage', 6), cast = wand('IncreasedCastSpeed', 5);
const life = ring('IncreasedLife', 4), ringFire = ring('FireResistance', 4);

const CRAFTS: Record<string, SolveRequest> = {
  'boots from white': { kind: 'lab', from: { baseId: 'Boots_dex', level: 82 }, targets: [speed, fire], runes: [], baseCost: 20, effort },
  'boots, the second part': { kind: 'item', item: { baseId: 'Boots_dex', level: 82, rarity: 'rare', prefixes: [speed], suffixes: [] }, targets: [speed, fire, cold], runes: [], effort },
  'a wand that plays the Fracturing Orb': { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [spell, cast], runes: [], baseCost: 20, effort: { ...effort, fractureOrb: true } },
  'a held ring that can start over': { kind: 'lab', from: { item: { baseId: 'Rings', level: 82, rarity: 'rare', prefixes: [life], suffixes: [] } }, targets: [life, ringFire], runes: [], baseCost: 20, effort },
  'a held item with its mod fractured': { kind: 'item', item: { baseId: 'Boots_dex', level: 82, rarity: 'rare', prefixes: [{ ...speed, fractured: true }], suffixes: [] }, targets: [speed, fire], runes: [], effort },
  // A finish on another mod of the group than the goal is drawn with once said a Regal Orb landed two (2026-12-30).
  'boots where any of three suffixes will do': { kind: 'lab', from: { baseId: 'Boots_dex', level: 82 }, runes: [], baseCost: 20, effort, spare: { prefixes: 2, suffixes: 2 },
    targets: [speed, ...[boots('Dexterity', 5), boots('LifeRegeneration', 5), boots('LocalAttributeRequirements', 4)].map((x) => ({ ...x, slot: 1 }))] },
  'a ring behind Hinekora\'s Lock': { kind: 'lab', from: { baseId: 'Rings', level: 82 }, targets: [ring('IncreasedLife', 3), ring('FireResistance', 3)], runes: [], baseCost: 200, effort },
};

describe('the rules every step card keeps', () => {
  it.each(Object.entries(CRAFTS))('%s', (craft, req) => {
    const m = runSolve(/Lock/.test(craft) ? locks : engine, req).markov;
    const steps = walkOf(m, () => '', LADDER_CARDS).steps();
    expect(steps.length).toBeGreaterThan(4);
    const from = req.kind === 'item' ? req.item.baseId : 'item' in req.from ? req.from.item.baseId : req.from.baseId;
    expect(cardProblems(m, steps, engine.data.bases.get(from)!)).toEqual([]);
  }, 300_000);
});

describe('what the rules catch, on a real plan with one card made wrong', () => {
  const m = runSolve(engine, CRAFTS['boots, the second part']!).markov;
  const steps = walkOf(m, () => '', LADDER_CARDS).steps(), base = engine.data.bases.get('Boots_dex')!;
  type Result = WalkStep['otherwise'][number];
  /** The plan's cards with the first result that `pick` takes changed. */
  const wrong = (pick: (r: Result, s: WalkStep) => boolean, to: (r: Result, s: WalkStep) => Partial<Result>): string[] => {
    const at = steps.find((s) => s.otherwise.some((r) => pick(r, s)))!;
    expect(at, 'a result to change').toBeDefined();
    const i = at.otherwise.findIndex((r) => pick(r, at));
    return cardProblems(m, steps.map((s) => (s !== at ? s : { ...s, otherwise: s.otherwise.map((r, j) => (j === i ? { ...r, ...to(r, s) } : r)) })), base);
  };
  const goes = (r: Result) => r.after.move === undefined && r.after.end.k === 'step';
  const other = (r: Result) => steps.find((s) => s.node.key !== r.node?.key && !s.node.isGoal)!.node;

  it('a chance left out', () => { expect(wrong(() => true, (r) => ({ chance: r.chance / 2 })).join()).toMatch(/chances add up to/); });
  it('a picture of another item than the link opens', () => { expect(wrong(goes, (r) => ({ node: other(r) })).join()).toMatch(/shows another item than step/); });
  it('a sentence not made from the facts', () => { expect(wrong(goes, () => ({ then: 'you are done' })).join()).toMatch(/not made from its facts/); });
  it('a finished item that is not', () => { expect(wrong(goes, () => ({ did: { changes: [], done: true } })).join()).toMatch(/about being finished/); });
  it('a Fracturing Orb on a Magic item, or on one with three mods', () => {
    const craft = CRAFTS['a wand that plays the Fracturing Orb']!, wandBase = engine.data.bases.get('Wands')!, plan = runSolve(engine, craft).markov;
    const cards = walkOf(plan, () => '', LADDER_CARDS).steps(), at = cards.find((s) => /^Fracturing Orb/.test(s.label))!;
    const on = (node: Partial<WalkStep['node']>) => cardProblems(plan, cards.map((s) => (s === at ? { ...s, node: { ...s.node, ...node } } : s)), wandBase).join();
    expect(on({})).toBe('');
    expect(on({ rarity: 'magic' })).toMatch(/used on a magic item/);
    expect(on({ present: [], blocked: [], junkPrefixes: 2, junkSuffixes: 1 })).toMatch(/used on a rare item with 3 mods/);
  }, 300_000);
  it('more mods than the item can hold', () => {
    expect(wrong(goes, (r) => ({ node: { ...r.node!, junkSuffixes: 4 } })).join()).toMatch(/shows \d prefixes and \d suffixes/);
  });
  it('an orb that does more than it can', () => {
    expect(wrong((r, s) => goes(r) && /^(Chaos|Exalt|Annul)/.test(s.label), () => ({ did: { changes: [{ on: 'lands', as: 'junk', side: 'prefix', n: 3 }] } })).join()).toMatch(/changes more than one/);
  });
  it('a fractured mod that comes off', () => {
    const lost = steps.map((s) => ({ ...s, node: { ...s.node, fracturedTarget: '#% increased Movement Speed' } }));
    expect(cardProblems(m, lost, base).join()).toMatch(/lost the fractured #% increased Movement Speed/);
  });
});
