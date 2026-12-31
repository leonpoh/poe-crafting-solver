import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readFileSync } from 'node:fs';
import { MIN_PLAYERS, craftId, craftIndex, startOver, stepsFit, twinKeys, visitorOf } from './craftIndex.mjs';
import { loadShippedPatch } from '../packages/engine/src/loadPatch.ts';
import { listMods, listPerfectEssences } from '../src/lib/engine.ts';
import { perfectTwinsOf, twinOf } from '../src/simple/essenceTwins.ts';

// THE CRAFT LIBRARY'S RECORDS (server/craftIndex.mjs): crafts players worked out from a white base, listed once 2 or
// more different players opened or solved them in 30 days; opens counted once a player a day from a code that is
// never kept; costs kept by day for the week's trend; everything let go on a new game patch.

const code = (w) => Buffer.from(JSON.stringify(w)).toString('base64url');
const wand = { v: 1, m: 'w', b: 'Wands', n: 'Acrid Wand', lv: 82, t: [['Wands/WandMoreSpellDamage', 4], ['Wands/IncreasedCastSpeed', 4]], sp: 1, o: 'a' };
const ring = (n) => ({ v: 1, m: 'w', b: 'Rings', ...(n === undefined ? {} : { n }), lv: 82, t: [['Rings/FireResistance', 1]], sp: 1, o: 'a' });
const ringStep = (maxQuality) => ({ kind: 'lab', from: { baseId: 'Rings', level: 82 }, targets: [{ modId: 'Rings/FireResistance', tierDisplay: 1 }], ...(maxQuality ? { maxQuality } : {}) });
const step1 = { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 4 }] };
const step2 = { kind: 'item', item: { baseId: 'Wands' }, targets: [{ modId: 'Wands/IncreasedCastSpeed', tierDisplay: 4 }] };
const A = { address: '203.0.113.1', browser: 'Firefox' };
const B = { address: '203.0.113.2', browser: 'Chrome' };
const cost = (c, pricesOf) => ({ cost: c, bound: 'exact', pricesOf, divine: 400 });

function clock(start = '2026-12-01T12:00:00Z') {
  let t = Date.parse(start);
  return { now: () => t, days: (n) => { t += n * 86_400_000; } };
}

