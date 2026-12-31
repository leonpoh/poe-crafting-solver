import { describe, it, expect, beforeEach } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { RECIPES, recipeView } from './recipes.ts';
import { encodeCraft, type SharedCraft } from './share.ts';
import { readLibrary } from './libraryData.ts';
import { listDesecrated, listMods } from '../lib/engine.ts';
import { membersOf, pseudoTargets } from './pseudo.ts';
import { baseArtUrl } from './art.ts';
import {
  NO_FILTERS, SAVED_KEY, difficultyOf, modCount, statusOf, entriesOf, pickEntry, filterEntries, modChoices, tagChoices, playerEntry, readSaved, similarTo, slotOf, sortEntries, statSortValue, textMatches,
  trendOf, typeChoices, writeSaved, type Entry, type Filters,
} from './libraryBrowse.ts';

// THE CRAFT LIBRARY AS BROWSED (libraryBrowse.ts): the hand-picked recipes and the players' crafts the server lists,
// as one list; the search with players' short words; filters by source, item type and modifiers; the sorts; the
// week's trend; the crafts one mod away; the crafts saved in this browser.

const data = loadShippedPatch('data/patches/0.5.0');
// The library's first twelve recipes, so a recipe added to the shipped list later moves no expectation here.
const FIRST = new Set(['caster-wand', 'speed-boots', 'resistance-ring', 'life-amulet', 'elemental-quarterstaff', 'physical-bow', 'spell-staff',
  'attack-gloves', 'energy-shield-helmet', 'life-robe', 'resistance-belt', 'fire-ruby']);
const views = RECIPES.filter((r) => FIRST.has(r.id)).map((r) => recipeView(data, r));
const wand = (targets: SharedCraft['targets'], over: Partial<SharedCraft> = {}): string => encodeCraft({
  startMode: 'white', baseId: 'Wands', baseName: 'Acrid Wand', level: 82, startText: '', targets, runes: [], baseDiv: '', budgetDiv: '',
  spare: true, split: 'auto', fracture: true, whittle: true, ...over,
});
const gemWand = wand([{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 1 }, { modId: 'Wands/GlobalIncreaseSpellSkillGemLevelWeapon', tierDisplay: 1 }]);
const day = (date: string, cost: number) => ({ date, cost, divine: 100 });
const server = (crafts: unknown[], recipes: Record<string, unknown> = {}) => readLibrary({ patch: '0.5.0', resetAt: null, crafts, recipes });
const player = (id: string, craft: string, cost: number, opens: number, first = '2026-11-28', history = [day('2026-12-01', cost)]) => ({
  id, craft, cost: { cost, bound: 'exact', pricesOf: '2026-12-01', divine: 100 }, opens, first, history,
});
const all = (lib = server([player('gem', gemWand, 5000, 7)])): Entry[] => entriesOf(data, views, lib);
const f = (over: Partial<Filters>): Filters => ({ ...NO_FILTERS, ...over });
const titles = (es: readonly Entry[]): string[] => es.map((e) => e.key);

describe('entries', () => {
  it('reads a player\'s craft from its link: base, type, slot, mods at their tiers, one grade with its cost', () => {
    const e = all().find((x) => x.source === 'player')!;
    expect(e).toMatchObject({ key: 'player:gem', title: 'Acrid Wand', base: 'Acrid Wand', type: 'Wands', slot: 'Weapon', opens: 7, craft: gemWand });
    expect(e.mods.map((m) => m.tier)).toEqual([1, 1]);
    expect(e.grades).toHaveLength(1);
    expect(e.grades[0]!.cost?.div).toBe(50);
  });
  it('leaves out a player\'s craft its code does not read whole from a white base', () => {
    const bad = [wand([{ modId: 'Wands/NoSuchMod', tierDisplay: 1 }]), wand([{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 1 }], { startMode: 'paste', startText: 'x' }), 'not-a-code'];
    for (const c of bad) expect(playerEntry(data, server([player('x', c, 1, 2)]).crafts[0]!)).toBeNull();
  });
  it('a hand-picked recipe counts the opens of all its grades', () => {
    const lib = server([], { 'caster-wand/t1': { opens: 3, history: [] }, 'caster-wand/t14': { opens: 4, history: [] } });
    expect(all(lib).find((e) => e.key === 'pick:caster-wand')!.opens).toBe(7);
  });
  it('a hand-picked recipe offers only its grades with a cost; one with none yet offers every grade', () => {
    const r = RECIPES.find((x) => x.id === 'caster-wand')!;
    const rec = { cost: 500, bound: 'exact' as const, pricesOf: '2026-12-05', divine: 100 };
    const some = pickEntry(data, recipeView(data, { ...r, grades: { t12: rec } }));
    expect(some.grades.map((g) => g.id)).toEqual(['t12']);
    const none = pickEntry(data, recipeView(data, { ...r, grades: {} }));
    expect(none.grades.map((g) => g.id)).toEqual(['t1', 't12', 't14']);
  });
  it('slots by category', () => {
    expect([slotOf('Rings'), slotOf('Jewels'), slotOf('Body_Armours'), slotOf('Quarterstaves')]).toEqual(['Jewellery', 'Jewel', 'Armour', 'Weapon']);
  });
});

