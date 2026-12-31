// The simulator's arithmetic: prices through the planners' keys, names and pictures for every currency, the item
// copied for the planner, the share link, and the engine's dice checked against the audit's independent emulator.
import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { CURRENCY_FLOOR } from '../../packages/engine/src/types.ts';
import { comesFractured } from '../../packages/engine/src/comesFractured.ts';
import { moveOutcomes, rollOffers } from '../../packages/engine/src/emulate.ts';
import type { ItemState } from '../../packages/engine/src/types.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { stepCost } from '../../packages/optimizer/src/cost.ts';
import { GameEmulator } from '../../packages/optimizer/src/audit/gameEmulator.ts';
import { unwrapped } from '../lib/modTemplate.ts';
import { readPastedItem } from '../lib/pasteItem.ts';
import {
  ORBS, STRENGTH_WORDS, boneChoices, boneFor, cardOf, click, clickPrice, currencyArt, essenceAdds, essenceChoices, itemText, keepOffer, modWords, moveOf, oddsOf, omenChoices,
  pricedStepOf, pricesFor, rollNumbers, whiteSim, type SimItem,
} from './sim.ts';
import { decodeSim, encodeSim } from './simShare.ts';

const PATCH = 'data/patches/0.5.0';
const data = loadShippedPatch(PATCH);
const prices = loadPrices(PATCH);
const amuletId = [...data.bases.values()].find((b) => (b.bases ?? []).includes('Stellar Amulet'))!.id;
const white = whiteSim(data.bases.get(amuletId)!, 'Stellar Amulet', 82);
const seeded = (seed: number) => (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

/** A Rare with four mods, rolled from the white amulet by the simulator itself. */
function rare(seed = 1): SimItem {
  const rng = seeded(seed);
  let s = click(data, white, { kind: 'alchemy' }, rng)!.item;
  while (s.state.prefixes.length + s.state.suffixes.length < 5) s = click(data, s, { kind: 'exalt' }, rng)!.item;
  return s;
}

describe('prices', () => {
  const p = pricesFor(prices, white.state);
  it('a click costs what the planners charge for the same step', () => {
    for (const o of ORBS) for (const s of ['base', 'greater', 'perfect'] as const) {
      const sel = { kind: o.kind };
      const got = clickPrice(p, sel, s, 'none');
      if (got !== undefined) expect(got).toBe(stepCost(p, pricedStepOf(sel, s, 'none')));
    }
    expect(clickPrice(p, { kind: 'exalt' }, 'base', 'sinistral')).toBeCloseTo(p.currency.exalt! + p.omens.OmenofSinistralExaltation!, 9);
  });
  it('a click with an omen costs its currency plus its omen, each at its own price', () => {
    const essence = essenceChoices(data, white.state).find((e) => e.level === 'perfect')!;
    for (const sel of [{ kind: 'exalt' }, { kind: 'chaos' }, { kind: 'annul' }, { kind: 'perfect-essence', essence }, { kind: 'bone', grade: 'preserved', name: 'Preserved Collarbone' }] as const) {
      for (const o of omenChoices(sel, 'Amulets').filter((x) => x.id !== 'echoes')) {
        const own = clickPrice(p, sel, 'base', 'none'), whole = clickPrice(p, sel, 'base', o.id);
        if (own !== undefined && whole !== undefined) expect(own + p.omens[o.priceId]!, o.name).toBeCloseTo(whole, 9);
      }
    }
  });
  it('a currency the sheet has no price for has no price, never 0', () => {
    const bare = { ...p, currency: Object.fromEntries(Object.entries(p.currency).filter(([k]) => k !== 'fracturing')) };
    expect(clickPrice(bare, { kind: 'fracture' }, 'base', 'none')).toBeUndefined();
    const noOmen = { ...p, omens: {} };
    expect(clickPrice(noOmen, { kind: 'chaos' }, 'base', 'whittling')).toBeUndefined();
  });
  it('a bone is priced as this base’s bone (an amulet takes a Collarbone)', () => {
    expect(boneChoices(white.state).map((b) => b.name)).toEqual(['Preserved Collarbone', 'Ancient Collarbone', 'Gnawed Collarbone']);
    expect(clickPrice(p, { kind: 'bone', grade: 'preserved', name: 'Preserved Collarbone' }, 'base', 'none')).toBe(prices.bones!.collarbone);
    // A Gnawed bone is no bone at all on an item over level 64: no price.
    expect(clickPrice(p, { kind: 'bone', grade: 'gnawed', name: 'Gnawed Collarbone' }, 'base', 'none')).toBeUndefined();
  });
});

describe('names and pictures', () => {
  it('every orb, omen and bone the bench offers has a picture', () => {
    for (const o of ORBS) for (const n of Object.values(o.names)) expect(currencyArt(n), n).toBeDefined();
    for (const kind of ['exalt', 'annul', 'chaos', 'perfect-essence', 'bone'] as const) {
      const sel = kind === 'bone' ? { kind, grade: 'preserved' as const, name: 'Preserved Collarbone' }
        : kind === 'perfect-essence' ? { kind, essence: essenceChoices(data, white.state).find((e) => e.level === 'perfect')! } : { kind };
      for (const om of omenChoices(sel, 'Amulets')) expect(currencyArt(om.name), om.name).toBeDefined();
    }
    for (const b of boneChoices(white.state)) expect(currencyArt(b.name), b.name).toBeDefined();
  });
  it('lists the amulet’s essences by their game names, each with a picture', () => {
    const es = essenceChoices(data, white.state);
    expect(es.length).toBeGreaterThan(10);
    expect(es.some((e) => e.name === 'Greater Essence of the Body')).toBe(true);
    for (const e of es) expect(currencyArt(e.name), e.name).toBeDefined();
  });
});

describe('what the page says of a Greater or Perfect orb', () => {
  // The words said such an orb rolls "modifier level 50+" only, beside odds that list weaker modifiers (2026-12-30).
  it('matches the odds beside it: the orb’s own levels, and a modifier with only lower tiers still rolls', () => {
    for (const tier of ['greater', 'perfect'] as const) {
      const floor = CURRENCY_FLOOR.transmute[tier];
      const top = (id: string): number => Math.max(...data.mods.get(id)!.tiers.map((t) => t.ilvl));
      expect(oddsOf(data, white.state, moveOf({ kind: 'transmute' }, tier, 'none'), new Set()).rows.some((r) => top(r.modId) < floor), tier).toBe(true);
      expect(STRENGTH_WORDS[tier]).toContain(`under modifier level ${floor} (Transmute, Augment) or ${CURRENCY_FLOOR.exalt[tier]} (Regal, Exalt, Chaos)`);
      expect(STRENGTH_WORDS[tier]).toContain('A modifier with only lower tiers still rolls, at its best one.');
      expect(STRENGTH_WORDS[tier]).not.toMatch(/\d\+/);
    }
  });
});

describe('clicks', () => {
  it('a roll lands inside its tier’s range, and stays put while the mod stays', () => {
    const r = rare(4);
    const card = cardOf(data, r);
    expect(card.rarity).toBe('rare');
    expect(card.lines.length).toBe(5);
    for (const p of [...r.state.prefixes, ...r.state.suffixes]) {
      const t = data.mods.get(p.modId)!.tiers.find((x) => x.name === p.tierName)!;
      r.rolls[p.modId]!.forEach((v, i) => {
        const [a, b] = [Math.abs(t.ranges[i]![0]!), Math.abs(t.ranges[i]![1]!)];
        expect(v).toBeGreaterThanOrEqual(Math.min(a, b));
        expect(v).toBeLessThanOrEqual(Math.max(a, b));
      });
    }
    const after = click(data, r, { kind: 'exalt' }, seeded(9))!.item;
    for (const p of [...r.state.prefixes, ...r.state.suffixes]) expect(after.rolls[p.modId]).toEqual(r.rolls[p.modId]);
  });
  it('a Chaos Orb that removes a mod and rolls the same mod back at the same tier rolls new numbers for it', () => {
    // The game rolls the new mod's numbers afresh; the old ones went with the mod the orb removed.
    const r = rare(4);
    const ids = (s: SimItem) => [...s.state.prefixes, ...s.state.suffixes].map((p) => `${p.modId}@${p.tierName}`).sort().join('|');
    let backAgain = 0, moved = 0;
    for (let seed = 1; seed < 4000 && moved === 0; seed++) {
      const after = click(data, r, { kind: 'chaos' }, seeded(seed))!.item;
      if (ids(after) !== ids(r)) continue;
      backAgain += 1;
      for (const p of [...r.state.prefixes, ...r.state.suffixes]) {
        if (after.rolls[p.modId] !== r.rolls[p.modId] && JSON.stringify(after.rolls[p.modId]) !== JSON.stringify(r.rolls[p.modId])) moved += 1;
      }
    }
    expect(backAgain).toBeGreaterThan(0);
    expect(moved).toBeGreaterThan(0);
  });
  it('rolls whole numbers for whole ranges and keeps a decimal range’s decimals', () => {
    expect(rollNumbers([[10, 20]], () => 0.999)).toEqual([20]);
    expect(rollNumbers([[-30, -20]], () => 0)).toEqual([20]);
    expect(rollNumbers([[0.5, 1.5]], () => 0.5)[0]! * 10 % 1).toBe(0);
  });
  it('the odds panel’s rows add up to one for a plain add, and the starred chance is the sum of the starred rows', () => {
    const r = rare(2);
    const move = moveOf({ kind: 'exalt' }, 'base', 'none');
    const none = oddsOf(data, r.state, move, new Set());
    expect(none.rows.reduce((s, x) => s + x.p, 0)).toBeCloseTo(1, 9);
    const want = new Set(none.rows.slice(0, 2).map((x) => x.modId));
    const odds = oddsOf(data, r.state, move, want);
    expect(odds.starChance).toBeCloseTo(none.rows.slice(0, 2).reduce((s, x) => s + x.p, 0), 9);
  });
  it('an essence reads at the same tier in the odds as on the item, and a modifier with no range has no brackets', () => {
    const magic = click(data, white, { kind: 'transmute' }, seeded(3))!.item;
    let read = 0;
    for (const e of essenceChoices(data, magic.state).filter((x) => x.level === 'greater')) {
      const move = moveOf({ kind: 'essence', essence: e }, 'base', 'none');
      const row = oddsOf(data, magic.state, move, new Set()).rows[0];
      if (!row) continue;
      const after = click(data, magic, move, seeded(5))!.item;
      const mods = [...after.state.prefixes, ...after.state.suffixes];
      expect(row.tiers[0]!.number, e.name).toBe(cardOf(data, after).lines[mods.findIndex((p) => p.modId === e.modId)]!.tier);
      read += 1;
    }
    expect(read).toBeGreaterThan(3);
    const skills = [...data.mods.values()].find((m) => m.id.startsWith('Amulets/') && m.source === 'desecrated' && m.tiers[0]!.ranges.length === 0)!;
    const held: SimItem = { ...white, state: { ...white.state, rarity: 'rare', suffixes: [], prefixes: [{ modId: skills.id, tierName: skills.tiers[0]!.name }] } };
    expect(cardOf(data, held).lines[0]!.note).toBeUndefined();
  });
  it('under the Omen of Greater Exaltation the rows are the chances of both adds, exact, stars too', () => {
    const r = rare(2);
    const three: ItemState = { ...r.state, prefixes: r.state.prefixes.slice(0, 1), suffixes: r.state.suffixes.slice(0, 2) };
    const one = oddsOf(data, three, moveOf({ kind: 'exalt' }, 'base', 'none'), new Set());
    const two = oddsOf(data, three, moveOf({ kind: 'exalt' }, 'base', 'greater'), new Set([one.rows[0]!.modId]));
    expect(two.rows.reduce((s, x) => s + x.p, 0)).toBeCloseTo(2, 9);
    expect(two.rows.find((x) => x.modId === one.rows[0]!.modId)!.p).toBeGreaterThan(one.rows[0]!.p);
    expect(two.starChance).toBeCloseTo(two.rows.find((x) => x.modId === one.rows[0]!.modId)!.p, 9);
    expect(two.approx).toBeUndefined();
  });
  it('an Annulment says the chance it takes a starred modifier, not that it gives one', () => {
    const r = rare(2);
    const mods = [...r.state.prefixes, ...r.state.suffixes];
    const o = oddsOf(data, r.state, { kind: 'annul' }, new Set([mods[0]!.modId]));
    expect(o.starChance).toBeUndefined();
    expect(o.starHit).toBeCloseTo(1 / mods.length, 9);
  });
  it('chances resting on assumed weights are marked: all of a jewel’s, a bone’s desecrated ones, none of an amulet’s exalt', () => {
    const jewel = [...data.bases.values()].find((b) => b.category === 'Jewels')!;
    const j = oddsOf(data, whiteSim(jewel, jewel.name, 82).state, { kind: 'transmute' }, new Set());
    expect(j.estimate).toBe('all');
    const r: ItemState = { ...rare(3).state, prefixes: rare(3).state.prefixes.slice(0, 2) };
    const bone = oddsOf(data, r, { kind: 'desecrate' }, new Set());
    expect(bone.estimate).toBe('some');
    for (const row of bone.rows) if (row.desecrated) expect(row.estimate, row.modId).toBe(true);
    expect(oddsOf(data, white.state, { kind: 'transmute' }, new Set()).estimate).toBeUndefined();
    // Which mod an Annulment takes is not drawn by weight.
    const held = click(data, whiteSim(jewel, jewel.name, 82), { kind: 'transmute' }, seeded(3))!.item;
    expect(oddsOf(data, held.state, { kind: 'annul' }, new Set()).estimate).toBeUndefined();
  });
  it('no two essences of a base read alike, each says what it adds, and the Infinite’s names its one attribute', () => {
    for (const b of data.bases.values()) {
      const list = essenceChoices(data, whiteSim(b, b.name, 82).state).map((e) => `${e.name} ${e.attribute ?? ''}`);
      expect(new Set(list).size, b.id).toBe(list.length);
    }
    const rng = seeded(8);
    for (const e of essenceChoices(data, white.state).filter((x) => x.attribute)) {
      expect(essenceAdds(data, e).words).toBe(`(7–10)% increased ${e.attribute}`);
      const held = click(data, rare(2), { kind: 'perfect-essence', modId: e.modId, omen: 'dextral' }, rng);
      expect(held, e.attribute).toBeDefined();
      const read = readPastedItem(data, itemText(data, held!.item))!;
      expect(read.unresolved).toEqual([]);
      expect(read.rows.map((x) => x.modId)).toContain(e.modId);
    }
  });
  it('a Perfect Essence works on a Rare with no modifiers, and its odds say nothing comes off', () => {
    let it = rare(2);
    const rng = seeded(5);
    while (it.state.prefixes.length + it.state.suffixes.length > 0) it = click(data, it, { kind: 'annul' }, rng)!.item;
    expect(it.state.rarity).toBe('rare');
    const essence = essenceChoices(data, it.state).find((e) => e.level === 'perfect')!;
    const move = moveOf({ kind: 'perfect-essence', essence }, 'base', 'none');
    const odds = oddsOf(data, it.state, move, new Set());
    expect(odds.rows).toEqual([]);
    expect(odds.note).toBe('The item has no modifiers, so the essence removes nothing and adds its own for sure.');
    const got = click(data, it, move, rng)!;
    expect([...got.item.state.prefixes, ...got.item.state.suffixes].map((p) => p.modId)).toEqual([essence.modId]);
    expect(got.said).not.toContain('removed');
  });
  it('a bone’s offer chances add up to three, and the starred chance is at least the best starred offer', () => {
    const r: SimItem = { ...rare(3), state: { ...rare(3).state, prefixes: rare(3).state.prefixes.slice(0, 2) } };
    const move = moveOf({ kind: 'bone', grade: 'preserved', name: 'Preserved Collarbone' }, 'base', 'none');
    const o = oddsOf(data, r.state, move, new Set());
    expect(o.rows.reduce((s, x) => s + x.p, 0)).toBeCloseTo(3, 6);
    const star = new Set([o.rows[0]!.modId, o.rows[1]!.modId]);
    const s = oddsOf(data, r.state, move, star).starChance!;
    expect(s).toBeGreaterThanOrEqual(o.rows[0]!.p - 1e-9);
    expect(s).toBeLessThanOrEqual(o.rows[0]!.p + o.rows[1]!.p + 1e-9);
    // And the roll agrees.
    const rng = seeded(21);
    let hits = 0;
    const runs = 6000;
    for (let i = 0; i < runs; i++) if (rollOffers(data, r.state, move as Extract<typeof move, { kind: 'desecrate' }>, rng).some((x) => star.has(x.modId))) hits += 1;
    expect(Math.abs(hits / runs - s)).toBeLessThan(0.02);
  });
  it('a bone on a full item takes one mod off, keeps the item full, and its odds match the clicks', () => {
    const base = click(data, rare(3), { kind: 'exalt' }, seeded(4))!.item;
    const move = { kind: 'desecrate' as const };
    expect(base.state.prefixes.length + base.state.suffixes.length).toBe(6);
    const o = oddsOf(data, base.state, move, new Set());
    expect(o.note).toContain('The item is full, so the bone takes a random modifier off first.');
    expect(o.rows.reduce((s, x) => s + x.p, 0)).toBeCloseTo(3, 6);
    const star = new Set([o.rows[0]!.modId]);
    const p = oddsOf(data, base.state, move, star).starChance!;
    const rng = seeded(5);
    let hits = 0;
    const runs = 4000;
    for (let i = 0; i < runs; i++) if (boneFor(data, base, move, rng)!.list.some((x) => star.has(x.modId))) hits += 1;
    expect(Math.abs(hits / runs - p)).toBeLessThan(0.03);
    const bone = boneFor(data, base, move, rng)!;
    const kept = keepOffer(data, bone.left, bone.list[0]!, rng, bone.lost);
    expect(kept.item.state.prefixes.length + kept.item.state.suffixes.length).toBe(6);
    expect(kept.said).toMatch(/^removed .+; kept .+ \(desecrated\)$/);
  });
});

describe('the engine’s dice agree with the audit’s independent game emulator', () => {
  const emu = new GameEmulator(data);
  const env = (rng: () => number) => ({ rng, start: white.state, worth: () => 0 });
  const freq = (item: ItemState, play: (rng: () => number) => ItemState | undefined, runs: number) => {
    const rng = seeded(77);
    const seen = new Map<string, number>();
    const before = new Set([...item.prefixes, ...item.suffixes].map((p) => p.modId));
    for (let i = 0; i < runs; i++) {
      const after = play(rng);
      if (!after) continue;
      for (const p of [...after.prefixes, ...after.suffixes]) if (!before.has(p.modId)) seen.set(p.modId, (seen.get(p.modId) ?? 0) + 1);
    }
    return seen;
  };
  it('an Exalted Orb (and a Greater one) lands each mod as often in both', () => {
    const r = rare(6).state;
    const four: ItemState = { ...r, prefixes: r.prefixes.slice(0, 2), suffixes: r.suffixes.slice(0, 2) };
    for (const strength of ['base', 'greater'] as const) {
      const exact = new Map<string, number>();
      for (const o of moveOutcomes(data, four, { kind: 'exalt', tier: strength })) exact.set(o.added!.modId, (exact.get(o.added!.modId) ?? 0) + o.p);
      const runs = 12000;
      const seen = freq(four, (rng) => { const m = emu.play({ currency: 'exalt', strength }, four, env(rng)); return 'item' in m ? m.item : undefined; }, runs);
      for (const [id, p] of exact) expect(Math.abs((seen.get(id) ?? 0) / runs - p), id).toBeLessThan(0.015);
    }
  });
  it('a Fracturing Orb refuses and allows the same items', () => {
    const r = rare(8).state;
    const three: ItemState = { ...r, prefixes: r.prefixes.slice(0, 2), suffixes: r.suffixes.slice(0, 1) };
    for (const it of [r, three]) {
      const ours = moveOutcomes(data, it, { kind: 'fracture' }).length > 0;
      const theirs = !('illegal' in emu.play({ currency: 'fracture' } as never, it, env(seeded(1))));
      expect(ours).toBe(theirs);
    }
  });
});

describe('the item, carried to the planner and in a link', () => {
  it('the copied item reads back mod for mod in the planner’s paste box', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const r = rare(seed);
      const read = readPastedItem(data, itemText(data, r));
      expect(read, itemText(data, r)).not.toBeNull();
      expect(read!.problems).toEqual([]);
      expect(read!.unresolved).toEqual([]);
      const got = new Set(read!.rows.map((h) => h.modId));
      for (const p of [...r.state.prefixes, ...r.state.suffixes]) expect(got.has(p.modId), `${p.modId}\n${itemText(data, r)}`).toBe(true);
    }
  });
  it('a jewel modifier a liquid emotion made is copied as Crafted, a rolled one is not', () => {
    const ruby = whiteSim(data.bases.get('Jewels_ruby')!, 'Ruby', 82);
    const id = 'Jewels/JewelAttackDamage', tierName = data.mods.get(id)!.tiers[0]!.name;
    for (const crafted of [true, undefined]) {
      const sim: SimItem = { ...ruby, state: { ...ruby.state, rarity: 'rare', prefixes: [{ modId: id, tierName, ...(crafted ? { crafted } : {}) }] } };
      expect(readPastedItem(data, itemText(data, sim))!.rows.map((x) => [x.modId, x.crafted])).toEqual([[id, crafted]]);
    }
  });
  // An Essence of the Sanguar's and a Bloodbound Essence's mod is one sentence the game breaks over two lines and the cards print
  // on one. The item reader took only the broken one, so the planner opened the simulator's item without it (2026-12-31).
  it('a one-sentence mod reads back on one line, as the simulator writes it, and broken over two, as the game does', () => {
    let read = 0;
    for (const base of data.bases.values()) {
      const name = base.bases?.[0];
      if (!name || base.genesis !== undefined) continue;
      for (const side of ['prefixes', 'suffixes'] as const) {
        for (const id of [...base.pools.essence[side], ...base.pools.desecrated[side]]) {
          const mod = data.mods.get(id)!;
          if (!mod.text || unwrapped(mod.text) === mod.text) continue;
          const tier = mod.tiers.at(-1)!;
          const rolls = rollNumbers(tier.ranges, () => 0.5);
          const white = whiteSim(base, name, 82);
          const sim: SimItem = { ...white, state: { ...white.state, rarity: 'rare', [side]: [{ modId: id, tierName: tier.name }] }, rolls: { [id]: rolls } };
          const words = modWords(mod, tier.name, rolls).join('\n');
          let i = 0;
          const broken = mod.text.replace(/#/g, () => String(rolls[i++]));
          expect(words).not.toBe(broken);
          const text = itemText(data, sim);
          for (const copy of [text, text.replace(words, broken)]) {
            const plain = copy.split('\n').filter((l) => !l.startsWith('{')).join('\n');
            for (const t of [copy, plain]) {
              const r = readPastedItem(data, t)!;
              expect(r.unresolved, t).toEqual([]);
              expect(r.rows.map((x) => x.modId), t).toEqual([id]);
              read += 1;
            }
          }
        }
      }
    }
    expect(read).toBeGreaterThan(80);
  });
  it('a share link decodes to the same item; a changed or foreign one decodes to nothing', () => {
    const r = rare(7);
    const back = decodeSim(encodeSim(r), data)!;
    expect(back.state.prefixes).toEqual(r.state.prefixes);
    expect(back.state.suffixes).toEqual(r.state.suffixes);
    expect(back.rolls).toEqual(r.rolls);
    expect(decodeSim('not a link', data)).toBeNull();
    expect(decodeSim('', data)).toBeNull();
    const wire = JSON.parse(atob(encodeSim(r).replace(/-/g, '+').replace(/_/g, '/'))) as { p: [string, string, number, number[]][] };
    wire.p[0]![3] = wire.p[0]![3].map(() => 1e9);
    const bad = btoa(JSON.stringify(wire)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(decodeSim(bad, data)).toBeNull();
  });
  // The Essence of the Breach's quality mod lands fractured, beside a mod a Fracturing Orb locked. Its link was refused as
  // holding two fractured mods, so whoever opened it saw a white base (2026-12-28).
  it('a share link keeps an item with a fractured mod and the Breach essence’s, which comes fractured', () => {
    const ring = data.bases.get('Rings')!;
    const rng = seeded(4);
    const play = (it: SimItem, move: Parameters<typeof click>[2]): SimItem => click(data, it, move, rng)!.item;
    const locked = play(play(whiteSim(ring, ring.bases![0]!, 82), { kind: 'alchemy' }), { kind: 'fracture' });
    const breach = essenceChoices(data, locked.state).find((e) => comesFractured(data.mods.get(e.modId)!))!;
    const both = play(locked, { kind: 'perfect-essence', modId: breach.modId, omen: 'sinistral' });
    const mods = [...both.state.prefixes, ...both.state.suffixes];
    expect(mods.filter((p) => p.fractured)).toHaveLength(2);
    const back = decodeSim(encodeSim(both), data);
    expect(back?.state).toEqual(both.state);
    expect(back?.rolls).toEqual(both.rolls);
    // An orb still locks one mod at most: a second one marked fractured is no item of ours.
    const other = mods.find((p) => !p.fractured)!;
    const lock = (list: typeof mods): typeof mods => list.map((p) => (p === other ? { ...p, fractured: true } : p));
    const two: SimItem = { ...both, state: { ...both.state, prefixes: lock([...both.state.prefixes]), suffixes: lock([...both.state.suffixes]) } };
    expect(decodeSim(encodeSim(two), data)).toBeNull();
  });
});

// "Needs a higher item level" on the odds panel listed every such mod of the base, so an Exalted Orb with the Omen of Sinistral
// Exaltation (prefixes only) also named suffixes, and a full side or a held family's mods stayed on the list: no item level adds those.
describe('"Needs a higher item level" names only what this click could add at a higher level', () => {
  const at = (level: number): SimItem => whiteSim(data.bases.get(amuletId)!, 'Stellar Amulet', level);
  const locked = (item: ItemState, move: Parameters<typeof oddsOf>[2]) => oddsOf(data, item, move, new Set()).locked;
  const sides = (item: ItemState, move: Parameters<typeof oddsOf>[2]) => [...new Set(locked(item, move).map((l) => l.side))].sort();
  const magic = (side: 'prefix' | 'suffix'): SimItem => {
    const rng = seeded(5);
    for (let i = 0; i < 200; i++) {
      const s = click(data, at(20), { kind: 'transmute' }, rng)!.item;
      if ((side === 'prefix' ? s.state.prefixes : s.state.suffixes).length === 1) return s;
    }
    throw new Error(`no ${side} rolled`);
  };
  const rareAt = (prefixes: number, suffixes: number): ItemState => {
    const rng = seeded(11);
    for (let i = 0; i < 2000; i++) {
      let s = click(data, at(20), { kind: 'alchemy' }, rng)!.item;
      while (s.state.prefixes.length + s.state.suffixes.length < prefixes + suffixes) s = click(data, s, { kind: 'exalt' }, rng)!.item;
      if (s.state.prefixes.length === prefixes && s.state.suffixes.length === suffixes) return s.state;
    }
    throw new Error('no such item rolled');
  };

  it('a white item: both sides, as before', () => {
    expect(sides(at(20).state, { kind: 'transmute' })).toEqual(['prefix', 'suffix']);
    expect(sides(at(20).state, { kind: 'alchemy' })).toEqual(['prefix', 'suffix']);
  });
  it('an omen that adds one side lists that side only, with one add or two', () => {
    const four = rareAt(2, 2), three = rareAt(1, 3);
    expect(sides(four, { kind: 'exalt' })).toEqual(['prefix', 'suffix']);
    expect(sides(four, { kind: 'exalt', omen: 'sinistral' })).toEqual(['prefix']);
    expect(sides(four, { kind: 'exalt', omen: 'dextral' })).toEqual(['suffix']);
    expect(sides(three, { kind: 'exalt', double: true })).toEqual(['prefix']);
  });
  it('a full side is not listed', () => {
    expect(sides(magic('prefix').state, { kind: 'augment' })).toEqual(['suffix']);
    expect(sides(magic('suffix').state, { kind: 'augment' })).toEqual(['prefix']);
    expect(sides(rareAt(2, 3), { kind: 'exalt' })).toEqual(['prefix']);
  });
  it('every mod listed is added by the same click at item level 100, and by none at this level', () => {
    for (const [p, s] of [[1, 3], [2, 2], [3, 1], [3, 2], [3, 3]] as const) {
      const item = rareAt(p, s);
      for (const move of [{ kind: 'exalt' }, { kind: 'exalt', tier: 'greater' }, { kind: 'chaos' }] as const) {
        const adds = (level: number) => new Set(moveOutcomes(data, { ...item, level }, move).map((o) => o.added?.modId));
        const now = adds(20), high = adds(100);
        for (const l of locked(item, move)) {
          expect(high.has(l.modId), `${p}+${s} ${move.kind}: ${l.text}`).toBe(true);
          expect(now.has(l.modId)).toBe(false);
        }
        // And nothing left out: what level 100 adds and level 20 does not is on the list.
        if (now.size > 0) expect(locked(item, move).length).toBe([...high].filter((id) => !now.has(id)).length);
      }
    }
  });
});
