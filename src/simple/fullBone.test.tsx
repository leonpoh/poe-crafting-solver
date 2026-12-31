import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import type { PatchData } from '../../packages/engine/src/types.ts';
import { actionLabel } from '../lib/engineMap.ts';
import type { EnginePolicyNode } from '../lib/engineTypes.ts';
import { boneNote, boneResultWords, keptOf, canCome, neverKept, withLast, ownWords, foldUseless, junkHere, rerollWhy, roomSide, sameLast, type BoneEnd } from './fullBone.tsx';
import { keepNote } from './resultNotes.tsx';
import { changedLines } from './lineChanges.ts';
import type { MiniLine } from './MiniCard.tsx';
import { actionWords, effectOf, itemsOf } from './words.ts';

const L = (t: string, k: MiniLine['k'], side: 'prefix' | 'suffix', o: Partial<MiniLine> = {}): MiniLine => ({ t, ...(t.endsWith(' (essence)') ? { mark: ' (essence)' as const } : {}), k, side, ...o });
const life = L('Life', 'want', 'prefix'), fire = L('Fire', 'want', 'suffix'), junk = L('Junk suffix', 'junk', 'suffix');
const speed = L('Speed', 'want', 'suffix', { desecrated: true }), boneJunk: MiniLine = { ...junk, desecrated: true };
const before = [life, fire, junk, junk];
const done: BoneEnd = { lines: [life, fire, speed, junk], done: true, left: -1 };
const lostFire: BoneEnd = { lines: [life, speed, junk, junk], done: false, left: 50 };
const missed: BoneEnd = { lines: [life, fire, junk, boneJunk], done: false, left: 80 };
const all = [done, lostFire, missed];
const text = (...a: Parameters<typeof boneNote>): string => render(<p>{boneNote(...a)}</p>).container.textContent ?? '';

const NO_DATA = { mods: new Map() } as unknown as PatchData; // a bone's label reads no mod

