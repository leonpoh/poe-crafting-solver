import { describe, expect, it } from 'vitest';
import type { EngineBaseMods, EngineMarkovResult, EngineMod, EnginePolicyNode } from '../lib/engineTypes.ts';
import type { SolveRequest } from '../lib/solve.ts';
import type { WalkStep } from './words.ts';
import { canStartOver, fractureAsked, fractureCandidates, holdsFracture, itemWith, lockCost, lockRequests, orbLostAfter, orbTakes, slotsOf, verdictOf, withoutOrb } from './fracture.ts';

// A four-mod Rare holding one wanted mod: the item the "Fracture here?" check asks about.
const node = (extra: Partial<EnginePolicyNode> = {}): EnginePolicyNode => ({
  key: 'k', present: [{ text: '#% increased Spell Damage', type: 'prefix' }], blocked: [], junkPrefixes: 1, junkSuffixes: 2,
  rarity: 'rare', isStart: false, isGoal: false, depth: 1, expectedCost: 10, visitRate: 1, action: 'Annul', ...extra,
});
const step = (n: EnginePolicyNode): WalkStep => ({
  n: 1, node: n, onRoute: true, label: 'Annul', have: '', use: '', hope: '', chance: 1, finishes: false, next: '', did: { changes: [] }, after: { end: { k: 'keep' } }, otherwise: [],
});
const req = (fractured: boolean, kind: 'item' | 'lab'): SolveRequest => {
  const item = {
    baseId: 'Wands', level: 82, rarity: 'rare' as const,
    prefixes: [{ modId: 'SpellDamage', tierDisplay: 1, ...(fractured ? { fractured: true } : {}) }], suffixes: [],
  };
  return kind === 'item' ? { kind: 'item', item, targets: [] } : { kind: 'lab', from: { item }, targets: [] };
};

describe('fractureCandidates', () => {
  it('asks about a plain four-mod Rare holding a wanted mod', () => {
    expect(fractureCandidates([step(node())])).toHaveLength(1);
  });
  // An item holds one fractured modifier at most: the engine offers no orb on one (markovFracture.ts
  // `fractureOffered`). A plan that already played the orb reaches four-mod items with the lock on them, and
  // the check offered to fracture them again, pricing the item "as it is" without its lock.
  it('never asks about an item the plan already fractured', () => {
    expect(fractureCandidates([step(node({ fracturedTarget: '#% increased Spell Damage' }))])).toEqual([]);
    expect(fractureCandidates([step(node({ fracturedJunk: 'suffix' }))])).toEqual([]);
  });
  // 1.0 (patch notes 1.0.0): a desecrated modifier cannot be fractured, and the orb needs four it can lock. A four-mod
  // item holding the bone's mod has three, so the orb cannot be played on it; the check still priced a verdict, one of
  // its four "locks" being the desecrated mod, a lock the game never makes (markovActions.ts `fractureOutcomes`).
  it('never asks about a four-mod item holding the mod a Desecration placed (1.0)', () => {
    expect(fractureCandidates([step(node({ desecratedJunk: 'suffix' }))])).toEqual([]);
    expect(fractureCandidates([step(node({ desecratedTarget: '#% increased Spell Damage' }))])).toEqual([]);
  });
});

describe('holdsFracture', () => {
  // Fracture first's steps 1 and 2 start from a fractured Rare: every item of their plans keeps that lock.
  it('is true for a step that starts from an item holding a fractured mod', () => {
    expect(holdsFracture(req(true, 'item'))).toBe(true);
    expect(holdsFracture(req(true, 'lab'))).toBe(true);
  });
  it('is false for an item without one, and for a white base', () => {
    expect(holdsFracture(req(false, 'item'))).toBe(false);
    expect(holdsFracture(req(false, 'lab'))).toBe(false);
    expect(holdsFracture({ kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [] })).toBe(false);
  });
});

