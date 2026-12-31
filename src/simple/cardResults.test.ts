import { describe, it, expect } from 'vitest';
import { limitsOf } from '../../packages/engine/src/item.ts';
import { runSolve, type SolveRequest } from '../lib/solve.ts';
import { cardSentences, leftEnglish } from '../test/leftEnglish.ts';
import { readCards, type ReadCard } from '../test/readCards.ts';
import { withPrices } from '../test/simplePage.tsx';
import { desecrationBoneFor } from '../../packages/engine/src/probability.ts';
import { setBoneKind } from './words.ts';
import { landedTexts, removedTexts } from './cardFacts.ts';
import type { Result } from './cardResults.ts';
import type { MiniLine } from './MiniCard.tsx';

// EVERY CARD OF REAL PLANS, READ AS THE PAGE READS IT. SimpleApp.everyLink.test.tsx clicks through a page for this; here nothing is
// drawn, so every result of every card is followed, in seconds.
// Priced low, or no plan here plays a Fracturing Orb and its cards go unread.
const engine = withPrices({ fracturing: 20 }), locks = withPrices({ hinekora_lock: 3 }), bones = withPrices({ desecrate: 1 });
const effort = { maxMillis: 120_000, maxNodes: 50, stepRoutes: false } as const;
const mod = (base: string, name: string, tierDisplay = 4) => ({ modId: `${base}/${name}`, tierDisplay });
const speed = mod('Boots_dex', 'MovementVelocity'), fire = mod('Boots_dex', 'FireResistance'), cold = mod('Boots_dex', 'ColdResistance');
const CRAFTS: Record<string, readonly [string, SolveRequest]> = {
  'boots from white': ['Boots_dex', { kind: 'lab', from: { baseId: 'Boots_dex', level: 82 }, targets: [speed, fire], runes: [], baseCost: 20, effort }],
  'boots, the second part': ['Boots_dex', { kind: 'item', item: { baseId: 'Boots_dex', level: 82, rarity: 'rare', prefixes: [speed], suffixes: [] }, targets: [speed, fire, cold], runes: [], effort }],
  'a wand that plays the Fracturing Orb': ['Wands', { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [mod('Wands', 'WandMoreSpellDamage', 6), mod('Wands', 'IncreasedCastSpeed', 5)], runes: [], baseCost: 20, effort: { ...effort, fractureOrb: true } }],
  'a ring behind Hinekora\'s Lock': ['Rings', { kind: 'lab', from: { baseId: 'Rings', level: 82 }, targets: [mod('Rings', 'IncreasedLife', 3), mod('Rings', 'FireResistance', 3)], runes: [], baseCost: 200, effort }],
  // A bone's "Grenade Skills have +1 Cooldown Uses" is a prefix, and takes the place of the suffix asked for.
  'a crossbow a bone can put a mod in the way of': ['Crossbows_cannon', { kind: 'item', item: { baseId: 'Crossbows_cannon', level: 82, rarity: 'rare', prefixes: [], suffixes: [mod('Crossbows_cannon', 'Dexterity')] }, targets: [mod('Crossbows_cannon', 'Dexterity'), mod('Crossbows_cannon', 'GrenadeCooldownUse', 3), mod('Crossbows_cannon', 'LocalColdDamage')], runes: [], effort }],
};
/** The move a craft is here for: a price that moves on would leave its cards unread. */
const PLAYS: Record<string, RegExp> = { 'a wand that plays the Fracturing Orb': /^Fracturing/, 'a ring behind Hinekora\'s Lock': /Hinekora/ };

/** An item's lines, whatever the card marks as new or gone, or notes about its level. */
const plain = (lines: readonly MiniLine[]): string[] => lines.filter((l) => !l.removed)
  .map((l) => `${l.side} ${l.k} ${l.t.replace(/ \([^()]*modifier level[^()]*\)$/, '')}${l.fractured ? ' fractured' : ''}${l.desecrated ? ' desecrated' : ''}`).sort();