describe('craftId', () => {
  it('is the same craft whatever the price and budget boxes say, and the target order', () => {
    const a = craftId(code(wand));
    const b = craftId(code({ ...wand, bd: '3', bg: '100', t: [...wand.t].reverse() }));
    expect(a?.id).toBe(b?.id);
    expect(a?.white).toBe(true);
  });
  it('another tier, base or "anything is fine" is another craft', () => {
    const a = craftId(code(wand))?.id;
    expect(craftId(code({ ...wand, t: [['Wands/WandMoreSpellDamage', 2], ['Wands/IncreasedCastSpeed', 4]] }))?.id).not.toBe(a);
    expect(craftId(code({ ...wand, sp: 0 }))?.id).not.toBe(a);
  });
  it('leaving the Fracturing Orb or the Omen of Whittling out is another craft (its plan and cost differ)', () => {
    const a = craftId(code(wand))?.id;
    // A link from before the options (no fr/wh) was solved with both weighed: the same craft as both on, so every
    // craft listed before 2026-12-16 keeps its id.
    expect(craftId(code({ ...wand, fr: 1, wh: 1 }))?.id).toBe(a);
    const ids = [{ fr: 0, wh: 1 }, { fr: 1, wh: 0 }, { fr: 0, wh: 0 }].map((o) => craftId(code({ ...wand, ...o }))?.id);
    for (const id of ids) expect(id).not.toBe(a);
    expect(new Set(ids).size).toBe(3);
  });
  // A Breach Ring takes 40% catalyst quality (a plain ring 20%), so its plan and cost differ; both are the base "Rings".
  it('a base whose catalyst quality goes higher is another craft; any other base name of the kind is the same one', () => {
    const plain = craftId(code(ring('Gold Ring')))?.id;
    expect(craftId(code(ring('Ruby Ring')))?.id).toBe(plain);
    expect(craftId(code(ring(undefined)))?.id).toBe(plain);
    const breach = craftId(code(ring('Breach Ring')))?.id;
    expect(breach).not.toBe(plain);
    expect(craftId(code(ring('Refined Breach Ring')))?.id).not.toBe(breach);
    // Not a name at all: the plain craft, never a throw.
    for (const n of [7, null, {}, 'toString', '__proto__']) expect(craftId(code(ring(n)))?.id).toBe(plain);
  });
  // "Quality you want" (the link's `q`) adds to the cost, so a craft at 60% is not the usual one's card.
  it('a typed quality is another craft, unless it is what the item gets anyway', () => {
    const at = (w, q) => craftId(code({ ...w, q }));
    const plain = craftId(code(ring('Gold Ring')));
    expect(plain.quality).toBeUndefined();
    // A ring's usual quality is its limit; as the page reads a link, a number is rounded and anything else is not one.
    for (const q of [20, 20.4, '30', null, NaN]) expect(at(ring('Gold Ring'), q)).toEqual(plain);
    expect(at(ring('Gold Ring'), 30).id).not.toBe(plain.id);
    expect(at(ring('Gold Ring'), 30).quality).toEqual({ want: 30, baseLimit: 20 });
    expect(at(ring('Gold Ring'), 0).id).not.toBe(plain.id);
    // Past what an infuser reaches is that much, as on the page.
    expect(at(ring('Gold Ring'), 999).id).toBe(at(ring('Gold Ring'), 30).id);
    // A Breach Ring's usual is 40%, and 60% with the Essence of the Breach's mod among the wanted ones.
    expect(at(ring('Breach Ring'), 40).id).toBe(craftId(code(ring('Breach Ring'))).id);
    const essence = { ...ring('Breach Ring'), t: [['Rings/FireResistance', 1], ['Rings/PerfectEssence_LocalMaximumQuality', 1]] };
    expect(at(essence, 60).id).toBe(craftId(code(essence)).id);
    expect(at(essence, 40).quality).toEqual({ want: 40, baseLimit: 40 });
    // A bow's usual is 20% even where the base goes to 40%; a belt has no quality to raise.
    const bow = { ...wand, b: 'Bows', n: 'Warbow', t: [['Bows/IncreasedAttackSpeed', 1]] };
    expect(at(bow, 20).id).toBe(craftId(code(bow)).id);
    expect(at(bow, 40).quality).toEqual({ want: 40, baseLimit: 40 });
    const belt = { ...ring(undefined), b: 'Belts', t: [['Belts/FireResistance', 1]] };
    expect(at(belt, 60)).toEqual(craftId(code(belt)));
    for (const n of [7, 'toString', '__proto__']) expect(at(ring(n), 30).id).toBe(at(ring('Gold Ring'), 30).id);
  });
  // The page numbers a group ("any 1 of", a total resistance) by when the player made it, never by what is in it.
  const [f, c, l] = ['FireResistance', 'ColdResistance', 'LightningResistance'].map((m) => `Rings/${m}`);
  const groups = (fire, cold) => ({ ...ring('Gold Ring'), t: [['Rings/IncreasedLife', 2], [f, 3, fire, 1], [l, 3, fire, 1], [c, 3, cold, 1], ['Rings/ChaosResistance', 3, cold, 1]] });
  it('is the same craft whichever of its groups was made first', () => {
    const a = craftId(code(groups(1, 2))).id;
    expect(craftId(code(groups(2, 1))).id).toBe(a);
    // One made again after another was taken off.
    expect(craftId(code(groups(5, 2))).id).toBe(a);
    // Other mods together, or more of them needed, is another craft.
    const other = groups(1, 2);
    other.t = other.t.map((r) => (r[0] === l ? [l, 3, 2, 1] : r[0] === c ? [c, 3, 1, 1] : r));
    expect(craftId(code(other)).id).not.toBe(a);
    expect(craftId(code({ ...groups(1, 2), t: groups(1, 2).t.map((r) => (r[2] === 1 ? [r[0], r[1], 1, 2] : r)) })).id).not.toBe(a);
    // One group alone keeps the id it was listed under, whatever its number.
    const one = (n) => ({ ...ring('Gold Ring'), t: [[f, 3, n, 1], [c, 3, n, 1]] });
    expect(craftId(code(one(1))).id).toBe('CyN0TphPNdSIa9xYyMDUZ_');
    expect(craftId(code(one(4))).id).toBe('CyN0TphPNdSIa9xYyMDUZ_');
  });
  it('anything that is not a craft code is null, never a throw', () => {
    for (const x of ['', 'not base64!', code({ b: 'Wands' }), code([1, 2]), 42, null]) expect(craftId(x)).toBeNull();
  });
});