describe('fractureAsked', () => {
  // A step the player solved without the Fracturing Orb (the craft form's option left off, the default since
  // 2026-12-16, or the orb listed as a currency they don't have) must not offer it on its cards: until then the
  // "Fracture here?" checks ran on a split craft's step 2 all the same, and could say to fracture.
  it('is false when the step left the Fracturing Orb out', () => {
    expect(fractureAsked({ ...req(false, 'item'), excluded: ['fracturing'] })).toBe(false);
    expect(fractureAsked({ ...req(false, 'lab'), excluded: ['OmenofWhittling', 'fracturing', 'forgemark'] })).toBe(false);
  });
  it('is true for a held item without a fractured mod that may take the orb', () => {
    expect(fractureAsked(req(false, 'item'))).toBe(true);
    expect(fractureAsked({ ...req(false, 'lab'), excluded: ['OmenofWhittling'] })).toBe(true);
  });
  it('is false for a white base, where the plan starts over instead, and for an item already fractured', () => {
    expect(fractureAsked({ kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [] })).toBe(false);
    expect(fractureAsked(req(true, 'item'))).toBe(false);
  });
});

// The item a plan's state stands for, rebuilt for the check's solves. A state whose Desecration is spent (on
// junk or on a wanted mod) was rebuilt without the mark, so the check priced an item that could still be
// desecrated — the bone back for free — both as it is and with each lock.
describe('slotsOf / itemWith', () => {
  const mod = (id: string, type: 'prefix' | 'suffix', family: string): EngineMod => ({
    id, text: `${id} text`, type, family, source: 'normal', tiers: [
      { display: 1, name: `${id}2`, ilvl: 60, label: 'T1', range: '' },
      { display: 2, name: `${id}1`, ilvl: 1, label: 'T2', range: '' },
    ],
  } as unknown as EngineMod);
  const mods: EngineBaseMods = {
    prefixes: [mod('SpellDamage', 'prefix', 'sd'), mod('Mana', 'prefix', 'mana'), mod('Fire', 'prefix', 'fire')],
    suffixes: [mod('CastSpeed', 'suffix', 'cs'), mod('Int', 'suffix', 'int'), mod('Dex', 'suffix', 'dex')],
  };
  const targets = [{ modId: 'SpellDamage', tierDisplay: 1 }];
  const textOf = (id: string): string => (id === 'SpellDamage' ? '#% increased Spell Damage' : `${id} text`);
  const marked = (n: EnginePolicyNode): string[] => {
    const slots = slotsOf(n, targets, mods, textOf);
    if (!slots) return ['no slots'];
    const item = itemWith(slots, 'Wands', 82, null);
    return [...item.prefixes.map((m) => ['prefix', m] as const), ...item.suffixes.map((m) => ['suffix', m] as const)]
      .filter(([, m]) => m.desecrated === true).map(([side, m]) => `${side}:${m.modId}`);
  };

  it('keeps no mark on an item whose Desecration is unspent', () => {
    expect(marked(node())).toEqual([]);
  });
  it('marks one junk mod of the side the bone placed junk on', () => {
    const got = marked(node({ desecratedJunk: 'suffix' }));
    expect(got).toHaveLength(1);
    expect(got[0]).toMatch(/^suffix:/);
    expect(marked(node({ desecratedJunk: 'prefix' }))).toEqual(['prefix:Mana']);
  });
  it('marks the wanted mod the bone placed', () => {
    expect(marked(node({ desecratedTarget: '#% increased Spell Damage' }))).toEqual(['prefix:SpellDamage']);
  });
  it('carries the mark through a lock on that same mod', () => {
    const slots = slotsOf(node({ desecratedJunk: 'prefix' }), targets, mods, textOf)!;
    const at = slots.findIndex((s) => s.kind === 'junk' && s.side === 'prefix');
    const item = itemWith(slots, 'Wands', 82, at);
    expect(item.prefixes.find((m) => m.modId === 'Mana')).toMatchObject({ desecrated: true, fractured: true });
  });
  // The check's own gate (useFracture.ts): four mods the orb can lock. The bone's mod, marked or a desecrated-pool
  // wanted mod, is not one of them (1.0).
  it('takes the orb only with four mods it can lock', () => {
    expect(orbTakes(slotsOf(node(), targets, mods, textOf)!, mods)).toBe(true);
    expect(orbTakes(slotsOf(node({ desecratedJunk: 'prefix' }), targets, mods, textOf)!, mods)).toBe(false);
    expect(orbTakes(slotsOf(node({ desecratedTarget: '#% increased Spell Damage' }), targets, mods, textOf)!, mods)).toBe(false);
    const carved: EngineBaseMods = { ...mods, prefixes: mods.prefixes.map((m) => (m.id === 'SpellDamage' ? { ...m, source: 'desecrated' } : m)) };
    expect(orbTakes(slotsOf(node(), targets, carved, textOf)!, carved)).toBe(false);
    expect(orbTakes(slotsOf(node(), targets, mods, textOf)!.slice(0, 3), mods)).toBe(false);
  });
  // An unwanted mod an essence made is drawn by name since 2026-12-26: it is put on the item as itself. A rolled one
  // that blocks a wanted mod still leaves the item unchecked.
  it('puts an unwanted essence mod on the item as itself', () => {
    const essence: EngineMod = { ...mod('Ward', 'prefix', 'ward'), source: 'perfect' };
    const withWard: EngineBaseMods = { ...mods, prefixes: [...mods.prefixes, essence] };
    const held = node({ junkPrefixes: 0, obstacles: [{ text: 'Ward text', type: 'prefix', essence: true }] });
    expect(slotsOf(held, targets, withWard, textOf)!.map((s) => `${s.kind}:${s.modId}`)).toEqual(['want:SpellDamage', 'junk:Ward', 'junk:CastSpeed', 'junk:Int']);
    expect(slotsOf({ ...held, obstacles: [{ text: 'Mana text', type: 'prefix' }] }, targets, withWard, textOf)).toBeNull();
  });
  // A jewel's liquid-emotion mod is not a mod the check can stand in for: leave such an item unchecked.
  it('leaves an item with a crafted mod unchecked', () => {
    expect(slotsOf(node({ craftedJunk: 'prefix' }), targets, mods, textOf)).toBeNull();
    expect(slotsOf(node({ allowedMod: 'suffix' }), targets, mods, textOf)).toBeNull();
    expect(slotsOf(node({ craftedTarget: { text: '#% increased Spell Damage', type: 'prefix' } }), targets, mods, textOf)).toBeNull();
  });
});