describe('a bone on a full item, in words', () => {
  it('names the bone and omens to buy, never the full item, and says the bone does the removing', () => {
    const label = actionLabel(NO_DATA, { currency: 'desecrate', side: 'suffix', boss: 'sovereign', over: 3 });
    expect(label).toBe('Desecrate (Omen of the Sovereign, Dextral, on full suffixes)');
    expect(itemsOf(label)).toEqual(itemsOf('Desecrate (Omen of the Sovereign, Dextral)'));
    expect(actionWords(label)).toBe(actionWords('Desecrate (Omen of the Sovereign, Dextral)'));
    expect(effectOf(label)).toMatch(/^Your suffixes are full, so the bone takes a random suffix off first/);
    const plain = actionLabel(NO_DATA, { currency: 'desecrate', over: 0 });
    expect(effectOf(plain)).toMatch(/^The item is full, so the bone takes a random mod off first/);
    expect([roomSide(label), roomSide(plain), roomSide('Desecrate (Dextral)'), roomSide('Annul')]).toEqual(['suffix', 'any', undefined, undefined]);
  });

  it('says what each result lost, or what was not on offer', () => {
    expect(all.map((e) => boneResultWords(before, e, all))).toEqual(['', 'You lost Fire. ', 'No Speed on offer. ']);
    // Two mods can finish it: the one that is cheapest to go on from, the one asked for, is named first.
    const flux: BoneEnd = { lines: [life, fire, L('Cold', 'want', 'suffix', { desecrated: true }), junk], done: true, left: -0.5 };
    expect(boneResultWords(before, missed, [flux, done, missed])).toBe('No Speed or Cold on offer. ');
    const okay: BoneEnd = { lines: [life, fire, L('Any okay suffix', 'want', 'suffix', { desecrated: true }), junk], done: true, left: -1 };
    expect(boneResultWords(before, missed, [okay, missed])).toBe('No okay suffix on offer. ');
    // Nothing finishes the step from here, so a miss is not put down to an offer the plan might have passed over.
    expect(boneResultWords(before, missed, [lostFire, missed])).toBe('');
  });

  // A shield with an Essence's Lightning Resistance: "You lost +(31–35)% to Lightning Resistance (essence)" under an item that has it, rolled (2026-12-30).
  it('says nothing is lost where the bone puts the same mod back in place of the Essence’s copy', () => {
    const made = L('Fire (essence)', 'want', 'suffix'), rolled = L('Fire', 'want', 'suffix', { desecrated: true });
    const again: BoneEnd = { lines: [life, rolled, junk, junk], done: false, left: 50 }, gone: BoneEnd = { ...lostFire, lines: [life, speed, junk, junk] };
    expect([again, gone].map((e) => boneResultWords([life, made, junk, junk], e, [again, gone]))).toEqual(['', 'You lost Fire (essence). ']);
  });

  it('counts only the mods that can come off', () => {
    expect(text('suffix', before, all)).toBe('You can’t choose which suffix comes off: each of the three is equally likely. After that it shows three mods and you keep one. Pick the first one you’re offered:1. Speed 2. Any other suffix ');
    expect(text('suffix', [life, { ...fire, fractured: true }, junk, junk], [done])).toContain('each of the two that aren’t fractured is equally likely');
    expect(text('any', before, all)).toContain('which mod comes off: each of the four');
  });

  it('gives an order for each removal when they differ', () => {
    // With Fire gone, Fire again is worth more than Speed; with junk gone, Speed is.
    const again: BoneEnd = { lines: [life, { ...fire, desecrated: true }, junk, junk], done: false, left: 10 };
    const low: BoneEnd = { lines: [life, fire, junk, { ...fire, desecrated: true }], done: false, left: 90 };
    expect(text('suffix', before, [again, lostFire, { ...done, done: false, left: 5 }, low])).toContain('If it took off Fire, pick the first one you’re offered:1. Fire 2. Speed');
  });

  it('says the offers that lead to the same cost as one, never in an order', () => {
    const at = (name: string, left: number) => ({ name, left });
    // Both start over: which of them you keep makes no difference (Ancient Jawbone on a full bow, 2026-12-29).
    expect(sameLast([{ lost: '', ends: [at('Phys', 1), at('Any other prefix', 9), at('low', 9)] }])[0]!.order).toEqual(['Phys', 'anything else, it costs the same']);
    // One of them is worth more after another mod came off: it keeps its place.
    expect(sameLast([{ lost: '', ends: [at('Phys', 1), at('Any other', 9), at('low', 9)] }, { lost: 'Fire', ends: [at('low', 3), at('Phys', 8)] }])[0]!.order).toEqual(['Phys', 'Any other', 'low']);
    // With Fire gone all of them tie: "anything else" still closes the list (a body armour, 2026-12-29).
    expect(sameLast([{ lost: '', ends: [at('Curse', 1), at('Any other', 9), at('low', 9)] }, { lost: 'Fire', ends: [at('low', 9), at('Any other', 9), at('Curse', 9)] }])[1]!.order).toEqual(['Curse', 'anything else, it costs the same']);
    expect(sameLast([{ lost: '', ends: [at('Phys', 9), at('low', 9)] }])[0]!.order).toEqual(['Phys', 'low']);
  });

  it('says "anything else" last, and no other line after it (2026-12-30)', () => {
    // With the low Speed gone the bone can offer Speed; with junk gone every offer ends the same, and that list has one line.
    const lowSpeed = L('Junk: low Speed', 'low', 'suffix'), item = [life, lowSpeed, junk, junk];
    const on = (lines: MiniLine[], left: number): BoneEnd => ({ lines, left, done: false });
    const said = text('suffix', item, [on([life, speed, junk, junk], 40), on([life, { ...lowSpeed, desecrated: true }, junk, junk], 90),
      on([life, junk, junk, boneJunk], 90), on([life, lowSpeed, junk, boneJunk], 90)]);
    expect(said).toMatch(/Pick the first one you’re offered:1\. Speed 2\. Anything else, it costs the same $/);
  });

  it('says the junk’s modifier level where the plan ranks it by that (2026-12-30)', () => {
    // On a plan that plays Whittling, junk under its line goes next and junk above it does not: 2,402 against 3,297 ex to go on. The
    // list said "2. Anything else, it costs the same" over both.
    const at = (level: string): MiniLine => L(`Junk prefix (${level}: Whittling takes it before your mods)`, 'junk', 'prefix', { desecrated: true, added: true });
    const under = at('under modifier level 60'), over = at('modifier level 60+');
    const low = L('Junk: low Life (blocks yours) (under modifier level 60: Whittling takes it before your mods)', 'low', 'prefix', { desecrated: true, added: true });
    const offer = (l: MiniLine, left: number) => ({ lines: [fire, l], what: '', left });
    const keep = (o: Parameters<typeof keepNote>[0]): string => render(<p>{keepNote(o)}</p>).container.textContent ?? '';
    expect(keep([offer({ ...life, added: true }, -1), offer(under, 2402), offer(over, 3297)])).toContain('1. Life 2. Any other prefix (under modifier level 60) 3. Any other prefix (modifier level 60+) ');
    expect(keep([offer({ ...life, added: true }, -1), offer(under, 2402), offer(low, 2402), offer(over, 3297)])).not.toContain('Anything else');
    // The same cost either way: no level to read.
    expect(keep([offer({ ...life, added: true }, -1), offer(under, 2402), offer(over, 2402)])).toContain('1. Life 2. Any other prefix ');
    // Nothing but junk, all of it as good: "Pick the first one: 1. Any other prefix" was the whole list (a bow's bone, 2026-12-30).
    expect(keep([offer(under, 2402), offer(over, 2402)])).toContain('Keep any of them: it costs the same.');
    expect(keep([offer(under, 2402), offer(over, 2402)])).not.toContain('Pick the first one');
    // On a full side too.
    const was = [fire, L('Junk prefix', 'junk', 'prefix'), L('Junk prefix', 'junk', 'prefix')];
    const end = (l: MiniLine, left: number): BoneEnd => ({ lines: [fire, was[1]!, { ...l, added: undefined }], done: false, left });
    expect(text('prefix', was, [end(under, 2402), end(over, 3297)])).toContain('1. Any other prefix (under modifier level 60) 2. Any other prefix (modifier level 60+) ');
  });

  // "Any other prefix" stood for a low Life too: it keeps Life itself off, and cost a ring up to 16% more to go on from (2026-12-30).
  it('names last the low roll of a missing mod that the plan never keeps', () => {
    const from = [junk, junk, junk], low = L('Junk: low Life', 'low', 'suffix', { desecrated: true });
    const hit: BoneEnd = { lines: [{ ...fire, desecrated: true }, junk, junk], done: true, left: -1, thrown: false }, miss: BoneEnd = { lines: [boneJunk, junk, junk], done: false, left: 80, thrown: true };
    const gained = [[hit.lines[0]!], [boneJunk]].map((g) => g.map((l) => ({ ...l, added: true })));
    const last = neverKept(gained, ['Junk: low Life', 'Junk: low Life'], []);
    expect(text('suffix', from, [hit, miss], undefined, undefined, [], last)).toMatch(/1\. Fire None of these on offer\? .* from the top\.2\. Any other suffix 3\. Junk: low Life \(blocks yours\) $/);
    // "Anything else, it costs the same" is not said beside it.
    expect(withLast(['Fire', 'anything else, it costs the same'], last, 'suffix')).toEqual(['Fire', 'any other suffix', 'Junk: low Life (blocks yours)']);
    expect(withLast(['Fire', 'anything else, it costs the same'], [], 'suffix')).toEqual(['Fire', 'anything else, it costs the same']);
    const offers = [{ lines: gained[0]!, what: '', left: 0 }, { lines: gained[1]!, what: '', left: 9 }];
    expect(render(<p>{keepNote(offers, undefined, last)}</p>).container.textContent).toMatch(/1\. Fire 2\. Any other suffix 3\. Junk: low Life \(blocks yours\) $/);
    // Not where every miss starts over, where a result keeps one, or where nothing else can be kept.
    expect(neverKept(gained, ['Junk: low Life'], [false, true])).toEqual([]);
    expect(neverKept([...gained, [boneJunk]], ['Junk: low Life'], [false, true, false])).toHaveLength(1);
    expect(neverKept([...gained, [low]], ['Junk: low Life'], [])).toEqual([]);
    // One kept only where the item is given up anyway (the mod you need came off) is still the worst where it is not.
    expect(neverKept([...gained, [low]], ['Junk: low Life'], [false, false, true])).toHaveLength(1);
    expect(withLast(['Fire', 'any other suffix', 'Junk: low Life'], last, 'suffix')).toEqual(['Fire', 'any other suffix', 'Junk: low Life (blocks yours)']);
    expect(neverKept([gained[0]!], ['Junk: low Life'], [])).toEqual([]);
    // A line that says what it blocks already: a wand's list read "Junk: a different mod that blocks Level of all Physical Spell Skills (blocks yours)".
    expect(neverKept(gained, ['Junk: a different mod that blocks Life'], [])).toEqual(['Junk: a different mod that blocks Life']);
  });

  // A ring with a low Lightning and a junk prefix: "If it took off Junk prefix: 1. Any other prefix 2. Junk: low Lightning (blocks yours)",
  // with the low Lightning still on the item, so the bone can't show another (2026-12-30).
  it('never names a low roll the item still holds as an offer', () => {
    const low = L('Junk: low Cold (blocks yours)', 'low', 'suffix'), from = [low, junk], cold = L('Cold', 'want', 'suffix', { desecrated: true });
    const end = (lines: MiniLine[], left: number, done = false): BoneEnd => ({ lines, done, left });
    const last = ['Junk: low Cold (blocks yours)'];
    // The plan rerolls what is not Cold with the Omen of Abyssal Echoes, so each removal has its own list.
    const ends = [{ ...end([cold, junk], -1, true), thrown: false }, { ...end([junk, boneJunk], 80), thrown: true }, end([low, boneJunk], 90)];
    const lists = text('suffix', from, ends, undefined, undefined, [], last).split('If it took off ');
    expect(lists.find((x) => x.startsWith('Junk: low Cold'))).toMatch(/1\. Cold .*2\. Any other suffix 3\. Junk: low Cold \(blocks yours\) $/);
    expect(lists.find((x) => x.startsWith('Junk suffix'))).toBe('Junk suffix, keep any of them: it costs the same.');
    // On a free slot nothing comes off, so the low roll on the item keeps its kind out of the offers.
    expect(canCome(last, [[low, { ...boneJunk, added: true }]])).toEqual([]);
    expect(canCome(last, [[junk, { ...low, added: true }], [low, junk]])).toEqual(last);
  });

  it('never lists junk above a mod you want because one removal names its level and another does not (2026-12-30)', () => {
    // A sceptre with a low Spirit and a low Level of all Minion Skills: the bone's own junk is told apart by level where the Spirit went, not where the
    // Level did. The one list read "2. Any other prefix (modifier level 64+) 3. … (under …) 4. +4 to Level of all Minion Skills 5. Any other prefix".
    const spirit = L('Junk: low Spirit (blocks yours)', 'low', 'prefix'), level = L('Junk: low Level of all Minion Skills (blocks yours)', 'low', 'prefix');
    const bone = (note = ''): MiniLine => L(`Junk prefix${note}`, 'junk', 'prefix', { desecrated: true });
    const under = bone(' (under modifier level 64: Whittling takes it before your mods)'), over = bone(' (modifier level 64+)');
    const good = L('(61–65)% increased Spirit', 'want', 'prefix', { desecrated: true }), plus = L('+4 to Level of all Minion Skills', 'want', 'prefix', { desecrated: true });
    const end = (lines: MiniLine[], left: number): BoneEnd => ({ lines, done: false, left });
    const of = (gap: number): string => text('prefix', [spirit, level], [end([level, good], 100), end([level, over], 200), end([level, under], 200 + gap), end([spirit, plus], 150), end([spirit, bone()], 300)]);
    const far = of(40);
    expect(far).toMatch(/If it took off Junk: low Spirit.*1\. \(61–65\)% increased Spirit 2\. Any other prefix \(modifier level 64\+\) 3\. Any other prefix \(under modifier level 64\) /);
    expect(far).toMatch(/If it took off Junk: low Level of all Minion Skills.*1\. \+4 to Level of all Minion Skills 2\. Any other prefix $/);
    // Next to nothing between the two levels: no level to read, and one list.
    expect(of(0.001)).toMatch(/you’re offered:1\. \(61–65\)% increased Spirit 2\. \+4 to Level of all Minion Skills 3\. Any other prefix $/);
  });

  it('says where the reroll comes in, per removal where it differs', () => {
    const on = (e: BoneEnd, thrown: boolean): BoneEnd => ({ ...e, thrown });
    const said = text('suffix', before, [on(done, false), on(lostFire, false), on(missed, true)]);
    expect(said).toMatch(/1\. Speed None of these on offer\? Reroll all three once with the Omen of Abyssal Echoes, then go down this list again from the top\.2\. Any other suffix/);
    expect(text('suffix', before, all)).not.toContain('Reroll');
    // With Fire gone too, a junk mod is kept: only the removal of junk is rerolled.
    const lostBoth: BoneEnd = { lines: [life, junk, junk, boneJunk], done: false, left: 90 };
    const split = text('suffix', before, [on(done, false), on(lostFire, false), on(missed, true), on(lostBoth, false)]);
    expect(split).toMatch(/If it took off Junk suffix, pick the first one you’re offered:1\. Speed None of these/);
    expect(split).toMatch(/If it took off Fire, pick the first one you’re offered:1\. Speed 2\. Any other suffix/);
  });

  it('names a second copy of a mod on offer, and never says two mods came off (2026-12-29)', () => {
    // Boots with an essence's Movement Speed: with junk gone a rolled one is rerolled, with the essence's gone it is taken.
    const made = L('30% increased Movement Speed (essence)', 'want', 'prefix', { id: 'made speed', tier: 'essence' }), rolled = L('20% increased Movement Speed', 'want', 'prefix', { desecrated: true });
    const es = L('Energy Shield', 'want', 'prefix', { desecrated: true }), other = L('Junk prefix', 'junk', 'prefix'), second = L('Junk: second Movement Speed', 'junk', 'prefix', { id: 'made speed', spare: '30% increased Movement Speed' });
    const on = (lines: MiniLine[], left: number, thrown: boolean, done = false): BoneEnd => ({ lines, left, thrown, done });
    const boneOther: MiniLine = { ...other, desecrated: true };
    const lists = text('prefix', [made, other, other], [on([made, es, other], -1, false, true), on([rolled, second, other], 1096, true), on([made, other, boneOther], 1223, true),
      on([es, other, other], 1243, false), on([rolled, other, other], 1309, false), on([other, other, boneOther], 1501, true)]).split('If it took off ');
    expect(lists).toHaveLength(3);
    expect(lists.find((x) => x.startsWith('Junk prefix, '))).toMatch(/1\. Energy Shield None of these.*2\. 20% increased Movement Speed 3\. Any other prefix $/);
    expect(lists.find((x) => x.startsWith('30% increased Movement Speed (essence), '))).toMatch(/1\. Energy Shield 2\. 20% increased Movement Speed None of these.*3\. Any other prefix $/);
  });

  it('says it only under the list that rerolls the mod', () => {
    // "Anything except": okay mods read alike. With junk gone an okay mod finishes the step; with Life gone it is rerolled.
    const okay = L('Any okay suffix', 'want', 'suffix'), boneOkay: MiniLine = { ...okay, desecrated: true }, item = [okay, okay, fire, junk];
    const on = (lines: MiniLine[], left: number, thrown: boolean, done = false): BoneEnd => ({ lines, left, thrown, done });
    const ends = [on([okay, okay, fire, boneOkay], -1, false, true), on([okay, okay, fire, boneJunk], 80, true),
      on([okay, okay, { ...fire, desecrated: true }, junk], 40, false), on([okay, okay, boneOkay, junk], 70, true), on([okay, okay, boneJunk, junk], 90, true)];
    const lists = text('suffix', item, ends, (rerolled) => rerollWhy(rerolled, [])).split('If it took off ');
    expect(lists).toHaveLength(3);
    expect(lists.find((x) => x.startsWith('Junk suffix'))).toMatch(/1\. Any okay suffix None of these on offer\?.*2\. Any other suffix $/);
    expect(lists.find((x) => x.startsWith('Fire'))).toMatch(/1\. Fire None.*Reroll even if it offers Any okay suffix: going on from there costs more than the reroll\.$/);
  });

  it('names a resistance past the one that counts as the card draws it, junk (2026-12-30)', () => {
    // A shield with the low Lightning in the way: its Fire counts for nothing, and the card draws "Junk: Fire Resistance".
    const res = (t: string, o: Partial<MiniLine> = {}) => L(`+(21–25)% to ${t} Resistance`, 'want', 'suffix', { extra: true, ...o });
    const low = L('Junk: low Lightning Resistance', 'low', 'suffix'), item = [low, res('Fire'), junk], cold = res('Cold', { desecrated: true });
    const on = (lines: MiniLine[], left: number): BoneEnd => ({ lines, left, done: false });
    const lists = text('suffix', item, [on([low, res('Fire'), speed], 10), on([low, res('Fire'), cold], 50), on([low, res('Fire'), boneJunk], 90), on([low, cold, junk], 95), on([low, boneJunk, junk], 90)]).split('If it took off ');
    expect(lists).toHaveLength(3);
    expect(lists.find((x) => x.startsWith('Junk suffix, '))).toMatch(/1\. Speed 2\. Junk: Cold Resistance 3\. Any other suffix $/);
    expect(lists.find((x) => x.startsWith('Junk: Fire Resistance, '))).toMatch(/1\. Any other suffix 2\. Junk: Cold Resistance $/);
    expect(keptOf(item, on([low, res('Fire'), cold], 50)).name).toBe('Junk: Cold Resistance');
    const open = (l: MiniLine, left: number) => ({ lines: [low, { ...l, added: true }], what: '', left });
    expect(render(<p>{keepNote([open(speed, 10), open(cold, 50), open(boneJunk, 90)])}</p>).container.textContent).toContain('1. Speed 2. Junk: Cold Resistance 3. Any other suffix');
    // One that counts keeps the mod's own words.
    expect(render(<p>{keepNote([open(speed, 10), open({ ...cold, extra: false }, 50), open(boneJunk, 90)])}</p>).container.textContent).toContain('2. +(21–25)% to Cold Resistance');
  });

  it('says of every low roll in a list that it blocks yours, not only of those at its end (2026-12-30)', () => {
    // A belt with a low Fire Resistance in the way: its low Strength was kept by a result and the low Fire never is, and only the Fire said so.
    const fireLow = L('Junk: low Fire', 'low', 'suffix', { blocks: true }), strength = L('Junk: low Strength', 'low', 'suffix', { blocks: true, desecrated: true });
    const on = (lines: MiniLine[], left: number): BoneEnd => ({ lines, left, done: false });
    const ends = [on([fireLow, speed], 10), on([fireLow, boneJunk], 90), on([fireLow, strength], 95)];
    expect(text('suffix', [fireLow, junk], ends, undefined, undefined, [], ['Junk: low Fire (blocks yours)'])).toMatch(/1\. Speed 2\. Any other suffix 3\. Junk: low Strength \(blocks yours\)/);
  });

  it('ranks nothing where every offer costs the same (2026-12-30)', () => {
    // A shield with the family of the mod it wants blocked: with junk gone every offer starts over, and the list ranked seven of them.
    const wall = L('Junk: a different mod that blocks Speed', 'low', 'suffix'), item = [life, wall, fire, junk];
    const cold = L('Cold', 'want', 'suffix', { desecrated: true });
    const on = (lines: MiniLine[], left: number): BoneEnd => ({ lines, left, done: false });
    const ends = [{ ...on([life, speed, fire, junk], 5), thrown: false }, { ...on([life, fire, junk, boneJunk], 90), thrown: true }, on([life, wall, fire, cold], 90), on([life, wall, fire, boneJunk], 90), on([life, wall, cold, junk], 60), on([life, wall, boneJunk, junk], 90)];
    const lists = text('suffix', item, ends).split('If it took off ');
    expect(lists).toHaveLength(4);
    expect(lists.find((x) => x.startsWith('Junk suffix'))).toBe('Junk suffix, keep any of them: it costs the same.');
    expect(lists.find((x) => x.startsWith('Fire'))).toMatch(/pick the first one you’re offered:1\. Cold 2\. Any other suffix $/);
    // Also with a low roll at the end of the lists: it starts over like the rest (a body armour), and is dearer where they go on.
    const more = (over: boolean) => text('suffix', item, ends.map((e) => (e.left === 90 ? { ...e, over } : e)), undefined, undefined, [], ['Junk: low Cold (blocks yours)']).split('If it took off ').find((x) => x.startsWith('Junk suffix'));
    expect(more(true)).toBe('Junk suffix, keep any of them: it costs the same.');
    expect(more(false)).toMatch(/3\. Junk: low Cold \(blocks yours\) $/);
    expect(text('suffix', item, ends.slice(2, 4))).toMatch(/you keep one\. Keep any of them: it costs the same\.$/);
  });

  it('names the wanted mod where the bone always shows it, whatever came off (2026-12-30)', () => {
    // A quiver under the Omen of the Blackblooded: with Attack Speed still on, the wanted mod is always one of the three and finishes the
    // item; with Attack Speed off the plan starts over. The card said "Keep any of them: it costs the same".
    const crit = L('Critical Hit Chance', 'want', 'suffix', { desecrated: true }), item = [speed, junk, junk];
    const at2 = (lines: MiniLine[], left: number): BoneEnd => ({ lines, left, done: false });
    const ends = [{ ...at2([crit, speed, junk], 0), done: true }, { ...at2([junk, junk, boneJunk], 352), over: true }];
    const said = text('suffix', item, ends);
    expect(said).not.toMatch(/you keep one\. Keep any of them/);
    expect(said).toContain('1. Critical Hit Chance');
  });

  it('puts a mod down to the offers only after a removal that lets it be offered (2026-12-30)', () => {
    // A body armour with a low Speed on it: only with that one gone can the bone offer Speed.
    const low = L('Junk: low Speed', 'low', 'suffix'), item = [life, low, junk];
    const on = (lines: MiniLine[], left: number, fin = false): BoneEnd => ({ lines, left, done: fin });
    const ends = [on([life, speed, junk], -1, true), on([life, boneJunk, junk], 90), on([life, low, boneJunk], 90)];
    expect(ends.map((e) => boneResultWords(item, e, ends))).toEqual(['', 'No Speed on offer. ', '']);
    // Offered after another removal too, it need not finish the step there: it is still what the miss lacked.
    const also = [...ends, on([life, low, speed], 40)];
    expect(boneResultWords(item, ends[2]!, also)).toBe('No Speed on offer. ');
  });

  it('keeps "anything else" last where one removal draws a single offer that starts over too (2026-12-30)', () => {
    // A body armour with Life twice: with one gone the card draws Life again, and the list read "2. Anything else … 3. Life".
    const es = L('Energy Shield', 'want', 'prefix', { desecrated: true }), pj = L('Junk prefix', 'junk', 'prefix'), bj: MiniLine = { ...pj, desecrated: true };
    const second = L('Junk: second Life', 'junk', 'prefix', { spare: 'Life' }), lowEs = L('Junk: low Energy Shield', 'low', 'prefix', { desecrated: true }), item = [life, second, pj];
    const on = (lines: MiniLine[], left: number, fin = false): BoneEnd => ({ lines, left, done: fin });
    const ends = [on([life, second, es], -1, true), on([life, second, bj], 90), on([life, second, lowEs], 90), on([second, pj, { ...life, desecrated: true }], 90)];
    expect(text('prefix', item, ends)).toMatch(/1\. Energy Shield 2\. Anything else, it costs the same $/);
    // Dearer or cheaper than the rest, it keeps a line of its own.
    expect(text('prefix', item, [...ends.slice(0, 3), { ...ends[3]!, left: 50 }])).toContain('1. Energy Shield 2. Life 3. Anything else');
    // A removal after which only junk can come says so.
    const wall = L('Junk: low Energy Shield', 'low', 'prefix'), barred = [life, wall, pj];
    const lists = text('prefix', barred, [{ ...on([life, es, pj], -1, true), thrown: false }, { ...on([life, bj, pj], 90), thrown: true }, on([life, wall, bj], 90)]);
    expect(lists).toMatch(/If it took off Junk prefix, keep any of them: it costs the same\.$/);
  });

  it('says why a mod you want is rerolled', () => {
    expect(rerollWhy([], ['Curse'])).toBeUndefined();
    expect(rerollWhy(['Fire'], ['Curse'])).toBe('Reroll even if it offers Fire. An item can hold one mod from a bone, and Curse needs that place.');
    expect(rerollWhy(['Fire', 'Cold'], [])).toBe('Reroll even if it offers Fire or Cold: going on from there costs more than the reroll.');
  });

  it('counts a wanted mod the plan takes off again as the junk it is worth', () => {
    const at = (o: object) => ({ present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, action: 'Orb of Annulment', expectedCost: 100, ...o }) as unknown as EnginePolicyNode;
    const mod = (text: string) => ({ text, type: 'suffix' });
    const from = at({ action: 'Desecrate' });
    const junk = { p: 0.5, kind: 'same', item: at({ junkSuffixes: 1, desecratedJunk: 'suffix' }) };
    const fire = (o: object = {}) => ({ p: 0.25, kind: 'progress', item: at({ present: [mod('Fire')], desecratedTarget: 'Fire', ...o }) });
    const lacks = (n: EnginePolicyNode): number => 2 - n.present.length;
    const fold = (x: ReturnType<typeof fire>) => foldUseless([junk, x], from, lacks, 2);
    const f = fire();
    expect(fold(f).results).toEqual([{ ...junk, p: 0.75 }]);
    expect(fold(f).counted).toEqual([f]);
    // Worth more than junk, answered by another orb, or on the item before: it stays a result of its own.
    for (const x of [fire({ expectedCost: 90 }), fire({ action: 'Exalted Orb' }), fire({ desecratedTarget: undefined })]) expect(fold(x).results).toEqual([junk, x]);
    expect(junkHere(['Fire'], ['Curse'])).toBe('Here Fire counts as junk. An item can hold one mod from a bone, and Curse needs that place.');
  });

  it('says a mod is no use only under the list of the removal it is no use after', () => {
    // Junk off: Fire is worth keeping. Life off: it is worth no more than junk, so it is counted in the junk result.
    const phys = L('Phys', 'want', 'prefix'), pj = L('Junk prefix', 'junk', 'prefix'), item = [phys, life, pj];
    const on = (lines: MiniLine[], left: number): BoneEnd => ({ lines, left, thrown: false, done: false });
    const fireP: MiniLine = { ...fire, side: 'prefix', desecrated: true }, bj: MiniLine = { ...pj, desecrated: true }, low = L('Junk: low Life', 'low', 'prefix', { desecrated: true });
    const ends = [on([phys, life, fireP], 50), on([phys, life, bj], 80), on([phys, pj, bj], 90), on([phys, pj, low], 95)];
    const lists = text('prefix', item, ends, (_, useless) => (useless.length ? junkHere(useless, []) : undefined), undefined, [on([phys, fireP, pj], 90)]);
    expect(lists).toContain('Pick the first one you’re offered:1. Fire 2. Any other prefix');
    expect(lists).not.toContain('counts as junk');
    const swapped = [on([phys, life, fireP], 50), { ...on([phys, life, bj], 80), thrown: true }, { ...on([phys, life, low], 85), thrown: true }, on([phys, pj, low], 88), { ...on([phys, pj, bj], 90), thrown: true }];
    const two = text('prefix', item, swapped, (_, useless) => (useless.length ? junkHere(useless, []) : undefined), undefined, [on([phys, fireP, pj], 90)]).split('If it took off ');
    expect(two).toHaveLength(3);
    expect(two.find((x) => x.startsWith('Junk prefix'))).not.toContain('counts as junk');
    expect(two.find((x) => x.startsWith('Life'))).toMatch(/Here Fire counts as junk: going on from there costs the same as from a junk mod\.$/);
  });

  it('marks a mod taken off and put back, and a junk mod swapped for the bone’s', () => {
    const back = [life, { ...fire, desecrated: true }, junk, junk];
    const marked = (now: readonly MiniLine[]) => changedLines(before, now).filter((l) => l.added || l.removed);
    expect(marked(back)).toEqual([{ ...fire, desecrated: true, added: true }, { ...fire, removed: true }]);
    expect(marked(missed.lines)).toEqual([{ ...boneJunk, added: true }, { ...junk, removed: true }]);
  });
});