describe('the craft index', () => {
  it('keeps a Breach Ring craft and a plain ring one apart: neither takes the other\'s steps, opens or cost', () => {
    const ix = craftIndex(null, clock());
    for (const who of [A, B]) {
      ix.seen(code(ring('Gold Ring')), [ringStep()], who);
      ix.seen(code(ring('Breach Ring')), [ringStep(40)], who);
    }
    expect(ix.listed().map((x) => [x.code, x.reqs[0].maxQuality])).toEqual([
      [code(ring('Gold Ring')), undefined], [code(ring('Breach Ring')), 40]]);
    ix.listed().forEach((x, i) => ix.priced(x.id, cost(i === 0 ? 100 : 60, '2026-12-01')));
    expect(ix.view().crafts.map((c) => [c.craft, c.cost.cost, c.opens])).toEqual([
      [code(ring('Gold Ring')), 100, 2], [code(ring('Breach Ring')), 60, 2]]);
  });

  it('keeps a craft at a typed quality apart, with the quality to price it at', () => {
    const ix = craftIndex(null, clock());
    const high = { ...ring('Gold Ring'), q: 30 };
    for (const who of [A, B]) {
      ix.seen(code(ring('Gold Ring')), [ringStep()], who);
      ix.seen(code(high), [ringStep()], who);
    }
    expect(ix.listed().map((x) => [x.code, x.quality])).toEqual([[code(ring('Gold Ring')), undefined], [code(high), { want: 30, baseLimit: 20 }]]);
  });

  it('a craft at a typed quality kept under the usual one\'s id moves, without the costs of the usual quality', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'craft-index-')), 'crafts.json');
    const high = code({ ...ring('Gold Ring'), q: 30 });
    const entry = { first: '2026-12-01', days: { '2026-12-01': 3 }, costs: { '2026-12-01': cost(60, '2026-12-01') }, code: high, reqs: [ringStep()] };
    writeFileSync(file, JSON.stringify({ v: 1, patch: 'x', resetAt: null, crafts: { [craftId(code(ring('Gold Ring'))).id]: entry }, recipes: {} }));
    const ix = craftIndex(file, clock());
    expect(ix.listed().map((x) => x.id)).toEqual([craftId(high).id]);
    expect(ix.view().crafts).toEqual([]);
    ix.priced(craftId(high).id, cost(90, '2026-12-01'));
    expect(ix.view().crafts.map((c) => [c.opens, c.cost.cost])).toEqual([[3, 90]]);
  });

  it('moves a craft kept under an older id to the id its link has now, its opens and costs with it', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'craft-index-')), 'crafts.json');
    const plain = craftId(code(ring('Gold Ring'))).id;
    const breach = craftId(code(ring('Breach Ring'))).id;
    const entry = { first: '2026-12-01', days: { '2026-12-01': 3 }, costs: { '2026-12-01': cost(60, '2026-12-01') }, code: code(ring('Breach Ring')), reqs: [ringStep(40)] };
    writeFileSync(file, JSON.stringify({ v: 1, patch: 'x', resetAt: null, crafts: { [plain]: entry }, recipes: {} }));
    expect(craftIndex(file, clock()).view().crafts.map((c) => [c.id, c.opens, c.cost.cost])).toEqual([[breach, 3, 60]]);
    // One already kept under the new id is left as it is.
    const newer = { ...entry, days: { '2026-12-01': 5 } };
    writeFileSync(file, JSON.stringify({ v: 1, patch: 'x', resetAt: null, crafts: { [plain]: entry, [breach]: newer }, recipes: {} }));
    expect(craftIndex(file, clock()).view().crafts.map((c) => [c.id, c.opens])).toEqual([[breach, 5]]);
  });

  it('counts two players who made the same groups in another order as one craft, and joins the two cards it had', () => {
    const made = (n, m) => code({ ...ring('Gold Ring'), t: [['Rings/FireResistance', 1, n, 1], ['Rings/ColdResistance', 1, n, 1], ['Rings/IncreasedLife', 1, m, 1], ['Rings/IncreasedMana', 1, m, 1]] });
    const ix = craftIndex(null, clock());
    ix.seen(made(1, 2), [ringStep()], A);
    ix.seen(made(2, 1), [ringStep()], B);
    expect(ix.listed()).toHaveLength(1);
    // Kept as two until 2026-12-30: the one more players opened stays, whichever comes first in the file.
    const entry = (craft, opens) => ({ first: '2026-12-01', days: { '2026-12-01': opens }, costs: { '2026-12-01': cost(60, '2026-12-01') }, code: craft, reqs: [ringStep()] });
    const now = craftId(made(1, 2)).id;
    for (const crafts of [
      { old1: entry(made(1, 2), 2), old2: entry(made(2, 1), 7) },
      { old2: entry(made(2, 1), 7), old1: entry(made(1, 2), 2) },
      { [now]: entry(made(1, 2), 2), old2: entry(made(2, 1), 7) },
      { old2: entry(made(2, 1), 7), [now]: entry(made(1, 2), 2) },
    ]) {
      const file = join(mkdtempSync(join(tmpdir(), 'craft-index-')), 'crafts.json');
      writeFileSync(file, JSON.stringify({ v: 1, patch: 'x', resetAt: null, crafts, recipes: {} }));
      expect(craftIndex(file, clock()).view().crafts.map((x) => [x.id, x.opens])).toEqual([[now, 7]]);
    }
  });

  it(`lists a craft only once ${MIN_PLAYERS} different players opened it, and only with a cost`, () => {
    const c = clock();
    const ix = craftIndex(null, c);
    expect(ix.seen(code(wand), [step1, step2], A)).toBe('counted');
    expect(ix.seen(code(wand), [step1, step2], A)).toBe('again');
    expect(ix.listed()).toEqual([]);
    expect(ix.seen(code(wand), [step1, step2], B)).toBe('counted');
    expect(ix.listed().map((x) => x.id)).toEqual([craftId(code(wand)).id]);
    // Listed for pricing, but the page sees it only once this server priced it.
    expect(ix.view().crafts).toEqual([]);
    ix.priced(craftId(code(wand)).id, cost(2000, '2026-12-01'));
    const shown = ix.view().crafts;
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ opens: 2, first: '2026-12-01', cost: cost(2000, '2026-12-01'), craft: code(wand) });
  });

  it('one player sending made-up browser names is still one player, so a craft is never listed on one player alone', () => {
    // The User-Agent is whatever the browser sends: counted in, one machine could list its own craft by sending
    // two (the same reason the sell-price list stopped reading it, 2026-12-03).
    const ix = craftIndex(null, clock());
    expect(ix.seen(code(wand), [step1], { address: A.address, browser: 'Firefox' })).toBe('counted');
    expect(ix.seen(code(wand), [step1], { address: A.address, browser: 'Chrome' })).toBe('again');
    expect(ix.seen(code(wand), [step1], { address: A.address, browser: 'made up 3' })).toBe('again');
    expect(ix.listed()).toEqual([]);
  });

  it('the same player on another day counts again; opens older than 30 days drop out of the count', () => {
    const c = clock();
    const ix = craftIndex(null, c);
    ix.seen(code(wand), [step1], A);
    c.days(1);
    ix.seen(code(wand), [step1], A);
    expect(ix.listed()).toHaveLength(1);
    c.days(30);
    expect(ix.listed()).toHaveLength(0);
  });

  it('refuses a held item, a craft with no step from a white base, and steps of another craft', () => {
    const ix = craftIndex(null, clock());
    expect(ix.seen(code({ ...wand, m: 'p' }), [step1], A)).toBe('not from a white base');
    expect(ix.seen(code(wand), [step2], A)).toBe('not a craft from a white base');
    expect(ix.seen(code(wand), [{ ...step1, from: { baseId: 'Boots_dex', level: 82 } }], A)).toBe('steps of another craft');
    expect(ix.seen(code(wand), [{ ...step1, targets: [{ modId: 'Wands/SomethingElse', tierDisplay: 1 }] }], A)).toBe('steps of another craft');
    expect(ix.seen(code(wand), [], A)).toBe('no steps');
    expect(ix.seen('nope', [step1], A)).toBe('not a craft');
  });

  it('a step this server does not check is refused (isStep)', () => {
    const ix = craftIndex(null, { ...clock(), isStep: (r) => r.kind === 'lab' });
    expect(ix.seen(code(wand), [step1, step2], A)).toBe('not a craft from a white base');
  });

  it('keeps the costs of the last 8 days, oldest first, for the trend', () => {
    const c = clock();
    const ix = craftIndex(null, c);
    const id = craftId(code(wand)).id;
    ix.seen(code(wand), [step1], A);
    ix.seen(code(wand), [step1], B);
    for (let d = 0; d < 10; d++) { ix.priced(id, cost(1000 + d, new Date(c.now()).toISOString().slice(0, 10))); c.days(1); }
    c.days(-1);
    const h = ix.view().crafts[0].history;
    expect(h).toHaveLength(8);
    expect(h[0].cost).toBe(1002);
    expect(h.at(-1).cost).toBe(1009);
  });

  it('a craft priced on a price sheet older than the week stays listed, at that cost, with no trend', () => {
    const c = clock();
    const ix = craftIndex(null, c);
    const id = craftId(code(wand)).id;
    ix.seen(code(wand), [step1], A);
    ix.seen(code(wand), [step1], B);
    // The sheet the server prices from is three weeks old (its refresh failing): still listed, at that day's cost.
    ix.priced(id, cost(1500, '2026-11-10'));
    c.days(1);
    ix.seen(code(wand), [step1], A);
    const shown = ix.view().crafts;
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ cost: cost(1500, '2026-11-10'), history: [] });
  });

  it('a recipe grade\'s craft counts under the recipe and is never listed as a player\'s craft', () => {
    const ix = craftIndex(null, clock());
    const id = craftId(code(wand)).id;
    ix.seen(code(wand), [step1], A);
    ix.seen(code({ ...wand, bd: '2' }), [step1], B);
    ix.priced(id, cost(2000, '2026-12-01'));
    ix.pricedRecipe('caster-wand/t14', cost(1500, '2026-12-01'));
    const v = ix.view({ 'caster-wand/t14': code(wand) });
    expect(v.crafts).toEqual([]);
    expect(v.recipes['caster-wand/t14']).toEqual({ opens: 2, history: [{ date: '2026-12-01', cost: 1500, divine: 400 }] });
  });

  it('a new patch starts over: no craft, no count, the day kept', () => {
    const ix = craftIndex(null, clock());
    ix.adopt('0.5.0');
    ix.seen(code(wand), [step1], A);
    ix.seen(code(wand), [step1], B);
    ix.reset('0.6.0');
    expect(ix.patch).toBe('0.6.0');
    expect(ix.resetAt).toBe('2026-12-01');
    expect(ix.listed()).toEqual([]);
    // The same player is counted again after it: the day's matches went too.
    expect(ix.seen(code(wand), [step1], A)).toBe('counted');
  });

  it('is kept on disk, and nothing about a player is written', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'craft-index-'));
    const file = join(dir, 'craft-index.json');
    const ix = craftIndex(file, clock());
    ix.adopt('0.5.0');
    ix.seen(code(wand), [step1], A);
    await ix.flush();
    const { readFileSync } = await import('node:fs');
    const text = readFileSync(file, 'utf8');
    expect(text).not.toContain(A.address);
    expect(text).not.toContain(A.browser);
    expect(text).not.toContain(visitorOf(A.address, Buffer.alloc(32)));
    const again = craftIndex(file, clock());
    expect(again.patch).toBe('0.5.0');
    again.seen(code(wand), [step1], B);
    expect(again.listed()).toHaveLength(1);
  });
});