// The check prices the item as it is and with each mod locked, as solves of their own. They must be the same craft
// as the plan's step, under the same rules: a split step 1 that saves the Desecration for step 2 excludes every
// bone, and a step 2 whose step 1 took the crafted slot excludes the Mark. The check dropped `excluded`, so its
// solves could desecrate in step 1 or play the Mark on top of a crafted mod, and price the verdict from moves
// the plan itself is barred from.
describe('lockRequests', () => {
  const slots = [
    { kind: 'want' as const, side: 'prefix' as const, modId: 'SpellDamage', text: 'sd', tierDisplay: 1 },
    { kind: 'junk' as const, side: 'prefix' as const, modId: 'Mana', text: 'mana', tierDisplay: 2 },
    { kind: 'junk' as const, side: 'suffix' as const, modId: 'Int', text: 'int', tierDisplay: 2 },
    { kind: 'junk' as const, side: 'suffix' as const, modId: 'Dex', text: 'dex', tierDisplay: 2 },
  ];
  const targets = [{ modId: 'SpellDamage', tierDisplay: 1 }];
  const item = itemWith(slots, 'Wands', 82, null);

  it('solves the item as it is and with each of its mods locked', () => {
    const reqs = lockRequests(slots, { kind: 'item', item, targets }, 'Wands', 82);
    expect(reqs).toHaveLength(5);
    const locked = reqs.map((r) => (r.kind === 'item' ? [...r.item.prefixes, ...r.item.suffixes].findIndex((m) => m.fractured) : -2));
    expect(locked).toEqual([-1, 0, 1, 2, 3]);
  });
  it('keeps the step\'s excluded currencies on every solve', () => {
    const excluded = ['desecrate', 'desecrate_ancient', 'desecrate_gnawed'];
    for (const req of [
      { kind: 'item', item, targets, excluded } as const,
      { kind: 'lab', from: { item }, targets, excluded } as const,
    ]) {
      for (const r of lockRequests(slots, req, 'Wands', 82)) expect(r.excluded).toEqual(excluded);
    }
  });
  it('keeps the runes, free slots and search limits, and adds no exclusion of its own', () => {
    const spare = { prefixes: 1, suffixes: 0 };
    const effort = { maxMillis: 1, maxNodes: 2 };
    for (const r of lockRequests(slots, { kind: 'item', item, targets, runes: ['r'], spare, effort }, 'Wands', 82)) {
      expect(r).toMatchObject({ spare, effort });
      expect(r.kind === 'item' && r.item.runes).toEqual(['r']);
      expect(r.excluded).toBeUndefined();
    }
  });
  // Two rules the check left out until 2026-12-23: a Breach Ring's own quality cap (40%), and a step that has to end
  // without a desecrated mod (step 2 of a plan that sockets Serle's Triumph last).
  it('keeps the base\'s quality cap, and a step that must end without a desecrated mod', () => {
    for (const req of [
      { kind: 'item', item, targets, maxQuality: 40, boneFreeEnd: true } as const,
      { kind: 'lab', from: { item }, targets, maxQuality: 40, boneFreeEnd: true } as const,
    ]) {
      for (const r of lockRequests(slots, req, 'Wands', 82)) expect(r).toMatchObject({ maxQuality: 40, boneFreeEnd: true });
    }
    for (const r of lockRequests(slots, { kind: 'item', item, targets }, 'Wands', 82)) {
      expect(r).not.toHaveProperty('maxQuality');
      expect(r).not.toHaveProperty('boneFreeEnd');
    }
  });
});

