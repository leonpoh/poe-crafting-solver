import { describe, it, expect } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { LISTS_PER_DAY, baseDivOf, planMakes, profitListings, readListing, replaces, tierFloors } from './profitListings.mjs';
import { twinKeys } from './craftIndex.mjs';
import { cleanSpec } from '../src/lib/sellPrice.ts';
import { loadShippedPatch } from '../packages/engine/src/loadPatch.ts';
import { listMods } from '../src/lib/engine.ts';
import { twinOf, twinTier } from '../src/simple/essenceTwins.ts';

// PROFIT CRAFTS FROM TYPED PRICES (the maintainer's call, 2026-12-18): a craft is listed only when its saved plan makes
// the item the price is for, from a white base, and costs less than the price, the white base the link pays for
// counted. The cost is read off the plan, never taken from the player.

const SHARE = /^[A-Za-z0-9_-]{22}$/;
const spec = { base: 'Rings', league: 'Fate of the Vaal', mods: [['FireRes', 2, 0, 0], ['Life', 1, 0, 0]], name: 'Gold Ring' };
/** A craft code (share.ts): base64url JSON, a white start of `b` with the white base priced `bd`. */
const code = (over = {}) => Buffer.from(JSON.stringify({ v: 1, m: 'w', b: 'Rings', lv: 80, t: [], bd: '1', sp: 0, o: 'a', ...over })).toString('base64url');
/** A saved plan: a white start of `baseId`, each mod aimed for at a tier, its cost read by `planCost` below. */
const plan = (targets, { baseId = 'Rings', from = { baseId, level: 80 }, cost = 1000, bound = 'exact', craft = code(), then = [] } = {}) =>
  JSON.stringify({
    stages: [{ req: { kind: 'lab', from, targets: targets.map(input) } }, ...then.map((t) => ({ req: { kind: 'item', item: { baseId, level: 80 }, targets: t.map(input) } }))],
    cost: { cost, bound, pricesOf: '2026-12-17', divine: 400, craft },
  });
/** A target as a step asks it: `[modId, tierDisplay, slot?, need?]` (engineTypes.ts TargetInput). */
function input([modId, tierDisplay, slot, need]) {
  return { modId, tierDisplay, ...(slot === undefined ? {} : { slot }), ...(need === undefined ? {} : { need }) };
}
/** A mod's words for the test: `Essence_X` prints as `X` (craftIndex.mjs `twinKeys`). */
const twinKey = (id) => `w|${id.replace(/^Essence_/, '')}`;
/** The lowest number a mod's tier gives, for the test's mods: life's tiers 1..3 give 120, 100, 85; the essence's 1..2 give 120, 85. */
const FLOORS = { Life: [120, 100, 85], Essence_Life: [120, 85], FireRes: [40, 35, 30], ColdRes: [40, 35, 30], LightningRes: [40, 35, 30] };
const floorAt = (id, tier) => FLOORS[id]?.[tier - 1];

function setup({ file } = {}) {
  let t = Date.parse('2026-12-18T05:00:00Z');
  const shares = new Map();
  const l = profitListings({
    file, dataHash: 'd1', delayMs: 1, now: () => t,
    planCost: (text) => JSON.parse(text).cost,
    withPlan: (id, use) => Promise.resolve(use(shares.get(id) ?? null)),
    twinKey, floorAt,
  });
  return { l, shares, later: (ms) => { t += ms; } };
}
const id = (c) => c.repeat(22);

