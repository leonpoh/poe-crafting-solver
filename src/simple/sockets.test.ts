import { describe, expect, it } from 'vitest';
import { runeEffectLine, stageSockets } from './sockets.ts';
import { EMPTY_SOCKET_URL, socketFillUrl } from './art.ts';

describe('stageSockets', () => {
  it('lists the runes the step holds, then a rune a later step sockets, with that step', () => {
    expect(stageSockets([], ['serles-triumph'], () => 3)).toEqual([{ name: 'Serle’s Triumph', state: 'later', step: 3 }]);
    expect(stageSockets(['serles-triumph'], ['serles-triumph'], () => 3)).toEqual([{ name: 'Serle’s Triumph', state: 'in' }]);
  });
  it('leaves out a rune no later step sockets', () => {
    expect(stageSockets([], ['serles-triumph'], () => undefined)).toEqual([]);
  });
  it('counts each rune once: one held, its twin still to come', () => {
    expect(stageSockets(['thruds-might'], ['thruds-might', 'serles-triumph'], () => 2).map((s) => s.state)).toEqual(['in', 'later']);
  });
});

describe('runeEffectLine', () => {
  it('says the effects the planner models, as the game prints them', () => {
    expect(runeEffectLine('Serle’s Triumph')).toBe('+1 Suffix Modifier allowed');
    expect(runeEffectLine('Astrid’s Creativity')).toBe('Can have 1 additional Crafted Modifier');
  });
  it('says nothing for a rune whose wording is not traced', () => {
    expect(runeEffectLine('Thrud’s Might')).toBeUndefined();
    expect(runeEffectLine('Iron Rune')).toBeUndefined();
  });
});

describe('socketFillUrl', () => {
  it('picks the picture the trade site draws for what is socketed', () => {
    expect(socketFillUrl('Serle’s Triumph')).toBe('/sockets/WarpedRuneSocketFilledSpecial.png');
    expect(socketFillUrl("Serle's Triumph")).toBe('/sockets/WarpedRuneSocketFilledSpecial.png');
    expect(socketFillUrl('Thrud’s Might')).toBe('/sockets/RuneSocketFilledFire.png');
    expect(socketFillUrl('Katla’s Gloom')).toBe('/sockets/RuneSocketFilledChaos.png');
    expect(socketFillUrl('Soul Core of Tacati')).toBe('/sockets/SoulCoresSocketFilled.png');
    expect(socketFillUrl('Atziri’s Soul Core of Vitality')).toBe('/sockets/SoulCoresSocketFilledSpecial.png');
    expect(socketFillUrl('Perfect Iron Rune')).toBe('/sockets/EndgameRuneSocketFilled.png');
  });
  it('draws anything else with the ordinary rune socket', () => {
    expect(socketFillUrl('Greater Iron Rune')).toBe('/sockets/RuneSocketFilled.png');
    expect(socketFillUrl('Vorana’s Carnage')).toBe('/sockets/RuneSocketFilled.png');
  });
  it('points only at pictures the site ships', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const existsSync = (p: string) => fs.existsSync(p);
    const resolve = (...p: string[]) => path.resolve(...p);
    const json = (await import('../../data/simple/socket_art.json')).default as { byName: Record<string, string>; byStart: Record<string, string>; default: string };
    const files = new Set([...Object.values(json.byName), ...Object.values(json.byStart), json.default]);
    for (const f of files) expect(existsSync(resolve('public/sockets', `${f}.png`)), f).toBe(true);
    expect(existsSync(resolve(`public${EMPTY_SOCKET_URL}`))).toBe(true);
  });
});