// What finishing costs once the orb has locked a mod, read off that lock's solve. A lock on junk with no room left on
// its side leaves an item that can never be finished (markovFromItem: "X is fractured, so the finished item keeps
// it"). The check priced that lock as "starting this part over" at the plan's own start value: a new copy of the
// step's starting item for free. A split's step 2 starts from step 1's item and a pasted item is the player's only
// copy, so neither can make another, and a 25% chance of a dead item read as a cheap outcome: the panel said a
// Fracturing Orb "saves about X" on an item where it risks the whole craft.
describe('lockCost', () => {
  const result = (extra: Partial<EngineMarkovResult>): EngineMarkovResult => ({
    applicable: true, feasible: true, expectedCost: 40, converged: true, bound: 'exact', assumedOdds: false, nodes: [], edges: [], ...extra,
  });
  const dead = result({ feasible: false, expectedCost: Infinity, reason: 'Mana is fractured, so the finished item keeps it' });

  it('reads a finished lock\'s exact cost', () => {
    expect(lockCost(result({}), false)).toBe(40);
  });
  it('prices a lock that leaves the item unfinishable as never finishing, where the step cannot start over', () => {
    expect(lockCost(dead, false)).toBe(Infinity);
  });
  it('gives no number where the step could start over: what that costs is not read here', () => {
    expect(lockCost(dead, true)).toBeUndefined();
  });
  it('gives no number for a solve that did not finish: a failure is not a dead item', () => {
    expect(lockCost(result({ feasible: false, expectedCost: Infinity, stoppedEarly: true }), false)).toBeUndefined();
    expect(lockCost(result({ applicable: false, feasible: false, expectedCost: Infinity }), false)).toBeUndefined();
    expect(lockCost(result({ bound: 'upper', expectedCost: 55 }), false)).toBeUndefined();
  });
  it('never says the orb saves anything when a lock can kill an item the step cannot replace', () => {
    // The plan's own start value was 100: the old pricing read each dead junk lock as 100, so (40 + 3 × 100) / 4 + 1
    // = 86 against 120 as it is, "saves about 34".
    const slots = [
      { kind: 'want' as const, side: 'prefix' as const, modId: 'SpellDamage', text: 'sd', tierDisplay: 1 },
      { kind: 'junk' as const, side: 'prefix' as const, modId: 'Mana', text: 'mana', tierDisplay: 2 },
      { kind: 'junk' as const, side: 'suffix' as const, modId: 'Int', text: 'int', tierDisplay: 2 },
      { kind: 'junk' as const, side: 'suffix' as const, modId: 'Dex', text: 'dex', tierDisplay: 2 },
    ];
    const costs = [result({}), dead, dead, dead].map((r) => lockCost(r, false)!);
    const v = verdictOf(120, slots, costs, 1);
    expect(v.saves > 0).toBe(false);
  });
});