describe('search', () => {
  const boots = (): Entry => all().find((e) => e.key === 'pick:speed-boots')!;
  it('takes players\' short words and plurals, and matches at the start of a word', () => {
    expect(textMatches(boots(), 'ms')).toBe(true);
    expect(textMatches(boots(), 'hp res')).toBe(true);
    expect(textMatches(boots(), 'resistances')).toBe(true);
    expect(textMatches(boots(), 'esistance')).toBe(false);
    expect(textMatches(boots(), 'crit')).toBe(false);
  });
});

describe('filters', () => {
  it('by source', () => {
    expect(filterEntries(all(), f({ source: 'player' })).map((e) => e.key)).toEqual(['player:gem']);
    expect(filterEntries(all(), f({ source: 'pick' })).every((e) => e.source === 'pick')).toBe(true);
  });
  it('by item type, with each type counted under the other filters', () => {
    const shown = filterEntries(all(), f({ types: ['Wands'] }));
    expect(titles(shown).sort()).toEqual(['pick:caster-wand', 'player:gem']);
    const weapons = typeChoices(all(), f({ source: 'player' })).find((g) => g.slot === 'Weapon')!;
    expect(weapons.types.find((c) => c.key === 'Wands')!.count).toBe(1);
    expect(weapons.types.find((c) => c.key === 'Bows')!.count).toBe(0);
  });
  it('by how good the mods must be: a player\'s craft only where every mod it asks for fits the grade', () => {
    const asks = (a: number, b: number): string => wand([{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: a }, { modId: 'Wands/GlobalIncreaseSpellSkillGemLevelWeapon', tierDisplay: b }]);
    const es = all(server([player('best', asks(1, 1), 1, 1), player('good', asks(1, 2), 1, 1), player('fair', asks(4, 1), 1, 1), player('low', asks(5, 1), 1, 1)]));
    const kept = (grade: string): string[] => titles(filterEntries(es, f({ grade, source: 'player' })));
    expect(kept('t1')).toEqual(['player:best']);
    expect(kept('t12')).toEqual(['player:best', 'player:good']);
    expect(kept('t14')).toEqual(['player:best', 'player:good', 'player:fair']);
    expect(kept('')).toHaveLength(4);
    // A hand-picked recipe is offered at every grade.
    expect(filterEntries(es, f({ grade: 't1', source: 'pick' }))).toHaveLength(views.length);
  });
  it('by modifiers: all of them, or any', () => {
    const es = all();
    const spell = es.find((e) => e.key === 'player:gem')!.mods[0]!.key;
    const gem = es.find((e) => e.key === 'player:gem')!.mods[1]!.key;
    // The same words on another base are the same modifier: the spell staff has both too.
    const both = titles(filterEntries(es, f({ mods: [spell, gem] })));
    expect(both).toContain('player:gem');
    expect(both).not.toContain('pick:caster-wand');
    expect(titles(filterEntries(es, f({ mods: [spell, gem], mode: 'any' }))).sort()).toEqual(expect.arrayContaining(['pick:caster-wand', 'player:gem']));
  });
  it('the modifier list finds by words, the commonest first, and always lists a picked one', () => {
    const list = modChoices(all(), NO_FILTERS, 'cast speed');
    expect(list[0]!.text).toMatch(/Cast Speed/);
    const picked = list[0]!.key;
    expect(modChoices(all(), f({ mods: [picked] }), 'movement').map((m) => m.key)).toContain(picked);
  });
});

