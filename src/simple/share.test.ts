import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { listAltered, listBloodforged, listDesecrated, listMods, listPerfectEssences } from '../lib/engine.ts';
import { membersOf, pseudoTargets } from './pseudo.ts';
import { positionsOf } from './positions.ts';
import { craftLink, decodeCraft, encodeCraft, linkedPayload, type SharedCraft } from './share.ts';
import { readPlan, stageKey } from './sharePlan.ts';
import { fromServer, toServerWhole } from './serverCache.ts';
import type { SolveRequest } from '../lib/solve.ts';

// What the browser reads: a link is decoded against the shipped data.
const data = loadShippedPatch('data/patches/0.5.0');
const BASE = 'Boots_dex_int';
const own = listMods(data, BASE);
// Mods with a few tiers, so a tier in the middle means something.
const pre = own.prefixes.find((m) => m.tiers.length >= 3)!;
const [suf, suf2] = own.suffixes.filter((m) => m.tiers.length >= 3);
if (!pre || !suf || !suf2) throw new Error('the test base lost its tiered mods');

const craft: SharedCraft = {
  startMode: 'white', baseId: BASE, baseName: data.bases.get(BASE)!.bases![0]!, level: 82, startText: '',
  targets: [
    { modId: pre.id, tierDisplay: 2 },
    { modId: suf.id, tierDisplay: 1, slot: 1, need: 1 },
    { modId: suf2.id, tierDisplay: 3, slot: 1, need: 1 },
  ],
  runes: [], baseDiv: '2,5', budgetDiv: '20', spare: false, split: 'suffixes', fracture: true, whittle: true,
};

const wire = (o: unknown): string => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