describe('canStartOver', () => {
  const item = { baseId: 'Wands', level: 82, rarity: 'rare' as const, prefixes: [], suffixes: [] };
  const plan = (extra: Partial<EngineMarkovResult> = {}): EngineMarkovResult => ({
    applicable: true, feasible: true, expectedCost: 1, converged: true, bound: 'exact', assumedOdds: false, nodes: [], edges: [], ...extra,
  });
  it('is false for a held item\'s step: a split\'s step 2, or a pasted item worked as it is', () => {
    expect(canStartOver(plan(), { kind: 'item', item, targets: [] })).toBe(false);
    expect(canStartOver(plan(), { kind: 'lab', from: { item }, targets: [] })).toBe(false);
  });
  it('is true where the plan may set the item aside for a new one', () => {
    expect(canStartOver(plan({ freshFallback: true }), { kind: 'lab', from: { item }, targets: [], orFresh: true })).toBe(true);
    expect(canStartOver(plan(), { kind: 'lab', from: { item }, targets: [], rebuyable: true })).toBe(true);
    expect(canStartOver(plan(), { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [] })).toBe(true);
  });
});

// A ring's part 2 cost 0.65 div from here because it could start over; the check's own solve could not, said 1.1 div, and
// the card offered an orb that "saves" money at 1.1 div (2026-12-29).
describe('withoutOrb', () => {
  it('is the smaller of the check\'s own solve and what the plan pays from here', () => {
    expect(withoutOrb(110, 65)).toBe(65);
    expect(withoutOrb(60, 65)).toBe(60);
  });
  it('is the plan\'s cost where the check has no number, or never finishes', () => {
    expect(withoutOrb(undefined, 65)).toBe(65);
    expect(withoutOrb(Infinity, 65)).toBe(65);
    expect(withoutOrb(undefined, Infinity)).toBeUndefined();
  });
});

describe('orbLostAfter', () => {
  const after = (...nodes: EnginePolicyNode[]) => orbLostAfter({ nextNode: nodes[0]!, otherwise: nodes.slice(1).map((n) => ({ chance: 0.1, what: '', then: '', did: { changes: [] }, after: { end: { k: 'keep' as const } }, node: n })) });
  it('is false after a bone with room: the four mods stay, and the bone\'s own is a fifth', () => {
    expect(after(node({ junkPrefixes: 2, desecratedJunk: 'prefix' }))).toBe(false);
  });
  it('is true after a bone on a full side, which takes one of the four off', () => {
    expect(after(node({ junkPrefixes: 2, desecratedJunk: 'prefix' }), node({ desecratedJunk: 'suffix' }))).toBe(true);
  });
  it('is true after an Annulment, and false for a finish or a start over', () => {
    expect(after(node({ junkSuffixes: 1 }))).toBe(true);
    expect(after(node({ junkSuffixes: 1, isGoal: true }))).toBe(false);
    expect(after(node({ junkSuffixes: 0, junkPrefixes: 0, isRestart: true }))).toBe(false);
  });
});