describe('budget', () => {
  // A cost the app cannot know exactly is a bound ("at most X", "at least X"): only the side of the budget the bound
  // settles is said. "At most 120 div" under a 100 div budget may well fit, so it is not "over budget"; "at least 40
  // div" under the same budget may not, so it is not "within" either. Both read as "cost unknown", which the filter keeps.
  const grade = (cost: number, bound: 'exact' | 'lower' | 'upper') =>
    ({ id: 'x', cost: { exalts: cost * 100, bound, divine: 100, div: cost, pricesOf: '2026-12-01' }, history: [] });
  it('an exact cost is within or over', () => {
    expect(statusOf(grade(90, 'exact'), 100)).toBe('within');
    expect(statusOf(grade(120, 'exact'), 100)).toBe('over');
  });
  it('"at most X" is within when X is, and unknown above the budget', () => {
    expect(statusOf(grade(90, 'upper'), 100)).toBe('within');
    expect(statusOf(grade(120, 'upper'), 100)).toBe('unknown');
  });
  it('"at least X" is over when X is, and unknown under the budget', () => {
    expect(statusOf(grade(120, 'lower'), 100)).toBe('over');
    expect(statusOf(grade(40, 'lower'), 100)).toBe('unknown');
  });
  it('with no budget every priced grade is within, bound or not', () => {
    for (const b of ['exact', 'lower', 'upper'] as const) expect(statusOf(grade(120, b), undefined)).toBe('within');
  });
  it('the filter keeps a craft whose "at most" cost is above the budget', () => {
    const lib = server([{ ...player('big', gemWand, 12000, 1), cost: { cost: 12000, bound: 'upper', pricesOf: '2026-12-01', divine: 100 } }]);
    expect(titles(filterEntries(all(lib), f({ source: 'player', budget: '100' })))).toEqual(['player:big']);
  });
});

describe('sorts', () => {
  it('most opened, newest, and cheapest with no cost last', () => {
    const lib = server([player('a', gemWand, 9000, 2, '2026-11-20'), player('b', wand([{ modId: 'Wands/IncreasedMana', tierDisplay: 1 }]), 100, 30, '2026-11-30')]);
    const es = all(lib);
    expect(titles(sortEntries(es, f({ sort: 'popular' }))).slice(0, 2)).toEqual(['player:b', 'player:a']);
    expect(titles(sortEntries(es, f({ sort: 'new' }))).slice(0, 2)).toEqual(['player:b', 'player:a']);
    const cheap = sortEntries(es, f({ sort: 'cheap' }));
    expect(cheap[0]!.key).toBe('player:b');
    expect(cheap.at(-1)!.grades.some((g) => g.cost)).toBe(false);
  });
});

describe('stat sorts', () => {
  const staff = (tier: number): string => encodeCraft({
    startMode: 'white', baseId: 'Quarterstaves', baseName: 'Striking Quarterstaff', level: 82, startText: '', runes: [], baseDiv: '', budgetDiv: '',
    spare: true, split: 'auto', fracture: true, whittle: true, targets: [{ modId: 'Quarterstaves/LocalPhysicalDamagePercent', tierDisplay: tier }],
  });
  const targe = encodeCraft({
    startMode: 'white', baseId: 'Shields_str_dex', baseName: 'Polished Targe', level: 82, startText: '', runes: [], baseDiv: '', budgetDiv: '',
    spare: true, split: 'auto', fracture: true, whittle: true, targets: [{ modId: 'Shields_str_dex/LocalArmourAndEvasion', tierDisplay: 1 }],
  });
  const es = (): Entry[] => all(server([
    player('low', staff(6), 100, 1), player('top', staff(1), 900, 1), player('wand', gemWand, 50, 1), player('targe', targe, 300, 1),
  ])).filter((e) => e.source === 'player');

  it('Highest DPS first: a better tier of the same mod sorts higher, and crafts with no DPS come last, by title', () => {
    expect(titles(sortEntries(es(), f({ sort: 'dps' })))).toEqual(['player:top', 'player:low', 'player:wand', 'player:targe']);
  });
  it('Most defence first: the shield, then the rest by title', () => {
    expect(titles(sortEntries(es(), f({ sort: 'defence' })))[0]).toBe('player:targe');
    expect(statSortValue(es().find((e) => e.key === 'player:top')!, NO_FILTERS, 'defence')).toBeUndefined();
  });
  it('reads the finished item at the grade shown, halfway between its lowest and highest rolls', () => {
    const top = es().find((e) => e.key === 'player:top')!;
    const s = top.stats!.asked!;
    expect(s.low.totalDps!).toBeLessThan(s.high.totalDps!);
    expect(statSortValue(top, NO_FILTERS, 'dps')).toBeCloseTo((s.low.totalDps! + s.high.totalDps!) / 2, 6);
    // A white Striking Quarterstaff's Physical DPS is 137.9; a top tier of % physical damage raises it.
    expect(s.low.totalDps!).toBeGreaterThan(137.9);
  });
});