describe('a craft as a link', () => {
  it('reads back the craft it was made from', () => {
    expect(decodeCraft(encodeCraft(craft), data)).toEqual({ craft, dropped: 0 });
  });

  it('keeps the extra options as set, and reads a craft saved before them as weighing both (it was solved so)', () => {
    for (const [fracture, whittle] of [[false, false], [true, false], [false, true]] as const) {
      expect(decodeCraft(encodeCraft({ ...craft, fracture, whittle }), data)?.craft).toMatchObject({ fracture, whittle });
    }
    const old = JSON.parse(atob(encodeCraft(craft).replace(/-/g, '+').replace(/_/g, '/'))) as Record<string, unknown>;
    delete old.fr; delete old.wh;
    expect(decodeCraft(wire(old), data)?.craft).toMatchObject({ fracture: true, whittle: true });
  });

  it('carries the base with a socket more, and reads anything else there as the usual base', () => {
    expect(decodeCraft(encodeCraft({ ...craft, extraSocket: true }), data)?.craft.extraSocket).toBe(true);
    const w = JSON.parse(atob(encodeCraft(craft).replace(/-/g, '+').replace(/_/g, '/'))) as Record<string, unknown>;
    expect('es' in w).toBe(false);
    for (const es of [0, 2, true, '1', [1]]) expect(decodeCraft(wire({ ...w, es }), data)?.craft).not.toHaveProperty('extraSocket');
  });

  it('carries the list of mods the player does not want, and drops from it what this base does not have', () => {
    const avoid = { tier: 3, no: [suf.id], also: [], own: { [suf2.id]: 2 } };
    expect(decodeCraft(encodeCraft({ ...craft, avoid }), data)?.craft.avoid).toEqual(avoid);
    expect(decodeCraft(encodeCraft(craft), data)?.craft.avoid).toBeUndefined();
    const w = JSON.parse(atob(encodeCraft({ ...craft, avoid }).replace(/-/g, '+').replace(/_/g, '/'))) as { av: { no: unknown[] } };
    w.av.no.push('/NoSuchMod', 7, null);
    expect(decodeCraft(wire(w), data)?.craft.avoid).toEqual(avoid);
    // A broken list never breaks the link.
    for (const av of [7, 'x', [], { no: 'x', own: 3 }]) expect(decodeCraft(wire({ ...w, av }), data)?.craft.targets).toHaveLength(3);
  });

  it('keeps a price typed in another currency as typed, beside its price in divine, and drops a broken one', () => {
    const typed: SharedCraft = { ...craft, baseDiv: '0.1', baseTyped: { text: '20', unit: 'exalt' }, budgetTyped: { text: '4', unit: 'chaos' } };
    expect(decodeCraft(encodeCraft(typed), data)?.craft).toEqual(typed);
    const w = JSON.parse(atob(encodeCraft(typed).replace(/-/g, '+').replace(/_/g, '/'))) as Record<string, unknown>;
    for (const bt of [7, 'x', [], ['20'], ['20', 'zz'], [20, 'e']]) {
      const read = decodeCraft(wire({ ...w, bt }), data)?.craft;
      expect(read?.baseDiv).toBe('0.1');
      expect(read?.baseTyped).toBeUndefined();
    }
  });

  it('keeps what the starting item costs, only where there is one, and drops a broken price', () => {
    const own: SharedCraft = { ...craft, startMode: 'paste', startText: 'Rarity: Magic\nBladed Shoes', startDiv: '0.5', startTyped: { text: '200', unit: 'exalt' } };
    expect(decodeCraft(encodeCraft(own), data)?.craft).toEqual(own);
    expect(decodeCraft(encodeCraft({ ...own, startMode: 'white' }), data)?.craft.startDiv).toBeUndefined();
    const w = JSON.parse(atob(encodeCraft(own).replace(/-/g, '+').replace(/_/g, '/'))) as Record<string, unknown>;
    for (const pd of ['<script>', 7, [], '-5']) expect(decodeCraft(wire({ ...w, pd }), data)?.craft.startDiv).toBeUndefined();
  });

  it('keeps a pasted starting item, accents and all', () => {
    const pasted: SharedCraft = { ...craft, startMode: 'paste', startText: 'Rarity: Magic\nTraveller’s Bladed Shoes\n--------\n+30% to Fire Resistance' };
    expect(decodeCraft(encodeCraft(pasted), data)?.craft.startText).toBe(pasted.startText);
  });

  it('is a link to this page with nothing but the craft in it', () => {
    const link = craftLink(craft, { origin: 'https://example.test', pathname: '/simple.html' });
    expect(link.startsWith('https://example.test/simple.html?c=')).toBe(true);
    expect(linkedPayload(new URL(link).search)).toBe(encodeCraft(craft));
  });

  it('leaves out mods this base doesn’t offer, and counts them', () => {
    const w = JSON.parse(atob(encodeCraft(craft).replace(/-/g, '+').replace(/_/g, '/'))) as { t: unknown[] };
    w.t.push(['NoSuchMod', 1], [42], 'junk', [pre.id, 1]);
    const r = decodeCraft(wire(w), data)!;
    expect(r.dropped).toBe(4);
    expect(r.craft.targets).toEqual(craft.targets);
  });

  it('keeps every kind of mod the page offers as a target: Bloodforged, Altered, desecrated, Perfect Essence', () => {
    // The page's mod search lists all of these beside the rolled pool (SimpleApp `mods`); a link or a reload that
    // dropped one lost a target the player picked (Bloodforged suffixes were, until 2026-12-14).
    const AMULET = 'Amulets';
    const kinds = { bloodforged: listBloodforged(data, AMULET), altered: listAltered(data, AMULET),
      desecrated: listDesecrated(data, AMULET), perfect: listPerfectEssences(data, AMULET) };
    for (const [kind, list] of Object.entries(kinds)) {
      const m = list.find((x) => x.type === 'suffix') ?? list[0];
      if (!m) throw new Error(`amulets lost their ${kind} mods`);
      const c: SharedCraft = { ...craft, baseId: AMULET, baseName: data.bases.get(AMULET)!.bases![0]!, targets: [{ modId: m.id, tierDisplay: 1 }] };
      expect(decodeCraft(encodeCraft(c), data), kind).toEqual({ craft: c, dropped: 0 });
    }
  });

  it('keeps a mod that two pseudo resistances share in both of them', () => {
    // "+#% to all Elemental Resistances" gives fire and cold alike, so on a ring a fire and a cold pseudo
    // resistance each list it. Reading it once dropped it from the second: every reload or link lost the
    // cold one's all-resistance member and said a mod was no longer offered.
    const RING = 'Rings';
    const m = listMods(data, RING);
    const pool = [...m.prefixes, ...m.suffixes, ...listDesecrated(data, RING)];
    const slotOf = (el: 'Fire' | 'Cold', slot: number) => pseudoTargets(membersOf(pool, el), 5)
      .map((t) => ({ ...t, slot, need: 1, pseudo: { el, min: 5 } }));
    const fire = slotOf('Fire', 1);
    const cold = slotOf('Cold', 2);
    expect(fire.map((t) => t.modId)).toContain('Rings/AllResistances');
    expect(cold.map((t) => t.modId)).toContain('Rings/AllResistances');
    const ring: SharedCraft = { ...craft, baseId: RING, baseName: data.bases.get(RING)!.bases![0]!, targets: [...fire, ...cold] };
    expect(decodeCraft(encodeCraft(ring), data)).toEqual({ craft: ring, dropped: 0 });
  });

  it('never reads a group as needing more members than the link gives it', () => {
    // A link can say any number (and one of its members may be a mod this base no longer offers): "any 5 of 2"
    // on the target card, and the 5 carried on into the next link and the reload.
    const r = decodeCraft(wire({
      v: 1, m: 'w', b: BASE, lv: 82, t: [[pre.id, 2], [suf.id, 1, 1, 5], [suf2.id, 3, 1, 5], ['NoSuchMod', 1, 1, 5]], sp: 0, o: 'a',
    }), data)!;
    expect(r.craft.targets).toEqual([
      { modId: pre.id, tierDisplay: 2 },
      { modId: suf.id, tierDisplay: 1, slot: 1, need: 2 },
      { modId: suf2.id, tierDisplay: 3, slot: 1, need: 2 },
    ]);
  });

  it('reads a mod outside a pseudo resistance once, so it takes one position on the item', () => {
    // Only a pseudo resistance may list a mod a second time. A hand-edited link could name a mod alone and in
    // a group, or in a group of one that the tidy step makes a lone mod: two lone copies (or a lone copy and a
    // group member) counted two positions (`positionsOf`), took a free slot away and priced the craft dearer.
    const r = decodeCraft(wire({
      v: 1, m: 'w', b: BASE, lv: 82, sp: 0, o: 'a',
      t: [[pre.id, 2], [pre.id, 3, 5, 1], [suf.id, 1], [suf.id, 1, 2, 1], [suf2.id, 3, 2, 1]],
    }), data)!;
    expect(r.craft.targets).toEqual([
      { modId: pre.id, tierDisplay: 2 },
      { modId: suf.id, tierDisplay: 1 },
      { modId: suf2.id, tierDisplay: 3 },
    ]);
    expect(r.dropped).toBe(2);
    expect(positionsOf(r.craft.targets)).toBe(3);
  });

  it('clamps numbers into range and drops fields that aren’t what they claim', () => {
    const r = decodeCraft(wire({
      v: 1, m: 'p', b: BASE, n: 'Not A Base', lv: 9999, t: [[pre.id, 500], [suf.id, -3]], ru: ['nope', 7],
      bd: '<script>', bg: 1e9, sp: 0, o: 'sideways',
    }), data)!;
    expect(r.craft).toEqual({
      startMode: 'white', baseId: BASE, level: 100, startText: '',
      targets: [{ modId: pre.id, tierDisplay: pre.tiers.length }, { modId: suf.id, tierDisplay: 1 }],
      runes: [], baseDiv: '', budgetDiv: '', spare: false, split: 'auto', fracture: true, whittle: true,
    });
  });

  it('keeps every price the boxes read, written as the player typed it', () => {
    // Each one is a price `parsePrice` reads (the page prices the craft with it), so a link or a reload must
    // carry it: dropped, the base price fell back to the 1 divine placeholder and the budget was lost.
    for (const typed of ['1 250', '1,250.5', '2.5', '0,5', '.5', '0.12345', '12345678']) {
      const back = decodeCraft(encodeCraft({ ...craft, baseDiv: typed, budgetDiv: typed }), data)!.craft;
      expect([back.baseDiv, back.budgetDiv], typed).toEqual([typed, typed]);
    }
  });

  it('drops a price box that holds no price, or far too much text', () => {
    for (const junk of ['<script>', '1e9', '-5', '1.2.3', 'abc', '1'.repeat(41)]) {
      expect(decodeCraft(wire({ v: 1, m: 'w', b: BASE, lv: 82, t: [], bd: junk, bg: junk, sp: 0, o: 'a' }), data)!.craft.baseDiv, junk).toBe('');
    }
  });

  it('decodes anything that isn’t a craft to null, never throwing', () => {
    const bad = ['', '!!!', 'e30', wire(null), wire([]), wire({ v: 2, b: BASE, t: [] }), wire({ v: 1, b: 'Nowhere', t: [] }),
      wire({ v: 1, b: { toString: 1 } }), '%E0%A4%A', 'x'.repeat(30_000)];
    for (const p of bad) expect(decodeCraft(p, data), p.slice(0, 20)).toBeNull();
    // Random bytes: whatever happens inside, the answer is a craft or null.
    for (let i = 0; i < 300; i++) {
      const s = Array.from({ length: 1 + (i % 60) }, (_, j) => String.fromCharCode(32 + ((i * 31 + j * 17) % 95))).join('');
      expect(() => decodeCraft(s, data)).not.toThrow();
      expect(() => decodeCraft(wire({ v: 1, b: BASE, t: [[pre.id, s, s, s, s, s]], lv: s, sp: s }), data)).not.toThrow();
    }
  });
});