/** Where a result's link opens, by the card's place on the page. */
const opens = (from: ReadCard, r: Result): string | undefined => {
  const to = from.card.dest(r);
  return to?.k === 'card' ? `${from.spot.split('-')[0]}-${to.row + 1}` : to?.k === 'spot' ? to.spot : to?.k === 'again' ? from.spot : undefined;
};

describe('every result of every card', () => {
  it.each(Object.entries(CRAFTS))('%s', (craft, [base, req]) => {
    const m = runSolve(/Lock/.test(craft) ? locks : /in the way/.test(craft) ? bones : engine, req).markov, caps = limitsOf(engine.data.bases.get(base));
    setBoneKind(desecrationBoneFor(engine.data.bases.get(base)!.category));
    const cards = readCards(engine, m, caps);
    if (PLAYS[craft]) expect([...cards.values()].some((c) => PLAYS[craft]!.test(c.step.label))).toBe(true);
    if (/in the way/.test(craft)) expect([...cards.values()].some(({ step }) => step.node.obstacles?.some((x) => /Cooldown/.test(x.text)))).toBe(true);
    const wrong: string[] = [];
    let followed = 0;
    for (const at of cards.values()) {
      const { card, spot, step } = at;
      // Two results that draw the same item, marks and all, go on to the same place: a player can't tell which one is theirs.
      const drawn = new Map<string, { what: string; to: string }>();
      const all = card.results.reduce((t, r) => t + r.p, 0);
      if (Math.abs(all - 1) > 1e-6) wrong.push(`${spot}: chances add up to ${all}`);
      for (const r of card.results) {
        const said = `${spot} (${step.use}), ${r.what}`;
        const { lines } = card.outcome(r);
        // A solver's own text has # for each number: a card fills in the ones asked for, in the item and in the recipe's words.
        const words = card.rowSaid(r, card.diffOf({ lines }, r, r.did));
        for (const t of [words, r.what, ...lines.map((l) => l.t)]) if (t.includes('#')) wrong.push(`${said}: says "${t}"`);
        for (const side of ['prefix', 'suffix'] as const) {
          const n = lines.filter((l) => l.side === side && !l.removed).length, max = side === 'prefix' ? caps.prefixes : caps.suffixes;
          if (n > max) wrong.push(`${said}: ${n} ${side}es`);
        }
        const dest = card.dest(r);
        if (!dest) { wrong.push(`${said}: leads nowhere`); continue; }
        if (dest.k === 'finished' && r.kind !== 'done') wrong.push(`${said}: "finished" on a result that is not`);
        const to = opens(at, r);
        const picture = JSON.stringify([r.by, card.outcome(r).rarity, card.diffOf({ lines }, r, r.did).map((l) => [l.t, l.note, l.side, l.blocks, l.desecrated, l.fractured, l.added, l.removed]).sort()]);
        const goes = `${dest.k} ${to ?? ''} ${r.fin?.flux ?? ''} ${r.then?.use ?? ''}`, was = drawn.get(picture);
        if (was && was.to !== goes) wrong.push(`${said}: draws the same item as "${was.what}", and goes to ${goes}, not ${was.to}`);
        drawn.set(picture, { what: r.what, to: goes });
        if (to === undefined) continue;
        const there = cards.get(to);
        if (!there) { wrong.push(`${said}: opens ${to}, which is no card`); continue; }
        // One that needs another move first opens the card after it, so its items differ.
        if (r.then) continue;
        followed++;
        const [mine, theirs] = [plain(lines), plain(there.card.linesOf(there.step.node))];
        if (mine.join('\n') !== theirs.join('\n')) wrong.push(`${said}: shows [${mine.join(', ')}] and opens ${to}, [${theirs.join(', ')}]`);
      }
    }
    expect(wrong).toEqual([]);
    // Every sentence is said whole in every language.
    expect(leftEnglish(cardSentences(cards.values()))).toEqual([]);
    expect(followed).toBeGreaterThan(5);
  }, 300_000);
});