describe('trendOf', () => {
  it('today against 7 or more days back, in divine at each day\'s rate', () => {
    expect(trendOf([day('2026-11-24', 1000), day('2026-11-28', 900), day('2026-12-01', 800)])).toEqual({ from: 10, to: 8, pct: -20, since: '2026-11-24' });
    expect(trendOf([{ date: '2026-11-24', cost: 1000, divine: 100 }, { date: '2026-12-01', cost: 1000, divine: 50 }])!.pct).toBe(100);
  });
  it('no trend without a day a week back', () => {
    expect(trendOf([day('2026-11-28', 900), day('2026-12-01', 800)])).toBeNull();
    expect(trendOf([])).toBeNull();
  });
});

describe('similarTo', () => {
  it('lists crafts on the same base with one mod swapped, and names the swap', () => {
    const es = all();
    const s = similarTo(es.find((e) => e.key === 'player:gem')!, es);
    expect(s.map((x) => x.entry.key)).toEqual(['pick:caster-wand']);
    expect(s[0]!.in.text).toMatch(/Cast Speed/);
    expect(s[0]!.out.text).toMatch(/Skill/);
  });
});

describe('saved crafts', () => {
  beforeEach(() => localStorage.clear());
  it('are kept in this browser and read back strictly', () => {
    expect(writeSaved([{ key: 'player:gem', title: 'Acrid Wand', base: 'Acrid Wand', patch: '0.5.0', at: '2026-12-01', craft: gemWand }])).toBe(true);
    expect(readSaved()).toEqual([{ key: 'player:gem', title: 'Acrid Wand', base: 'Acrid Wand', patch: '0.5.0', at: '2026-12-01', craft: gemWand }]);
    localStorage.setItem(SAVED_KEY, JSON.stringify([{ key: 'nope' }, { key: 'pick:speed-boots', title: 1 }, { key: 'pick:speed-boots' }, 'x']));
    expect(readSaved()).toEqual([{ key: 'pick:speed-boots', title: '', base: '', patch: '', at: '' }]);
    localStorage.setItem(SAVED_KEY, '{not json');
    expect(readSaved()).toEqual([]);
  });
});

describe('players\' crafts that ask for "any of these"', () => {
  const ring = (over: Partial<SharedCraft> = {}): string => encodeCraft({
    startMode: 'white', baseId: 'Rings', baseName: 'Topaz Ring', level: 82, startText: '', runes: [], baseDiv: '', budgetDiv: '', spare: true, split: 'auto', fracture: true, whittle: true,
    targets: [{ modId: 'Rings/IncreasedMana', tierDisplay: 2 }, { modId: 'Rings/FireResistance', tierDisplay: 2, slot: 1, need: 2 },
      { modId: 'Rings/ColdResistance', tierDisplay: 2, slot: 1, need: 2 }, { modId: 'Rings/LightningResistance', tierDisplay: 4, slot: 1, need: 2 }], ...over,
  });
  const only = (): Entry => all(server([player('ring', ring(), 1, 1)])).find((e) => e.key === 'player:ring')!;
  it('are one line counted as the mods it needs, and each of its mods still filters', () => {
    const e = only();
    expect(e.mods).toHaveLength(2);
    expect(e.mods[1]!.anyOf).toMatchObject({ need: 2, ids: ['Rings/FireResistance', 'Rings/ColdResistance', 'Rings/LightningResistance'] });
    expect(modCount(e.mods)).toBe(3);
    expect(difficultyOf(e)).toBe('medium');
    const cold = modChoices([e], NO_FILTERS, 'cold resistance')[0]!;
    expect(cold.count).toBe(1);
    expect(filterEntries([e], f({ mods: [cold.key] }))).toHaveLength(1);
    // The loosest of the group decides the grade.
    expect(filterEntries([e], f({ grade: 't12' }))).toHaveLength(0);
    expect(filterEntries([e], f({ grade: 't14' }))).toHaveLength(1);
  });

  // "At least 30% Fire Resistance", from whichever one mod gives it (pseudo.ts): left out of the card until 2026-12-29,
  // so a ring wanting Mana and that read as "Mana" alone, at the whole craft's cost.
  const total = (el: 'Fire' | 'Cold', min: number, slot: number) => {
    const members = membersOf([...listMods(data, 'Rings').suffixes, ...listDesecrated(data, 'Rings')], el);
    return pseudoTargets(members, min).map((t) => ({ ...t, slot, need: 1, pseudo: { el, min } }));
  };
  const one = (targets: SharedCraft['targets']): Entry => all(server([player('ring', ring({ targets }), 1, 1)])).find((e) => e.key === 'player:ring')!;
  it('a total resistance is a line too: any one of the mods that reach it', () => {
    const fire = total('Fire', 10, 1);
    expect(fire.length).toBeGreaterThan(1);
    const e = one([{ modId: 'Rings/IncreasedMana', tierDisplay: 2 }, ...fire]);
    expect(e.mods).toHaveLength(2);
    expect(e.mods[1]!.anyOf).toMatchObject({ need: 1, ids: fire.map((t) => t.modId) });
    expect(e.mods[1]!.anyOf!.members!.map((m) => m.tier)).toEqual(fire.map((t) => t.tierDisplay));
    expect(modCount(e.mods)).toBe(2);
    expect(textMatches(e, 'fire resistance')).toBe(true);
    // A craft of nothing else is listed as well.
    expect(one(fire).mods).toHaveLength(1);
  });

  it('a total resistance only one mod reaches is that mod', () => {
    const [t] = total('Fire', 10, 1);
    const e = one([{ modId: 'Rings/IncreasedMana', tierDisplay: 2 }, t!]);
    expect(e.mods[1]).toMatchObject({ id: t!.modId, tier: t!.tierDisplay });
    expect(e.mods[1]!.anyOf).toBeUndefined();
  });
});