describe('Profit crafts from typed prices', () => {
  it('keeps the tiers a price was read at, and refuses any that are not the craft\'s own, bettered', () => {
    const read = (b) => readListing(JSON.stringify({ spec: { base: 'Boots', league: 'L', mods: [['Boots/Life', 4, 0, 0]] }, price: 5, ...b }), cleanSpec, /^x$/);
    expect(read({ tiers: [['Boots/Life', 2]] })).toMatchObject({ price: 5, tiers: [['Boots/Life', 2]] });
    expect(read({}).tiers).toBeUndefined();
    for (const tiers of [[['Boots/Life', 5]], [['Boots/Life', 0]], [['Boots/Mana', 1]], [['Boots/Life', 2], ['Boots/Mana', 1]], [], 'x']) expect(read({ tiers })).toBeNull();
    expect(read({ tiers: [['Boots/Life', 2]], three: [1, 2, 3] })).toBeNull();
  });

  it('works the price out from three results itself, a missing one counted as the one before it', () => {
    const read = (o) => readListing(JSON.stringify({ spec, ...o }), cleanSpec, SHARE);
    expect(read({ three: [300, 600, 900], price: 9e9 })).toMatchObject({ price: 600, three: [300, 600, 900] });
    expect(read({ three: [300, 600, null] })).toMatchObject({ price: 500, three: [300, 600, null] });
    expect(read({ three: [null, 600, 900] })).toBeNull();
    expect(read({ three: [300, -1, 900] })).toBeNull();
    expect(read({ three: [300, 600] })).toBeNull();
    expect(read({ three: 'x', price: 5 })).toBeNull();
  });

  it('lists a craft whose plan costs less than the typed price, the white base counted', async () => {
    const { l, shares } = setup();
    shares.set(id('A'), plan([['Life', 1], ['FireRes', 2]]));
    // 1,000 ex of steps + a 1 div base at 400 ex = 1,400 ex.
    expect(await l.add(spec, 1_399, id('A'))).toEqual({ ok: true, listed: false });
    expect(l.list().crafts).toHaveLength(0);
    expect(await l.add(spec, 1_500, id('A'))).toEqual({ ok: true, listed: true });
    const [c] = l.list().crafts;
    expect(c).toMatchObject({ spec, share: id('A'), craft: code(), baseDiv: 1, cost: { cost: 1_400, bound: 'exact', pricesOf: '2026-12-17', divine: 400 } });
  });

  it('refuses a plan that makes another item: another base, a held item, or a mod aimed lower than the price is for', async () => {
    const { l, shares } = setup();
    shares.set(id('B'), plan([['Life', 1], ['FireRes', 2]], { baseId: 'Amulets' }));
    shares.set(id('C'), plan([['Life', 1], ['FireRes', 2]], { from: { item: { baseId: 'Rings', level: 80 } } }));
    shares.set(id('D'), plan([['Life', 1], ['FireRes', 3]]));
    shares.set(id('E'), plan([['Life', 1]]));
    for (const s of ['B', 'C', 'D', 'E']) expect(await l.add(spec, 1e9, id(s))).toEqual({ ok: false, why: 'not this craft' });
    expect(await l.add(spec, 1e9, id('Z'))).toEqual({ ok: false, why: 'no plan' });
    // Aimed better than asked is the same item, at a cost that is no lower.
    shares.set(id('F'), plan([['Life', 1], ['FireRes', 1]]));
    expect((await l.add(spec, 1e9, id('F'))).listed).toBe(true);
  });

  it('refuses a plan that lets a wanted mod be one of several, or needs fewer of a group than the price is for', async () => {
    // Fire resistance on its own, but the plan takes "any 1 of fire, cold": it may make cold, an item worth less, and
    // its cost is the cost of that easier item.
    const { l, shares } = setup();
    shares.set(id('A'), plan([['Life', 1], ['FireRes', 2, 1], ['ColdRes', 2, 1]]));
    // "Any 2 of fire, cold, lightning" priced, the plan needs 1 of them.
    const grouped = { ...spec, mods: [['ColdRes', 2, 1, 2], ['FireRes', 2, 1, 2], ['LightningRes', 2, 1, 2], ['Life', 1, 0, 0]] };
    shares.set(id('B'), plan([['Life', 1], ['FireRes', 2, 4], ['ColdRes', 2, 4], ['LightningRes', 2, 4]]));
    // A split plan whose step 1 names fire resistance and whose finishing step drops it.
    shares.set(id('C'), plan([['Life', 1], ['FireRes', 2]], { then: [[['Life', 1]]] }));
    expect(await l.add(spec, 1e9, id('A'))).toEqual({ ok: false, why: 'not this craft' });
    expect(await l.add(grouped, 1e9, id('B'))).toEqual({ ok: false, why: 'not this craft' });
    expect(await l.add(spec, 1e9, id('C'))).toEqual({ ok: false, why: 'not this craft' });
    expect(l.list().crafts).toHaveLength(0);
  });

  it('lists the plans the page makes: a group asked as the price is for, a mod asked with its essence twin, a split', async () => {
    const { l, shares } = setup();
    const grouped = { ...spec, mods: [['ColdRes', 2, 1, 2], ['FireRes', 2, 1, 2], ['LightningRes', 2, 1, 2], ['Life', 1, 0, 0]] };
    // The page numbers the group 4 and asks the essence twin of life in a slot of its own (essenceTwins.ts).
    shares.set(id('A'), plan([['Life', 1, 5], ['Essence_Life', 1, 5], ['FireRes', 2, 4, 2], ['ColdRes', 2, 4, 2], ['LightningRes', 2, 4, 2]]));
    expect((await l.add(grouped, 1e9, id('A'))).listed).toBe(true);
    // Better than asked: every one of the three, or more of a group than it needs.
    shares.set(id('B'), plan([['Life', 1], ['FireRes', 2], ['ColdRes', 2], ['LightningRes', 2]]));
    expect((await l.add(grouped, 1e9, id('B'))).listed).toBe(true);
    shares.set(id('C'), plan([['Life', 1]], { then: [[['Life', 1], ['FireRes', 1]]] }));
    expect((await l.add(spec, 1e9, id('C'))).listed).toBe(true);
  });

  // A plan sent to the server is a player's file, not the page's: until 2026-12-20 a mod's essence twin was held to the
  // spec's groups (`groupsKept`) but to no tier, so a plan asking life at T1 "or its essence at its lowest level" was
  // listed as making the T1 item, at the cost of the easier one.
  it('refuses a plan that asks a wanted mod\'s essence twin at a lower number than the price is for', async () => {
    const { l, shares } = setup();
    shares.set(id('A'), plan([['Life', 1, 5], ['Essence_Life', 2, 5], ['FireRes', 2]]));
    expect(await l.add(spec, 1e9, id('A'))).toEqual({ ok: false, why: 'not this craft' });
    // A twin whose number can't be read is refused too: the check is strict, like the rest of `planMakes`.
    shares.set(id('B'), plan([['Life', 1, 5], ['Essence_Life', 9, 5], ['FireRes', 2]]));
    expect(await l.add(spec, 1e9, id('B'))).toEqual({ ok: false, why: 'not this craft' });
    // The twin at a number as high as asked is the same item.
    shares.set(id('C'), plan([['Life', 1, 5], ['Essence_Life', 1, 5], ['FireRes', 2]]));
    expect((await l.add(spec, 1e9, id('C'))).listed).toBe(true);
  });

  it('on the shipped data, lists every twin the page asks (essenceTwins.ts) and refuses each one a tier looser', () => {
    const modsFile = JSON.parse(readFileSync('data/patches/0.5.0/mods.json', 'utf8'));
    const key = twinKeys(modsFile);
    const floor = tierFloors(modsFile);
    const data = loadShippedPatch('data/patches/0.5.0');
    let kept = 0;
    let refused = 0;
    const wrong = [];
    for (const baseId of data.bases.keys()) {
      const { prefixes, suffixes } = listMods(data, baseId);
      const all = [...prefixes, ...suffixes];
      for (const mod of all) {
        if (mod.source !== 'normal') continue;
        const twin = twinOf(mod, all);
        // A pair the server can't tell is one mod (`twinKeys`) is refused by `groupsKept` before any tier is read.
        if (!twin || key(mod.id) === undefined || key(mod.id) !== key(twin.id)) continue;
        for (const t of mod.tiers) {
          const tt = twinTier(mod, t.display, twin);
          if (tt === undefined) continue;
          const one = { base: baseId, league: 'L', mods: [[mod.id, t.display, 0, 0]], name: 'x' };
          const asked = (d) => plan([[mod.id, t.display, 1], [twin.id, d, 1]], { baseId });
          if (!planMakes(asked(tt), one, key, floor)) wrong.push(`kept ${mod.id} T${t.display} + ${twin.id} T${tt}`); else kept++;
          // One tier looser, where that gives a lower number than the price is for.
          const looser = twin.tiers.find((x) => x.display === tt + 1);
          if (looser && Number(/\d+/.exec(looser.range)?.[0]) < Number(/\d+/.exec(t.range)?.[0])) {
            if (planMakes(asked(tt + 1), one, key, floor)) wrong.push(`listed ${mod.id} T${t.display} + ${twin.id} T${tt + 1}`); else refused++;
          }
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(kept).toBeGreaterThan(100);
    expect(refused).toBeGreaterThan(50);
  });

  it('never lists a craft whose link counts the white base as free, or whose cost is only a floor', async () => {
    const { l, shares } = setup();
    shares.set(id('A'), plan([['Life', 1], ['FireRes', 2]], { craft: code({ bd: undefined }) }));
    shares.set(id('B'), plan([['Life', 1], ['FireRes', 2]], { craft: code({ bd: '0' }) }));
    shares.set(id('C'), plan([['Life', 1], ['FireRes', 2]], { bound: 'lower' }));
    expect(await l.add(spec, 1e9, id('A'))).toEqual({ ok: false, why: 'no base price' });
    expect(await l.add(spec, 1e9, id('B'))).toEqual({ ok: false, why: 'no base price' });
    expect(await l.add(spec, 1e9, id('C'))).toEqual({ ok: true, listed: false });
    expect(l.list().crafts).toHaveLength(0);
  });

  it('reads the white base from the link only when it is a white start of the same base', () => {
    expect(baseDivOf(code({ bd: '1,5' }), 'Rings')).toBe(1.5);
    expect(baseDivOf(code({ m: 'p' }), 'Rings')).toBeNull();
    expect(baseDivOf(code(), 'Amulets')).toBeNull();
    expect(baseDivOf('not base64 json', 'Rings')).toBeNull();
  });

  it('keeps one listing per craft: a cheaper plan replaces a dearer one, never the other way', async () => {
    const { l, shares } = setup();
    shares.set(id('A'), plan([['Life', 1], ['FireRes', 2]], { cost: 1000 }));
    shares.set(id('B'), plan([['Life', 1], ['FireRes', 2]], { cost: 800 }));
    await l.add(spec, 5_000, id('A'));
    await l.add(spec, 5_000, id('B'));
    await l.add(spec, 5_000, id('A'));
    expect(l.list().crafts.map((c) => c.share)).toEqual([id('B')]);
    expect(replaces({ pricesOf: '2026-12-18', cost: 2, bound: 'exact' }, { pricesOf: '2026-12-17', cost: 1, bound: 'exact' })).toBe(true);
  });

  it('lets one address list LISTS_PER_DAY times a day', async () => {
    const { l, shares, later } = setup();
    shares.set(id('A'), plan([['Life', 1], ['FireRes', 2]]));
    for (let i = 0; i < LISTS_PER_DAY; i++) expect((await l.add(spec, 5_000, id('A'), { address: 'x' })).ok).toBe(true);
    expect(await l.add(spec, 5_000, id('A'), { address: 'x' })).toEqual({ ok: false, why: 'limit' });
    expect((await l.add(spec, 5_000, id('A'), { address: 'y' })).ok).toBe(true);
    later(24 * 3600 * 1000);
    expect((await l.add(spec, 5_000, id('A'), { address: 'x' })).ok).toBe(true);
  });

  it('outlasts a restart, and is wiped when the game data changes', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'listings-')), 'l.json');
    const a = setup({ file });
    a.shares.set(id('A'), plan([['Life', 1], ['FireRes', 2]]));
    await a.l.add(spec, 5_000, id('A'));
    a.l.flush();
    expect(setup({ file }).l.list().crafts).toHaveLength(1);
    const other = profitListings({ file, dataHash: 'd2', planCost: () => null, readShare: () => null });
    expect(other.list().crafts).toHaveLength(0);
  });

  it('reads a typed price strictly', () => {
    const ok = JSON.stringify({ spec, price: 12.5, share: id('A') });
    expect(readListing(ok, cleanSpec, SHARE)).toMatchObject({ price: 12.5, share: id('A') });
    expect(readListing(JSON.stringify({ spec, price: 3 }), cleanSpec, SHARE)).not.toHaveProperty('share');
    for (const bad of [{ spec, price: 0 }, { spec, price: -1 }, { spec, price: '5' }, { spec, price: 5, share: 'short' }, { spec: { base: 'x' }, price: 5 }]) {
      expect(readListing(JSON.stringify(bad), cleanSpec, SHARE)).toBeNull();
    }
    expect(readListing('not json', cleanSpec, SHARE)).toBeNull();
  });

  it('planMakes reads a broken plan as no plan', () => {
    expect(planMakes('{', spec)).toBe(false);
    expect(planMakes(JSON.stringify({ stages: [] }), spec)).toBe(false);
  });

  // 2026-12-20: the page asks a rolled mod OR the Perfect Essence mod that prints it (essenceTwins.ts), so a wand
  // wanting +2 spell skills has a step whose slot holds both. With the shipped data's keys that is still the one mod.
  it('takes a plan asking a wanted mod with its Perfect Essence twin, from the shipped data', () => {
    const modsFile = JSON.parse(readFileSync('data/patches/0.5.0/mods.json', 'utf8'));
    const keys = twinKeys(modsFile);
    const wand = { base: 'Wands', league: 'Fate of the Vaal', mods: [['Wands/GlobalIncreaseSpellSkillGemLevelWeapon', 2, 0, 0]], name: 'Acrid Wand' };
    const text = plan([['Wands/GlobalIncreaseSpellSkillGemLevelWeapon', 2, 1], ['Wands/PerfectEssence_IncreaseSocketedGemLevel', 1, 1]], { baseId: 'Wands' });
    expect(planMakes(text, wand, keys, tierFloors(modsFile))).toBe(true);
    // Asked at a level the essence's +2 can't reach (tier 1: +3), the essence makes an easier item.
    expect(planMakes(text, { ...wand, mods: [['Wands/GlobalIncreaseSpellSkillGemLevelWeapon', 1, 0, 0]] }, keys, tierFloors(modsFile))).toBe(false);
  });
});
