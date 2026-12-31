import { afterAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { cleanup, render } from '@testing-library/react';
import { FORGEMARKS } from '../../packages/engine/src/forgemarks.ts';
import { makeTextTranslator, rememberLow, type GameData, type Phrases } from '../lib/gameText.ts';
import { I18nContext } from './I18n.tsx';
import { FluxCard } from './QualityCards.tsx';
import { inWayLine, lowLine, noted, spareLine } from './lowRoll.ts';
import { numberWord } from '../lib/stateWords.ts';
import { REDO_WORDS } from './stageSpec.ts';
import { effectOf } from './words.ts';
import { EN, makeT, type Catalog } from '../lib/i18n.ts';

// THE STEP CARDS' SENTENCES IN EVERY LANGUAGE (2026-12-29). A German player read "Junk: low Fire Resistance (under modifier
// level 46: Whittling takes it before your mods)" on a German page. Each sentence here is one a card, the plan map or
// Hinekora's Lock card draws, and no language may leave a word of it in English.
const LANGS = ['de', 'es', 'fr', 'ja', 'ko', 'pt-BR', 'ru', 'zh-CN'] as const;
const read = (dir: string, lang: string): unknown => JSON.parse(readFileSync(`data/i18n/${dir}/${lang}.json`, 'utf8'));
/** Words only an English sentence has: none is a word of the other languages, and the one game name with such a word that Chinese keeps in English is left out below. */
const ENGLISH = /(?<!\p{L})(the|and|or|to|removed|removes|lands?|your|you|modifier level|with|random|low|blocks|this|is|are|at|it|until|shows?|keep|go|over|white|million|Damage|Resistance|maximum|increased)(?!\p{L})/iu;

const FIRE = '+(31–35)% to Fire Resistance', LIFE = '+(60–79) to maximum Life', COLD = '+(31–35)% to Cold Resistance';
const low = lowLine({}, FIRE, (w) => w[0]!);
const second = spareLine(FIRE);
const either = lowLine({}, `${FIRE} or ${COLD}`, (w) => w[0]!);
const inWay = ['+# to Strength and Intelligence', 'Grenade Skills have +1 Cooldown Uses'].map(inWayLine);
const S = 'Omen of Sinistral', D = 'Omen of Dextral';
const MOVES = ['Transmute', 'Augment', 'Regal', 'Exalt', `Exalt + ${S} Exaltation`, 'Exalt + Omen of Greater Exaltation', 'Annul', `Annul + ${D} Annulment`, 'Annul + Omen of Light', 'Chaos',
  `Chaos + ${S} Erasure`, 'Chaos + Omen of Whittling', 'Alchemy', 'Fracturing', 'Perfect Essence', `Perfect Essence + ${S} Crystallisation`, 'Essence of the Abyss', 'Liquid Ferocity', 'Liquid Contempt',
  ...['', ` + ${S} Necromancy`, ` + ${D} Necromancy`].flatMap((x) => [`Desecrate${x}`, `Desecrate (on a full item)${x}`]),
  ...FORGEMARKS.flatMap((f) => [f.name, `${f.name} ×2`])];

const SAID: readonly string[] = [
  'Done?', '↻ again', `Incurable Hide on the ${low.replace('Junk: ', '')}`, 'Incurable Hide on the mod that blocks Fire Resistance', 'Next best: Incurable Hide on another mod below its tier', 'start over',
  `Here ${LIFE} counts as junk: going on from there costs the same as from a junk mod.`,
  ...inWay, ...inWay.map(noted), inWay[0]!.replace('Junk', 'Unwanted'), `If it took off ${inWay[0]!}, pick the first one you’re offered:`,
  second, second.replace('Junk', 'Unwanted'), low, `${low} (blocks yours)`, either, `${low} (under modifier level 46: Whittling takes it before your mods)`,
  'Junk suffix (under modifier level 46: Whittling takes it before your mods)', 'Junk prefix (modifier level 46+: Whittling takes it before your mods)',
  'Junk prefix (modifier level 46+: Whittling could take your maximum Life instead)', 'Junk suffix (modifier level 46+)', 'Junk suffix (under modifier level 46)', '2 okay prefixes', '3 okay suffixes', '(modifier level 46+: Whittling could take your maximum Life instead)', '(modifier level 46+)', '(under modifier level 46: Whittling takes it before your mods)',
  `If it took off ${low}, pick the first one you’re offered:`,
  `If it took off ${low}, keep any of them: it costs the same.`, 'Keep any of them: it costs the same.',
  `Aims for ${LIFE} (prefix)`, `Aims for ${FIRE} (suffix) or ${LIFE} (prefix)`,
  `${LIFE} lands, ${FIRE} removed`, `${LIFE} lands, this part’s goal is reached`, `${FIRE} or ${COLD} lands, but below your tier, ${LIFE} removed, unwanted suffix lands`,
  `${LIFE} lands, ${FIRE} and ${COLD} are removed`, `Keep ${LIFE} lands, ${FIRE} removed, to finish`,
  ...['prefix', 'suffix', 'mod'].flatMap((k) => ['two', 'three', 'four', 'five', 'six'].flatMap((n) => [
    `You can’t choose which ${k} comes off: each of the ${n} is equally likely.`, `You can’t choose which ${k} comes off: each of the ${n} that aren’t fractured is equally likely.`])),
  'After that it shows three mods and you keep one.', 'It then shows three mods and you keep one.', 'anything else, it costs the same', 'any other suffix',
  ...['prefix', 'suffix', 'mod'].flatMap((k) => [`Any other ${k} (under modifier level 46)`, `Any other ${k} (modifier level 46+)`]), `Any other prefix (under modifier level 46) or ${low}`,
  `You lost ${LIFE}. No suffix slot left for ${FIRE}.`, ...['prefix', 'suffix'].flatMap((s) => [2, 3, 4, 5].flatMap((n) => Array.from({ length: n }, (_, free) => `${free ? 'Only' : 'No'} ${free ? `${numberWord(free)} ` : ''}${s} slot${free > 1 ? 's' : ''} left for ${numberWord(n)} mods.`))), `You lost +105 to maximum Life. ${FIRE} landed below your tier.`,
  '1 in 200', '≈1 in 26,956', '1 in 685.7 million', 'What 1 in 200 means', 'an unwanted prefix is swapped for another unwanted prefix',
  'Start over with this item: go to', 'start over with this item: go to', 'Start over on a new white base. For its plan, choose', 'start over on a new white base. For its plan, choose', 'go to',
  ...Object.values(REDO_WORDS).flatMap((r) => { const s = `${r.charAt(0).toUpperCase()}${r.slice(1)}`; return [r, `${s}.`, `${s}, then come back to the start of this part.`]; }),
  'Top it up to four mods', 'Exalted Orbs until it has 4 mods (1–3)', '2 Exalted Orbs', 'Regal Orb, then 2 Exalted Orbs', 'Then lock it in', 'Next: 3 Orbs of Annulment',
  'Your item: white, no mods', `Your item: rare, ${LIFE} (essence), ${low} (blocks yours), Junk suffix (modifier level 46+)`, 'About 3.3 ex more from here, on average',
  ...MOVES.flatMap((m) => [m, `${m} + Hinekora's Lock`]).map(effectOf).filter((e) => e !== '').flatMap((e) => [e, `${e}.`]),
  `${LIFE} is Bloodforged: only a Bloodvial makes it, and none is on the price sheet or the item already holds a fractured mod`, `${LIFE} is Bloodforged: it needs item level 65`, `${LIFE} can't roll at item level 12`,
  // The plan map's cards, as a screen reader reads them: the item, then what is in the way.
  ...['one suffix, none of them wanted; +X to maximum Life is below the tier you asked', '+X to maximum Life, and three prefixes + two suffixes you did not ask for; the unwanted prefix came from a Desecration',
    'three prefixes + three suffixes, none of them wanted; a prefix and three suffixes under modifier level 46, the rest at modifier level 46 or above', 'one suffix, none of them wanted; a prefix under modifier level 46, a suffix under modifier level 80',
    'two suffixes, none of them wanted; a suffix under modifier level 80, the other at modifier level 80 or above', 'one suffix, none of them wanted; the unwanted mod is at modifier level 46 or above', 'one suffix, none of them wanted; the unwanted mod is under modifier level 46',
    'two suffixes, none of them wanted; every unwanted mod is at modifier level 46 or above', 'two suffixes, none of them wanted; every unwanted mod is under modifier level 46'].map((x) => `Step 2.1: Chaos Orb on Rare · ${x}`),
  'Keep this item.', 'Your item: magic, Prefix, for part 2', `Your item: rare, ${LIFE}, Suffix, for part 2, Junk suffix`,
  // The player's own item, whose roll the paste does not show.
  '+60 or more to maximum Life', '+31% or more to Fire Resistance', 'Adds 10 or more to 20 or more Physical Damage',
  // Why a craft has no plan (markovFromItem.ts), in place of the plan.
  `${LIFE} is fractured and was placed by a Desecration, so this item can never be desecrated again — and ${FIRE} can only arrive by bone`,
  `${LIFE} is fractured, so it can never be removed — and it shares a family with ${FIRE}, which can therefore never be added to this item`,
  `${LIFE} is fractured below the tier asked for, and a fractured mod can never be removed or rerolled`,
  ...['prefix', 'suffix'].map((s) => `${LIFE} is fractured, so the finished item keeps it — leave a ${s} free for it ("Any ${s}") or include it in the target`),
  ...['desecrated', 'Bloodforged', 'essence'].map((p) => `${LIFE} isn't in this base's ${p} pool`),
  'no target mods', 'a group needs 2 of its mods, but they share a family, so the item can only ever hold 1 of them',
  'these targets and the 9 other mods this base can roll into their families make 21 separate mods to track, past the 16 the planner can hold — drop a target and try again',
  'these targets make 21 separate mods to track, past the 16 the planner can hold — drop a target and try again',
  `alternatives for one slot must be all prefixes or all suffixes (${LIFE}, ${FIRE})`,
  'target needs 4 prefixes, and an item holds 3', 'target needs 4 suffixes, and an item holds 3',
  'an item holds at most one desecrated mod, and this target needs two',
  'an item can hold at most one crafted modifier (Essence, Perfect Essence or Alloy) — pick one, or socket Astrid’s Creativity for a second',
  'an item can hold at most 2 crafted modifiers (Essence, Perfect Essence or Alloy)',
  `${LIFE} is already on the item, and an item holds 1 crafted modifier(s) — Essence, Perfect Essence or Alloy — so remove it, or make it the target`,
  'filling the finished item needs an Exalted Orb price, and the sheet has none', 'no legal item satisfies every slot of this target',
  `${LIFE} can only be added by a regular Essence, which needs a Magic item — this one is already Rare, so no route reaches it (a Perfect Essence works on a Rare, a regular one does not)`,
  'no route reaches this target with the currencies you have — allow more and try again', 'no policy reaches the target',
];

/** Two omens on one orb, the second with its catalysts: read apart, "Catalysts first" was said of the omen. */
const CATALYSED = `Greater Exalted Orb, with ${S} Exaltation (prefixes only) and Omen of Catalysing Exaltation (uses up the item's catalyst quality to make mods of that type likelier) and Flesh Catalysts first, to raise the quality to 20% (about 12)`;

describe('the step cards in every language', () => {
  afterAll(() => { rememberLow('maximum Life', LIFE); });
  rememberLow('maximum Life', LIFE);
  it.each(LANGS)('%s leaves none of their words in English', (lang) => {
    const tr = makeTextTranslator(read('game', lang) as GameData, read('phrases', lang) as Phrases);
    const left = SAID.map((s) => [s, tr.say(s)] as const).filter(([s, t]) => t === s || ENGLISH.test(t.replace('Mark of the Abyssal Lord', '')));
    expect(left).toEqual([]);
  });

  // A tier of one number: "Junk: low Attribute Requirements" read "Ballast: 20% verringerte … (niedrig)", the 20% asked for (2026-12-30).
  it.each(LANGS)('%s names a low roll without the number asked for', (lang) => {
    const say = makeTextTranslator(read('game', lang) as GameData, read('phrases', lang) as Phrases).say;
    for (const [short, line] of [['Attribute Requirements', '20% reduced Attribute Requirements'], ['Grants Life per Enemy Hit', 'Grants 3 Life per Enemy Hit']] as const) {
      rememberLow(short, line);
      const said = say(`Junk: low ${short} (blocks yours)`);
      expect(said).toMatch(/X/);
      expect(said).not.toMatch(/20|3|low|blocks/);
    }
  });

  // The mod inside a sentence of the page's own words stayed English, in what a screen reader reads out most of all.
  it.each(LANGS)('%s says a mod inside the page\'s own sentences', (lang) => {
    const say = makeTextTranslator(read('game', lang) as GameData, read('phrases', lang) as Phrases).say;
    const { t, game } = makeT(lang, JSON.parse(readFileSync(`data/i18n/${lang}.json`, 'utf8')) as Catalog, EN, say);
    const mods = `${LIFE} · ${FIRE}`;
    for (const s of [t('fb.priceOf', { mod: LIFE }), t('fb.unitOf', { mod: mods }), t('s2.removeAria', { mod: LIFE }), t('buy.rare', { mods }), t('cant.pair', { a: LIFE, b: FIRE }), `${t('buy.search')}: ${game(mods)}`]) {
      expect(s).not.toMatch(ENGLISH);
      expect(s).not.toMatch(/\{\w+\}/);
    }
    // The player's own words are nobody's to translate.
    expect(t('none.title', { search: LIFE })).toContain(LIFE);
  });

  // The notes round the cards said "Orb of Annulment" where the card beside them says the game's name for it.
  it.each(LANGS)('%s calls an orb by the game\'s name in the page\'s own words too', (lang) => {
    const { names } = read('game', lang) as { names: Record<string, string> };
    const known = Object.entries(names).filter(([en, to]) => en !== to && /^(?:Omen of |Orb of |Essence of )|(?: Orb| Lock| Flux| Collarbone| Amulet| Catalyst)$/.test(en)).map(([en]) => en);
    expect(known.length).toBeGreaterThan(100);
    const said = { ...JSON.parse(readFileSync(`data/i18n/${lang}.json`, 'utf8')) as Catalog, ...read('phrases', lang) as Phrases };
    expect(Object.entries(said).filter(([, v]) => typeof v === 'string' && known.some((en) => v.includes(en)))).toEqual([]);
  });

  it.each(LANGS)('%s names both resistances of the Flux card', (lang) => {
    const say = makeTextTranslator(read('game', lang) as GameData, read('phrases', lang) as Phrases).say;
    const t = makeT(lang, JSON.parse(readFileSync(`data/i18n/${lang}.json`, 'utf8')) as Catalog, EN, say);
    render(createElement(I18nContext.Provider, { value: { ...t, setLang: () => undefined, asked: lang, failed: undefined } },
      createElement(FluxCard, { flux: { name: 'Blazing Flux', price: 1, estimate: true }, wanted: 'Fire Resistance', members: ['Cold Resistance', 'Lightning Resistance'], money: String })));
    expect(document.body.textContent).not.toMatch(ENGLISH);
    cleanup();
  });

  it.each(LANGS)('%s says every part of the plan map\'s longest label', (lang) => {
    const tr = makeTextTranslator(read('game', lang) as GameData, read('phrases', lang) as Phrases);
    expect(tr.say(`Step 2.12: Desecrate with a Preserved Collarbone, with Omen of Dextral Necromancy (suffixes only) and Omen of Abyssal Echoes (reroll the offer once) on Rare · ${LIFE}, and two prefixes + two suffixes you did not ask for; ${COLD} is below the tier you asked`)).not.toMatch(ENGLISH);
  });

  it('puts the catalysts, not the omen, first', () => {
    const tr = makeTextTranslator(read('game', 'de') as GameData, read('phrases', 'de') as Phrases);
    expect(tr.say(CATALYSED)).toMatch(/^Größere Erhabene Sphäre, mit .*Omen der katalysierenden Erhabenheit .*; zuerst Fleisch-Katalysator für 20% Qualität \(etwa 12\)$/);
    expect(tr.say(`Step 2.2: ${CATALYSED} on Rare · nothing on it`)).toMatch(/^Schritt 2\.2: Größere .*etwa 12\) auf Selten · ohne Modifikatoren$/);
  });

  // French read "the next action costs about the same here": the step after this one, not the second choice (2026-12-31).
  it('calls the runner-up move the second choice in French, never the next one', () => {
    const { say } = makeTextTranslator(read('game', 'fr') as GameData, read('phrases', 'fr') as Phrases);
    expect(say('Next best: Chaos Orb')).toBe('Deuxième choix : Orbe du chaos');
    expect(say('The next best move costs about the same here; the plan takes this one because it is a little cheaper on average.')).toMatch(/^Le deuxième choix coûte à peu près pareil ici/);
  });

  it('says each of a roll\'s results with its own word, in order', () => {
    const tr = makeTextTranslator(read('game', 'ru') as GameData, read('phrases', 'ru') as Phrases);
    const said = (t: string) => tr.say(t);
    expect(said(`${LIFE} lands, ${FIRE} removed`)).toBe(`${said(`${LIFE} lands`)}, ${said(`${FIRE} removed`)}`);
  });
});