describe('the same cards as a part of a longer craft', () => {
  const [base, req] = CRAFTS['boots from white']!;
  const m = runSolve(engine, req).markov, caps = limitsOf(engine.data.bases.get(base));
  const dests = (part: Parameters<typeof readCards>[4]) => [...readCards(engine, m, caps, undefined, part).values()].flatMap(({ card }) => card.results.map((r) => ({ r, to: card.dest(r), anew: card.anew(r) })));

  it('go on to the next part, or to the lock-in, where the last part shows the finished item', () => {
    const done = (part: Parameters<typeof readCards>[4]) => new Set(dests(part).filter(({ r }) => r.kind === 'done').map(({ to }) => to?.k));
    expect([done({}), done({ more: true }), done({ more: true, lockIn: true })]).toEqual([new Set(['finished']), new Set(['nextPart']), new Set(['lockIn'])]);
  });

  it('start over from the plan\'s first card where the part before makes the item again, and from this part\'s otherwise', () => {
    const over = (part: Parameters<typeof readCards>[4]) => new Set(dests(part).filter((x) => x.anew).map(({ to }) => (to?.k === 'startOver' ? to.first : to?.k)));
    expect([over({}), over({ redo: 'redo part 1' }), over({ redo: 'redo part 1', redoFromFirst: true })]).toEqual([new Set([false]), new Set([false]), new Set([true])]);
  });
});

// The plan draws every finish as one item. Where one of several mods will do, a Regal Orb that finished the item by adding a suffix
// nobody asked for read "Evasion and Stun Threshold lands, Evasion removed" at 94%: neither happened (2026-12-30).
describe('a finish where any of several mods will do', () => {
  it('says only what its own item gained and lost', () => {
    const any = (name: string, tierDisplay: number) => ({ ...mod('Boots_dex_int', name, tierDisplay), slot: 1 });
    const req: SolveRequest = { kind: 'lab', from: { baseId: 'Boots_dex_int', level: 82 }, runes: [], baseCost: 10, effort, spare: { prefixes: 2, suffixes: 2 }, targets: [
      any('LocalEvasionAndEnergyShieldAndStunThreshold', 4), any('LocalBaseEvasionRatingAndEnergyShield', 2), any('LocalEvasionAndEnergyShield', 2), mod('Boots_dex_int', 'ReducedChillDuration')] };
    const wrong: string[] = [];
    let finishes = 0;
    for (const { spot, step, card } of readCards(engine, runSolve(engine, req).markov, limitsOf(engine.data.bases.get('Boots_dex_int'))).values()) {
      const has = (list: readonly { text: string }[], text: string): boolean => list.some((x) => x.text === text);
      // A Regal Orb takes nothing off, on the card and in the plan's own words ("Show every outcome").
      if (/Regal/.test(step.use)) for (const o of [step, ...step.otherwise]) if (removedTexts(o.did, 'want').length > 0) wrong.push(`${spot} (${step.use}): the plan says ${removedTexts(o.did, 'want').join()} came off`);
      for (const r of card.results) {
        if (!r.fin) continue;
        finishes++;
        for (const t of landedTexts(r.did, 'want')) if (has(step.node.present, t) || !has(r.fin.node.present, t)) wrong.push(`${spot} (${step.use}), ${r.what}: ${t} did not land`);
        for (const t of removedTexts(r.did, 'want')) if (!has(step.node.present, t) || has(r.fin.node.present, t)) wrong.push(`${spot} (${step.use}), ${r.what}: ${t} did not come off`);
      }
    }
    expect(wrong).toEqual([]);
    expect(finishes).toBeGreaterThan(20);
  }, 300_000);
});