describe('a shared plan, read back from the server', () => {
  const stage = {
    req: { kind: 'lab', from: { baseId: BASE, level: 82 }, targets: [{ modId: pre.id, tierDisplay: 2 }], effort: { maxMillis: 5 }, playOut: true },
    result: { markov: { applicable: true, feasible: true, expectedCost: 12, bound: 'exact', nodes: [], edges: [],
      routes: { value: Float64Array.from([1.5, Infinity]), act: Int32Array.from([0, -1]), goal: Uint8Array.from([0, 1]) } } },
  };
  const plan = { v: 1, craft: 'abc', asOf: '2026-11-18', rates: { divine: 490 }, stages: [stage] };

  it('comes back exactly as it was sent, route tables and Infinity included', () => {
    const back = readPlan(fromServer(toServerWhole(plan)))!;
    expect(back.asOf).toBe('2026-11-18');
    expect(back.rates).toEqual({ divine: 490 });
    const routes = (back.stages[0]!.result.markov as unknown as { routes: { value: Float64Array; act: Int32Array } }).routes;
    expect(routes.value).toBeInstanceOf(Float64Array);
    expect([...routes.value]).toEqual([1.5, Infinity]);
    expect([...routes.act]).toEqual([0, -1]);
  });

  it('is not a plan when a step lacks what the page draws from', () => {
    const m = stage.result.markov;
    for (const bad of [null, { ...plan, v: 2 }, { ...plan, stages: [] }, { ...plan, stages: [{ ...stage, req: { kind: 'x' } }] },
      { ...plan, stages: [{ req: stage.req, result: { markov: { ...m, nodes: 'x' } } }] },
      { ...plan, stages: [{ req: stage.req, result: { markov: { ...m, bound: 'maybe' } } }] },
      { ...plan, stages: [{ req: stage.req, result: {} }] }]) {
      expect(readPlan(bad)).toBeNull();
    }
    expect(readPlan({ ...plan, rates: { divine: -5, chaos: 'x' } })?.rates).toEqual({});
  });

  it('matches a step to the craft whatever the solve was paced at', () => {
    const req = stage.req as unknown as SolveRequest;
    expect(stageKey({ ...req, effort: { maxMillis: 99 } } as SolveRequest)).toBe(stageKey(req));
    expect(stageKey({ ...req, targets: [] })).not.toBe(stageKey(req));
  });
});
