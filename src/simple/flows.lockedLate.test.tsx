// A held item copied in another language is read once that language's words have loaded, which can take seconds on a slow line. What
// the player does to their list meanwhile stays: until 2026-12-31 the item's fractured mod was put into the list as it was at the paste.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import { shippedEngine, openSimple, holdItem, pickBase, want, type User } from '../test/simplePage.tsx';
import { makeTextTranslator } from '../lib/gameText.ts';
import type { ItemGameData } from '../lib/itemTextLang.ts';
import de from '../../data/i18n/game/de.json';
import fr from '../../data/i18n/game/fr.json';
import ko from '../../data/i18n/game/ko.json';
import ru from '../../data/i18n/game/ru.json';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));
/** Each language's words, arriving when the test says so. They stay loaded afterwards, so each test has a language of its own. */
const arrive = vi.hoisted(() => new Map<string, () => void>());
vi.mock('./GameTextLayer.tsx', async (orig) => {
  const real = await orig<typeof import('./GameTextLayer.tsx')>();
  const late = (lang: 'de' | 'fr' | 'ko' | 'ru') => () => new Promise<void>((go) => { arrive.set(lang, go); }).then(real.GAME_LOADERS[lang]);
  return { ...real, GAME_LOADERS: { ...real.GAME_LOADERS, de: late('de'), fr: late('fr'), ko: late('ko'), ru: late('ru') } };
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

/** One mod's words in `game`'s language. */
const lineIn = (game: ItemGameData, english: string): string =>
  makeTextTranslator(game, undefined).mod(english)!.replace(/\u2060/g, '').replace(/\u2011/g, '-');
/** A bow with fractured Physical Damage, as the game prints it in `game`'s language. */
function bowIn(game: ItemGameData): string {
  const w = game.item!;
  const line = lineIn(game, '169% increased Physical Damage');
  return `${w.itemClass}: X\n${w.rarity}: ${w.rare}\nRift Breeze\n${game.names['Warmonger Bow']}\n--------\n${w.itemLevel}: 82\n--------\n{ ${w.fractured} ${w.prefix} "x" }\n${line}`;
}
/** The finished bow the player wants: no Physical Damage on it. */
const wantedIn = (game: ItemGameData): string => {
  const w = game.item!;
  return `${w.itemClass}: X\n${w.rarity}: ${w.rare}\nDoom Loop\n${game.names['Warmonger Bow']}\n--------\n${w.itemLevel}: 82\n--------\n{ ${w.suffix} "x" }\n${lineIn(game, '+30 to Dexterity')}`;
};
/** Pastes what the player wants to end up with and presses Read, while its words may still be loading. */
async function readWanted(user: User, text: string): Promise<void> {
  await act(async () => { await user.click([...document.querySelectorAll('textarea')].at(-1)!); await user.paste(text); });
  await user.click(screen.getByRole('button', { name: 'Read these mods' }));
}
const rows = (): string[] => [...document.querySelectorAll('.s-targets tr')].map((r) => r.textContent ?? '');
const has = (words: RegExp): boolean => rows().some((r) => words.test(r));
const loaded = (lang: string): Promise<void> => act(async () => { arrive.get(lang)!(); await Promise.resolve(); });

describe('a held item whose language is still loading', () => {
  it('keeps a mod the player adds before it is read', async () => {
    const user = await openSimple();
    await holdItem(user, bowIn(de));
    expect(rows()).toHaveLength(0);
    await want(user, 'maximum life', /maximum Life/);
    expect(rows()).toHaveLength(1);
    await loaded('de');
    await waitFor(() => expect(has(/increased Physical Damage/)).toBe(true));
    expect(has(/maximum Life/)).toBe(true);
    expect(rows()).toHaveLength(2);
  });

  it('does not bring back a mod the player takes out before it is read', async () => {
    const user = await openSimple();
    await want(user, 'maximum life', /maximum Life/);
    await holdItem(user, bowIn(fr));
    await user.click(await screen.findByRole('button', { name: /^Remove .*maximum Life/ }));
    expect(rows()).toHaveLength(0);
    await loaded('fr');
    await waitFor(() => expect(has(/increased Physical Damage/)).toBe(true));
    expect(rows()).toHaveLength(1);
  });

  it('keeps its fractured mod wanted when the finished item is read in the same language', async () => {
    const user = await openSimple();
    await holdItem(user, bowIn(ko));
    await readWanted(user, wantedIn(ko));
    expect(rows()).toHaveLength(0);
    await loaded('ko');
    await waitFor(() => expect(has(/Dexterity/)).toBe(true));
    expect(has(/increased Physical Damage/)).toBe(true);
    expect(rows()).toHaveLength(2);
  });

  it('has bare wanted lines read on its own base', async () => {
    const user = await openSimple();
    await pickBase(user, 'Sapphire Ring');
    await holdItem(user, bowIn(ru));
    await readWanted(user, lineIn(ru, '+5 to Level of all Projectile Skills'));
    expect(rows()).toHaveLength(0);
    await loaded('ru');
    await waitFor(() => expect(has(/Level of all Projectile Skills/)).toBe(true));
    expect(has(/increased Physical Damage/)).toBe(true);
    expect(screen.queryByText(/could not be read|not read/i)).toBeNull();
  });
});