describe('a mod of the player\'s own item that the bone took off', () => {
  it('is said with its real roll, as the card draws it struck through (2026-12-29)', () => {
    const life = (t: string): MiniLine => ({ t: `${t} to maximum Life`, k: 'want', side: 'prefix' });
    const before = [life('+(80–99)'), { t: 'Junk prefix', k: 'junk', side: 'prefix' } as const];
    const say = ownWords(before, [life('+105'), before[1]!]);
    const lost: BoneEnd = { lines: [before[1]!, { t: 'Junk prefix', k: 'junk', side: 'prefix', desecrated: true }], done: false, left: 3 };
    const missed: BoneEnd = { lines: [before[0]!, { t: 'Junk prefix', k: 'junk', side: 'prefix', desecrated: true }], done: false, left: 1 };
    expect(boneResultWords(before, lost, [lost, missed], say)).toBe('You lost +105 to maximum Life. ');
    expect(boneResultWords(before, lost, [lost, missed])).toBe('You lost +(80–99) to maximum Life. ');
  });
});

describe('what was not on offer', () => {
  it('is one list, a pair the plan can\'t tell apart included (2026-12-29)', () => {
    const suffix = (t: string, x: Partial<MiniLine> = {}): MiniLine => ({ t, k: 'want', side: 'suffix', ...x });
    const junk: MiniLine = { t: 'Junk suffix', k: 'junk', side: 'suffix' };
    const end = (l: MiniLine, done: boolean): BoneEnd => ({ lines: [{ ...l, desecrated: true }], done, left: done ? 0 : 5 });
    const all = [end(suffix('+30% to Chaos Resistance'), true), end(suffix('+30% to Fire Resistance or +30% to Cold Resistance'), true), end(junk, false)];
    expect(boneResultWords([junk], all[2]!, all)).toBe('No +30% to Chaos Resistance, +30% to Fire Resistance or +30% to Cold Resistance on offer. ');
  });
});