describe('crafts that look alike', () => {
  const two = [{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 1 }, { modId: 'Wands/GlobalIncreaseSpellSkillGemLevelWeapon', tierDisplay: 1 }];
  it('each name the choices that set them apart; one that looks like no other names none', () => {
    const es = all(server([player('a', wand(two), 1, 1), player('b', wand([...two].reverse(), { fracture: false, whittle: false }), 1, 1),
      player('c', wand(two, { level: 75, split: 'prefixes' }), 1, 1)]));
    const of = (id: string) => es.find((e) => e.key === `player:${id}`)!.differs;
    expect(of('a')).toEqual(['fracture', 'whittle']);
    expect(of('b')).toEqual(['fracture', 'whittle']);
    expect(of('c')).toBeUndefined();
  });
});

describe('a craft on a kind of base, not one by name', () => {
  it('says what it defends with, and is drawn as an ordinary base of the kind', () => {
    const code = (baseId: string, modId: string): string => encodeCraft({ startMode: 'white', baseId, level: 82, startText: '', runes: [], baseDiv: '', budgetDiv: '', spare: true, split: 'auto', fracture: false, whittle: false, targets: [{ modId, tierDisplay: 1 }] });
    const [boots, sword] = [playerEntry(data, server([player('x', code('Boots_dex_int', 'Boots_dex_int/MovementVelocity'), 1, 1)]).crafts[0]!)!,
      playerEntry(data, server([player('y', code('TwoHand_Swords', 'TwoHand_Swords/LocalPhysicalDamagePercent'), 1, 1)]).crafts[0]!)!];
    expect(boots).toMatchObject({ title: 'Boots', base: '', kind: { defences: ['dex', 'int'] } });
    expect(baseArtUrl(boots.kind!.like)).toBeDefined();
    expect(textMatches(boots, 'evasion boots')).toBe(true);
    expect(sword.title).toBe('Two Hand Swords');
  });
});

describe('kinds of mod and difficulty', () => {
  it('reads each craft\'s kinds of mod from the game\'s tags, and a chip keeps only crafts that have it', () => {
    const es = all();
    const gem = es.find((e) => e.key.startsWith('player:'))!;
    expect(gem.tags).toEqual(expect.arrayContaining(['caster', 'gem']));
    const caster = filterEntries(es, f({ tags: ['caster'] }));
    expect(caster.length).toBeGreaterThan(0);
    expect(caster.every((e) => e.tags?.includes('caster'))).toBe(true);
    expect(filterEntries(es, f({ tags: ['caster', 'minion'] })).every((e) => e.tags?.includes('minion') && e.tags.includes('caster'))).toBe(true);
    const chips = tagChoices(es, NO_FILTERS, ['life', 'caster', 'no-such-tag']);
    expect(chips.map((c) => c.key)).toEqual(['life', 'caster'].filter((k) => es.some((e) => e.tags?.includes(k))));
    expect(chips.find((c) => c.key === 'caster')!.count).toBe(caster.length);
  });

  it('counts the mods a craft asks for: 1-2 easy, 3-4 medium, 5 hard, 6+ expert', () => {
    const n = (k: number) => ({ mods: Array.from({ length: k }, () => gem0) });
    const gem0 = all()[0]!.mods[0]!;
    expect([1, 2, 3, 4, 5, 6, 7].map((k) => difficultyOf(n(k)))).toEqual(['easy', 'easy', 'medium', 'medium', 'hard', 'expert', 'expert']);
  });
});
