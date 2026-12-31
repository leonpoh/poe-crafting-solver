import { describe, expect, it } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { listDesecrated, listMods } from '../lib/engine.ts';
import type { EngineMod } from '../lib/engineTypes.ts';
import { avoidView, flipMod, NEW_AVOID, okayTargets, roomFor, setAll, type AvoidList, type AvoidView } from './avoidMods.ts';
import { readAvoid } from './avoidList.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const BASE = 'Boots_dex_int';
const id = (x: string): string => `${BASE}/${x}`;
const own = listMods(data, BASE);
const mods = [...own.prefixes, ...own.suffixes, ...listDesecrated(data, BASE)];
const LEVEL = 82;
const reach = (m: EngineMod, tier: number): boolean => m.tiers.some((t) => t.display <= tier && t.ilvl <= LEVEL);
const view = (list: AvoidList, must: string[] = []): AvoidView => avoidView(data, list, mods, must.map((m) => ({ modId: id(m) })), reach);
const row = (v: AvoidView, m: string) => v.rows.find((r) => r.mod.id === id(m))!;
const no = (...ids: string[]): AvoidList => ({ ...NEW_AVOID, no: ids.map(id) });

describe('the list of mods a player does not want', () => {
  it('starts with everything okay, so every slot is free and nothing is asked of the solver', () => {
    const v = view(NEW_AVOID);
    expect(v.free).toEqual({ prefix: true, suffix: true });
    expect(v.rows.every((r) => r.okay)).toBe(true);
    expect(okayTargets(v, { prefix: 3, suffix: 3 }, 1)).toEqual([]);
  });

  it('asks for any of the mods left, as many as the side has open, once one is crossed out', () => {
    const v = view(no('FireResistance'));
    const t = okayTargets(v, { prefix: 3, suffix: 3 }, 5);
    // The prefixes have nothing crossed out: still free.
    expect(t.every((x) => x.need === 3 && x.slot === 6)).toBe(true);
    expect(t.map((x) => x.modId)).toContain(id('ColdResistance'));
    expect(t.map((x) => x.modId)).not.toContain(id('FireResistance'));
  });

  it('takes a tier for every mod and one of its own, within the tiers a mod has', () => {
    const v = view({ ...NEW_AVOID, tier: 3, own: { [id('FireResistance')]: 2 } });
    expect(row(v, 'FireResistance').tier).toBe(2);
    expect(row(v, 'ColdResistance').tier).toBe(3);
    expect(v.free.suffix).toBe(false);
    for (const r of v.rows) expect(r.tier).toBeLessThanOrEqual(r.mod.tiers.length);
  });

  it('leaves out the mods a must-have mod keeps off the item (one per family)', () => {
    const v = view(NEW_AVOID, ['MovementVelocity']);
    expect(row(v, 'MovementVelocity')).toBeUndefined();
    const family = data.mods.get(id('MovementVelocity'))!.family;
    expect(v.rows.some((r) => data.mods.get(r.mod.id)!.family === family)).toBe(false);
  });

  it('counts desecrated mods as not wanted once their side has something crossed out, unless ticked', () => {
    const v = view(no('FireResistance'));
    const bone = v.rows.find((r) => r.desecrated && r.side === 'suffix')!;
    expect(bone.okay).toBe(false);
    const ticked = view(flipMod(no('FireResistance'), bone));
    expect(ticked.rows.find((r) => r.mod.id === bone.mod.id)!.okay).toBe(true);
    // Crossed out on an untouched side, it is a mod crossed out like any other: the side is no longer free.
    const crossed = view(flipMod(NEW_AVOID, view(NEW_AVOID).rows.find((r) => r.mod.id === bone.mod.id)!));
    expect(crossed.free.suffix).toBe(false);
    expect(crossed.rows.find((r) => r.mod.id === bone.mod.id)!.okay).toBe(false);
  });

  it('flips a mod out and back, and all of a tab at once', () => {
    const out = flipMod(NEW_AVOID, row(view(NEW_AVOID), 'FireResistance'));
    expect(row(view(out), 'FireResistance').okay).toBe(false);
    expect(row(view(flipMod(out, row(view(out), 'FireResistance'))), 'FireResistance').okay).toBe(true);
    const suffixes = view(NEW_AVOID).rows.filter((r) => r.side === 'suffix' && !r.desecrated);
    const none = setAll(NEW_AVOID, suffixes, false);
    expect(view(none).rows.filter((r) => r.side === 'suffix').some((r) => r.okay)).toBe(false);
    expect(view(setAll(none, suffixes, true)).free.suffix).toBe(true);
  });

  it('counts how many okay mods can sit together: one per family', () => {
    const suffixes = view(NEW_AVOID).rows.filter((r) => r.side === 'suffix' && !r.desecrated);
    const keep = (names: string[]) => view(setAll(NEW_AVOID, suffixes.filter((r) => !names.map(id).includes(r.mod.id)), false));
    expect(roomFor(data, keep(['FireResistance', 'ColdResistance']), 'suffix')).toBe(2);
    const twins = suffixes.filter((r) => data.mods.get(r.mod.id)!.family === data.mods.get(id('ReducedShockDuration'))!.family);
    expect(twins.length).toBeGreaterThan(1);
    expect(roomFor(data, keep(twins.map((r) => r.mod.id.slice(BASE.length + 1))), 'suffix')).toBe(1);
  });

  it('reads a list from a link or this device a field at a time', () => {
    const tiersOf = (x: string) => data.mods.get(x)?.tiers.length;
    expect(readAvoid(null, tiersOf)).toBeNull();
    expect(readAvoid({ tier: 'x', no: [7, id('FireResistance'), id('FireResistance'), 'nope'], also: 3, own: { [id('ColdResistance')]: 99, nope: 1, [id('FireResistance')]: -4 } }, tiersOf))
      .toEqual({ tier: 0, no: [id('FireResistance')], also: [], own: { [id('ColdResistance')]: tiersOf(id('ColdResistance')) } });
  });
});