describe('visitorOf', () => {
  it('matches the same player under one secret, and no longer under the next day\'s', () => {
    const s1 = Buffer.alloc(32, 1);
    const s2 = Buffer.alloc(32, 2);
    expect(visitorOf('1.2.3.4', s1)).toBe(visitorOf('1.2.3.4', s1));
    expect(visitorOf('1.2.3.4', s1)).not.toBe(visitorOf('1.2.3.5', s1));
    expect(visitorOf('1.2.3.4', s1)).not.toBe(visitorOf('1.2.3.4', s2));
  });
});

describe('stepsFit', () => {
  it('holds a step 2 from the item to the craft\'s mods', () => {
    const c = craftId(code(wand));
    expect(stepsFit(c, [step1, step2])).toBe(true);
    expect(stepsFit(c, [{ ...step2, targets: [{ modId: 'Boots/Other', tierDisplay: 1 }] }])).toBe(false);
  });

  // The page asks for a wanted mod OR its essence twin (src/simple/essenceTwins.ts): the Caster wand example's step 1
  // aims for "Wands/Essence_WeaponCasterDamagePrefix" beside "Wands/WandMoreSpellDamage". Until 2026-12-02 that read as
  // another craft's steps and the example was never counted (POST /api/library/seen answered 400).
  it('takes a wanted mod\'s essence twin, from the shipped game data, and nothing else', () => {
    const twinKey = twinKeys(JSON.parse(readFileSync('data/patches/0.5.0/mods.json', 'utf8')));
    const c = craftId(code(wand));
    const twinStep = { ...step1, targets: [{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 4, slot: 1 }, { modId: 'Wands/Essence_WeaponCasterDamagePrefix', tierDisplay: 1, slot: 1 }] };
    expect(stepsFit(c, [twinStep, step2], twinKey)).toBe(true);
    expect(stepsFit(c, [twinStep, step2])).toBe(false);
    // Another essence mod (not the twin of a wanted one) still doesn't fit.
    const other = { ...step1, targets: [{ modId: 'Wands/Essence_IncreasedCastSpeed', tierDisplay: 1 }] };
    expect(twinKey('Wands/Essence_IncreasedCastSpeed')).toBeDefined();
    expect(stepsFit(craftId(code({ ...wand, t: [['Wands/WandMoreSpellDamage', 4]] })), [other], twinKey)).toBe(false);
    const ix = craftIndex(null, { ...clock(), twinKey });
    expect(ix.seen(code(wand), [twinStep, step2], A)).toBe('counted');
  });

  // Since 2026-12-20 the page also asks a rolled mod OR the Perfect Essence's (or Alloy's) mod that prints it with its
  // number filled in (essenceTwins.ts `perfectTwinsOf`): a wand wanting "+# to Level of all Spell Skills" at +2 sends
  // a step aiming for "Wands/PerfectEssence_IncreaseSocketedGemLevel" ("+2 to Level of all Spell Skills") beside it.
  // The server's key named only rolled and essence mods, so those steps read as another craft's and the craft was
  // never counted in the library.
  it('takes a wanted mod\'s Perfect Essence twin, and not another Perfect Essence mod', () => {
    const twinKey = twinKeys(JSON.parse(readFileSync('data/patches/0.5.0/mods.json', 'utf8')));
    const spellWand = { ...wand, t: [['Wands/GlobalIncreaseSpellSkillGemLevelWeapon', 2], ['Wands/IncreasedCastSpeed', 4]] };
    const c = craftId(code(spellWand));
    const perfectStep = { ...step1, targets: [
      { modId: 'Wands/GlobalIncreaseSpellSkillGemLevelWeapon', tierDisplay: 2, slot: 1 },
      { modId: 'Wands/PerfectEssence_IncreaseSocketedGemLevel', tierDisplay: 1, slot: 1 },
    ] };
    expect(stepsFit(c, [perfectStep, step2], twinKey)).toBe(true);
    const ix = craftIndex(null, { ...clock(), twinKey });
    expect(ix.seen(code(spellWand), [perfectStep, step2], A)).toBe('counted');
    // A Perfect Essence mod that prints no wanted mod still doesn't fit.
    const other = { ...step1, targets: [{ modId: 'Wands/PerfectEssence_IncreasedCastSpeed', tierDisplay: 1 }] };
    expect(stepsFit(c, [other], twinKey)).toBe(false);
  });

  // The server's key must pair every mod the page pairs, on every shipped base, or that craft goes uncounted.
  it('names every pair the page asks as either by one key, on every shipped base', () => {
    const twinKey = twinKeys(JSON.parse(readFileSync('data/patches/0.5.0/mods.json', 'utf8')));
    const data = loadShippedPatch('data/patches/0.5.0');
    let pairs = 0;
    for (const baseId of data.bases.keys()) {
      const own = listMods(data, baseId);
      const all = [...own.prefixes, ...own.suffixes, ...listPerfectEssences(data, baseId)];
      for (const mod of all) {
        const twins = [twinOf(mod, all), ...perfectTwinsOf(mod, all)].filter(Boolean);
        for (const twin of twins) {
          pairs++;
          expect(twinKey(twin.id), `${mod.id} <=> ${twin.id}`).toBeDefined();
          expect(twinKey(twin.id), `${mod.id} <=> ${twin.id}`).toBe(twinKey(mod.id));
        }
      }
    }
    expect(pairs).toBeGreaterThan(0);
  });
});

describe('startOver', () => {
  it('empties each folder but what it keeps', async () => {
    const root = mkdtempSync(join(tmpdir(), 'start-over-'));
    const lib = join(root, 'library');
    const answers = join(root, 'answers');
    const shares = join(root, 'shares');
    for (const d of [lib, answers, shares, join(lib, 'unchecked')]) mkdirSync(d, { recursive: true });
    writeFileSync(join(lib, 'a.pack.gz'), 'x');
    writeFileSync(join(lib, 'unchecked', 'b.pack.gz'), 'x');
    writeFileSync(join(lib, 'craft-index.json'), '{}');
    writeFileSync(join(answers, 'c.gz'), 'x');
    writeFileSync(join(shares, 'd.json.gz'), 'x');
    await startOver([lib, answers, join(root, 'missing')], [join(lib, 'craft-index.json')]);
    expect(readdirSync(lib)).toEqual(['craft-index.json']);
    expect(readdirSync(answers)).toEqual([]);
    expect(existsSync(join(shares, 'd.json.gz'))).toBe(true);
  });
});