// The plan draws all its finished items as one, holding one mod of the group: the others are on no item of it, and the recipe said
// "+(26–30)% to Lightning Resistance lands, +X% to Lightning Resistance lands" (2026-12-30).
it('a group\'s mod that only finishes the item is said once, with its numbers', () => {
  const slot = { slot: 1, need: 2 }, all = ['FireResistance', 'ColdResistance', 'LightningResistance'].map((n) => ({ ...mod('Foci', n), ...slot }));
  const m = runSolve(engine, { kind: 'item', item: { baseId: 'Foci', level: 82, rarity: 'rare', prefixes: [], suffixes: [mod('Foci', 'FireResistance', 2)] }, targets: all, runes: [], effort }).markov;
  const cards = readCards(engine, m, limitsOf(engine.data.bases.get('Foci')), { base: 'Focus', wanted: (t) => [t.replace(/X/g, '(26–30)')] });
  const said = [...cards.values()].flatMap(({ card }) => card.results.map((r) => ({ what: r.what, row: card.rowSaid(r, card.diffOf(card.outcome(r), r, r.did)) })));
  expect(said.some((x) => /Lightning Resistance lands$/.test(x.row))).toBe(true);
  expect(said.filter((x) => /X/.test(`${x.what} ${x.row}`) || x.row.split('(26–30)% to Lightning Resistance lands').length > 2)).toEqual([]);
}, 120_000);

// A mod in the way and plain junk are both drawn "Junk suffix": a Chaos Orb that took one off as the other landed said so in words and
// marked nothing on the item (2026-12-30).
it('one unwanted mod gone and another landed on the same side are marked on the item', () => {
  const req: SolveRequest = { kind: 'lab', from: { baseId: 'Crossbows', level: 80 }, runes: [], baseCost: 20, effort, spare: { prefixes: 3, suffixes: 0 },
    targets: [mod('Crossbows', 'Desecrated_GrenadeCooldownUse', 1), mod('Crossbows', 'Dexterity', 6), mod('Crossbows', 'LocalAttributeRequirements', 4)] };
  const seen: string[] = [];
  for (const { spot, card } of readCards(engine, runSolve(engine, req).markov, limitsOf(engine.data.bases.get('Crossbows'))).values()) for (const r of card.results) {
    if (!/^unwanted suffix removed \(.*\), unwanted suffix lands$/.test(r.what)) continue;
    const marked = card.diffOf(card.outcome(r), r, r.did).filter((l) => l.added || l.removed);
    seen.push(`${spot}: ${marked.map((l) => `${l.side} ${l.added ? 'new' : 'removed'}`).sort().join(', ')}`);
  }
  expect(seen.length).toBeGreaterThan(0);
  expect(seen.filter((x) => !/: suffix new, suffix removed$/.test(x))).toEqual([]);
}, 120_000);

// "Anything except mods I don't want": the solver counts the okay mods and does not follow one, so the bone's was another number on the next
// item, and one Chaos Orb was drawn taking two mods off and landing two, a desecrated one among them (2026-12-31).
it('an orb on an item of okay mods marks the mods it moved, and no more', () => {
  const okay = ['LocalEvasionRatingIncreasePercent', 'LocalEvasionAndStunThreshold', 'ThornsPhysicalDamage', 'LocalEvasionRating'].map((n) => ({ ...mod('Bucklers', n, 8), slot: 1, need: 2, okay: true as const }));
  const req: SolveRequest = { kind: 'lab', from: { baseId: 'Bucklers', level: 82 }, runes: [], baseCost: 100, effort, targets: [mod('Bucklers', 'IncreasedLife', 2), ...okay] };
  let read = 0;
  const wrong: string[] = [];
  for (const { spot, step, card } of readCards(bones, runSolve(bones, req).markov, limitsOf(engine.data.bases.get('Bucklers'))).values()) {
    if (!/^(?:Chaos|Exalt|Annul)/.test(step.label) || /Greater Exaltation/.test(step.label)) continue;
    for (const r of card.results) {
      const lines = card.diffOf(card.outcome(r), r, r.did), [on, off] = [lines.filter((l) => l.added), lines.filter((l) => l.removed)];
      if (step.node.desecratedTarget) read++;
      if (on.length > 1 || off.length > 1 || on.some((l) => l.desecrated)) wrong.push(`${spot} (${step.label}), ${r.what}: new ${on.map((l) => l.t).join()}, removed ${off.map((l) => l.t).join()}`);
    }
  }
  expect(wrong).toEqual([]);
  expect(read).toBeGreaterThan(3);
}, 120_000);
