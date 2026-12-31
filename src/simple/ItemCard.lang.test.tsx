// An item box on a translated page (the scan of 2026-12-30): its "desecrated" and "fractured" chips stayed English in every
// language, and a screen reader was told "目標, Sapphire" with the base's English name.
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { EN_T, LANGS } from '../lib/i18n.ts';
import { makeTextTranslator, setCurrentText, SAME } from '../lib/gameText.ts';
import { I18nProvider } from './I18n.tsx';
import { GAME_LOADERS, PHRASE_LOADERS, sayPage, forgetAll } from './GameTextLayer.tsx';
import { ItemCard, type CardItem } from './ItemCard.tsx';
import { boxStats } from './itemStatLines.ts';

afterEach(() => { cleanup(); forgetAll(); setCurrentText(SAME); });

const item: CardItem = {
  rarity: 'rare', name: '★', base: 'Sapphire',
  lines: [{ lines: ['1'], side: 'prefix', tier: 1, desecrated: true }, { lines: ['2'], side: 'suffix', tier: 'essence', fractured: true }],
};

describe('an item box in another language', () => {
  it.each(LANGS.filter((l) => l.code !== 'en').map((l) => l.code))('%s: the chips and the box’s label are in the language', async (lang) => {
    const [game, phrases] = await Promise.all([GAME_LOADERS[lang]!(), PHRASE_LOADERS[lang]!()]);
    const tr = makeTextTranslator(game.default, phrases.default);
    setCurrentText(tr);
    const { container } = render(<I18nProvider initial="en" loaders={{}}><ItemCard item={item} /></I18nProvider>);
    const stop = sayPage(container, tr);
    const chips = [...container.querySelectorAll('.ic-flag')].map((c) => c.textContent);
    expect(chips).toEqual([phrases.default['desecrated'], phrases.default['fractured']]);
    expect(chips.join(' ')).not.toMatch(/desecrated|fractured/);
    // The tier's hover title, and two lines beside the step cards that stayed English too.
    expect(container.querySelector('.ic-suffix .ic-tier')).toHaveAttribute('title', phrases.default['Suffix, from an essence']);
    for (const en of ['Suffix, from an essence', 'Quality: +20%', 'Aims for X% to Fire Resistance']) expect(tr.say(en), en).not.toMatch(/Suffix, from|Quality|Aims/);
    expect(tr.say('Sapphire')).not.toBe('Sapphire');
    expect(container.querySelector('figure')).toHaveAttribute('aria-label', `★, ${tr.say('Sapphire')}`);
    stop();
  });

  // A plan's item boxes are kept from when it was solved: read in English, then the page's language changed (2026-12-30).
  it('says its numbers in the language the page is in now, not the one the plan was solved in', async () => {
    const de = (await import('../../data/i18n/de.json')).default;
    const stats = boxStats(loadShippedPatch('data/patches/0.5.0'), EN_T.t, 'Vaal Gloves', [])!;
    const { container } = render(<I18nProvider initial="de" catalog={de}><ItemCard item={{ ...item, stats }} /></I18nProvider>);
    const said = container.querySelector('.ic-stats')?.textContent ?? '';
    expect(said).toContain('Energieschild: ');
    expect(said).toContain('Berechnet mit 20% Qualität');
    expect(said).not.toMatch(/Energy Shield|Worked out/);
  });
});
