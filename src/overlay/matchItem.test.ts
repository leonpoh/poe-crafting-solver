import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import type { ItemState, PatchData, PlacedMod } from '../../packages/engine/src/types.ts';
import type { Prices } from '../../packages/optimizer/src/cost.ts';
import { GameEmulator } from '../../packages/optimizer/src/audit/gameEmulator.ts';
import type { McAction } from '../../packages/optimizer/src/markovActions.ts';
import { optimizeItemMarkov } from '../lib/engine.ts';
import type { EngineMarkovResult, ExistingItem, ItemModInput } from '../lib/engineTypes.ts';
import type { SolveRequest } from '../lib/solve.ts';
import { averaged } from '../lib/okayMods.ts';
import { buildItemState } from '../lib/engineMap.ts';
import { onRealItems } from '../test/okayPlay.ts';
import { isLocked } from '../simple/StateStrip.tsx';
import { matchItem, type MatchStage } from './matchItem.ts';
import { makeItemReader, setItemReader, type ItemGameData } from '../lib/itemTextLang.ts';
import { makeTextTranslator } from '../lib/gameText.ts';
import de from '../../data/i18n/game/de.json';

// THE OVERLAY'S READING OF THE PLAYER'S ITEM (src/overlay/matchItem.ts), checked the way a player meets it.
//
// A plan is solved, then played out move by move by the game emulator (packages/optimizer/src/audit/
// gameEmulator.ts, written apart from the solver). After every move the emulator's item is written out as
// the text the game copies on Ctrl+C (and on Ctrl+Alt+C), and the overlay must land on the very state the
// play-out says the item is in, or on one the step cards draw identically. Plans that play Hinekora's Lock,
// a Fracturing Orb and a bone are covered by pricing those moves in.

const data = loadShippedPatch('data/patches/0.5.0');
const shipped = loadPrices('data/patches/0.5.0');

/** A mod's lines at its tier's lowest roll, as the game prints them. */
function linesOf(p: PlacedMod): string[] {
  const mod = data.mods.get(p.modId)!;
  const tier = mod.tiers.find((t) => t.name === p.tierName) ?? mod.tiers.at(-1)!;
  let i = 0;
  return (mod.text ?? p.modId).replace(/#/g, () => {
    const r = tier.ranges[i++];
    return r ? String(Math.abs(r[0]!)) : '1';
    // The data words an Essence of the Infinite's modifier with all three attributes; an item prints its own.
  }).replace('Strength, Dexterity or Intelligence', /(Strength|Dexterity|Intelligence)$/.exec(p.modId)?.[0] ?? '$&').split('\n');
}

/** The item as the game copies it: Ctrl+C (`advanced` false) or Ctrl+Alt+C. */
function copyText(item: ItemState, className: string, advanced: boolean): string {
  const baseName = item.base.bases?.[0] ?? item.base.id;
  const rarity = item.rarity === 'normal' ? 'Normal' : item.rarity === 'magic' ? 'Magic' : 'Rare';
  const name = item.rarity === 'rare' ? ['Doom Song', baseName] : [baseName];
  const block = (p: PlacedMod, side: 'Prefix' | 'Suffix'): string[] => {
    const mod = data.mods.get(p.modId)!;
    const lines = linesOf(p);
    if (advanced) {
      const tierNo = mod.tiers.length - mod.tiers.findIndex((t) => t.name === p.tierName);
      const q = `${p.fractured ? 'Fractured ' : ''}${p.desecrated ? 'Desecrated ' : ''}${p.crafted ? 'Crafted ' : ''}`;
      return [`{ ${q}${side} Modifier "${p.tierName}" (Tier: ${tierNo}) }`, ...lines];
    }
    const tag = p.fractured ? ' (fractured)' : p.desecrated ? ' (desecrated)' : p.crafted ? ' (crafted)' : '';
    return lines.map((l) => l + tag);
  };
  let mods = [...item.prefixes.map((p) => block(p, 'Prefix')), ...item.suffixes.map((p) => block(p, 'Suffix'))].flat();
  // A plain copy prints a stat two mods share once, its values summed, as the game's tooltip does.
  if (!advanced) {
    const shape = (l: string) => l.replace(/\d+/g, '#');
    const merged: string[] = [];
    for (const l of mods) {
      const i = merged.findIndex((x) => shape(x) === shape(l));
      if (i < 0) { merged.push(l); continue; }
      const add = l.match(/\d+/g)!.map(Number);
      let k = 0;
      merged[i] = merged[i]!.replace(/\d+/g, (d) => String(Number(d) + (add[k++] ?? 0)));
    }
    mods = merged;
  }
  return [
    `Item Class: ${className}`, `Rarity: ${rarity}`, ...name, '--------',
    `Item Level: ${item.level}`, '--------',
    ...(mods.length ? [...mods, '--------'] : []),
    ...(item.prefixes.concat(item.suffixes).some((p) => p.fractured) ? ['Fractured Item'] : []),
  ].join('\n');
}

interface Played { readonly key: string; readonly item: ItemState; readonly goal: boolean; readonly action: McAction }

/** Solve a craft and play it out with the emulator, keeping every item it lands on. */
function playOut(req: SolveRequest & { kind: 'item' }, prices: Prices, runs: number, extra: Record<string, unknown> = {}): { m: EngineMarkovResult; played: Played[] } {
  const emu = new GameEmulator(data);
  let session: Played[] = [];
  const sessions: Played[][] = [];
  const m = optimizeItemMarkov({ data, prices }, req.item, req.targets, {
    keepRoutes: true, fractureOrb: true, ...(req.spare ? { spare: req.spare } : {}), ...extra,
    replay: {
      // The game emulator plays no liquid emotion, so a jewel is played out on the replay's own items.
      runs, seed: 7, ...(req.item?.baseId.startsWith('Jewels') ? {} : { emulator: emu.emulate }),
      onStart: () => { session = []; sessions.push(session); },
      onMove: (_from, action, to, goal, item) => { session.push({ key: to, item, goal, action }); },
    },
  });
  // A gated solve plays out more than once: the play-out of the published plan is the one whose states it draws.
  const keys = new Set(m.nodes.map((n) => n.key));
  const onPlan = (s: Played[]): number => s.filter((p) => keys.has(p.key)).length / Math.max(1, s.length);
  const played = sessions.reduce<Played[]>((a, s) => (onPlan(s) > onPlan(a) ? s : a), session);
  return { m, played };
}

const stageOf = (req: SolveRequest, m: EngineMarkovResult): MatchStage => ({ req, plans: [m] });

/** What two states look like on a step card: equal for states the overlay can't (and needn't) tell apart. */
function cardOf(m: EngineMarkovResult, key: string): string {
  const n = m.nodes.find((x) => x.key === key);
  if (!n) return `?${key}`;
  const t = (xs: readonly { text: string }[] | undefined) => (xs ?? []).map((x) => x.text).sort().join('&');
  return [n.rarity, t(n.present), t(n.blocked), t(n.obstacles), n.junkPrefixes, n.junkSuffixes,
    n.desecratedTarget, n.desecratedJunk, n.fracturedTarget, n.fracturedJunk, n.abyssMark, n.allowedMod, n.craftedJunk, n.craftedTarget?.text, n.isGoal,
    n.lowJunk ? n.lowJunk.under.map((u) => `${u.level}:${u.prefixes}:${u.suffixes}`).join(',') : ''].join('|');
}

interface Tally { exact: number; alike: number; unsure: number; maybe: number; maybeWrong: number; wrong: string[]; moves: Set<string> }

/** Follow a play-out with the overlay: each copy is matched from the card the overlay was on. */
function follow(data_: PatchData, req: SolveRequest, m: EngineMarkovResult, played: readonly Played[], className: string, advanced: boolean): Tally {
  const stages = [stageOf(req, m)];
  const t: Tally = { exact: 0, alike: 0, unsure: 0, maybe: 0, maybeWrong: 0, wrong: [], moves: new Set() };
  let at: { stage: number; key: string } | undefined;
  for (const p of played) {
    t.moves.add(p.action.currency);
    const r = matchItem(data_, stages, copyText(p.item, className, advanced), at);
    if (r.kind === 'unsure') { t.unsure++; continue; }
    if (r.kind !== 'match') {
      if (t.wrong.length < 5) t.wrong.push(`${r.kind} for ${p.key}: ${copyText(p.item, className, advanced).replace(/\n/g, ' / ')} :: ${copyText(p.item, className, true).replace(/\n/g, ' / ')}`);
      at = undefined;
      continue;
    }
    if (!r.sure) t.maybe++;
    if (r.key === p.key || (p.goal && r.goal)) t.exact++;
    else if (cardOf(m, r.key) === cardOf(m, p.key)) t.alike++;
    // A plain copy the overlay itself calls unsure may be another card: it says so on screen and asks for Ctrl+Alt+C.
    else if (!r.sure) t.maybeWrong++;
    else if (t.wrong.length < 5) t.wrong.push(`${r.key} for ${p.key}: ${cardOf(m, r.key)} vs ${cardOf(m, p.key)} :: ${copyText(p.item, className, true).replace(/\n/g, ' / ')}`);
    at = { stage: 0, key: r.key };
  }
  return t;
}

const white = (baseId: string, level = 82) => ({ baseId, level, rarity: 'normal' as const, prefixes: [], suffixes: [] });
/** A small sheet with only these moves priced, so a plan plays the move under test (a missing price is no move). */
const simple = (extra: Record<string, number>): Prices => ({ currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 5, ...extra }, omens: {} });
const spell = 'Wands/WandMoreSpellDamage';
const cast = 'Wands/IncreasedCastSpeed';
const crit = 'Wands/SpellCriticalStrikeChance';

const life = { modId: 'Rings/IncreasedLife', tierDisplay: 6 };
const RES = ['Rings/FireResistance', 'Rings/ColdResistance', 'Rings/LightningResistance'];

const RUBY3 = [...data.bases.get('Jewels_ruby')!.pools.normal.suffixes].slice(0, 3);

interface Craft {
  readonly name: string;
  /** The game's item class; Wands unless named. */
  readonly itemClass?: string;
  readonly req: SolveRequest & { kind: 'item' };
  readonly prices: Prices;
  readonly runs: number;
  readonly opts?: Record<string, unknown>;
  /** The move the craft is here for: the play-out must make it. */
  readonly plays?: string;
  /** The most plain Ctrl+C copies, as a share, that may land on a wrong card (always one flagged unsure). Default 3%. */
  readonly unsureShare?: number;
  /** The finished items the play-out must reach, each called finished. */
  readonly ends?: number;
  /** The play-out must land mods of this name. */
  readonly holds?: string;
  /** The plan must be one that can finish with a Flux. */
  readonly flux?: true;
}

const CRAFTS: readonly Craft[] = [
  {
    // A rune's own mods (Thrud's Might's "increased Explicit Fire Modifier magnitudes") are in no pool of the bare spear: a copy
    // that held one lost it, and went to a card with a junk suffix fewer or was "not in your plan" (2026-12-29).
    name: 'a spear with a rune that adds mods of its own',
    itemClass: 'Spears',
    req: { kind: 'item', item: { ...white('Spears'), runes: ['thruds-might'] }, targets: [{ modId: 'Spears/LocalPhysicalDamagePercent', tierDisplay: 5 }], runes: ['thruds-might'], spare: { prefixes: 2, suffixes: 3 } },
    prices: simple({}),
    runs: 8,
    holds: 'Spears/Rune_destruction_',
  },
  {
    name: 'a wand from white at today\'s prices',
    req: { kind: 'item', item: white('Wands'), targets: [{ modId: spell, tierDisplay: 4 }, { modId: cast, tierDisplay: 5 }], runes: [] },
    prices: shipped, runs: 3, opts: { restartCost: 0 },
  },
  {
    name: "a held wand that plays Hinekora's Lock",
    req: {
      kind: 'item', runes: [],
      item: { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [{ modId: spell, tierDisplay: 3 }], suffixes: [] },
      targets: [{ modId: spell, tierDisplay: 3 }, { modId: cast, tierDisplay: 4 }],
    },
    // 8 runs: once the Lock plan settled (2026-12-16, 666 -> 545) a play-out of 4 ran ~93 copies, too few for a 3% share.
    prices: simple({ hinekora_lock: 3 }), runs: 8, plays: 'lock', unsureShare: 0.08,
  },
  {
    name: 'a wand that aims for a desecrated mod with a bone',
    req: { kind: 'item', item: white('Wands'), targets: [{ modId: spell, tierDisplay: 2 }, { modId: 'Wands/Desecrated_SpellAreaOfEffect', tierDisplay: 1 }], runes: [] },
    prices: simple({ desecrate: 2 }), runs: 2, opts: { restartCost: 50 }, plays: 'desecrate',
  },
  {
    name: 'a wand that locks a mod with a Fracturing Orb',
    req: { kind: 'item', item: white('Wands'), targets: [spell, cast, crit].map((modId) => ({ modId, tierDisplay: 7 })), runes: [] },
    prices: simple({ fracturing: 2 }), runs: 6, opts: { restartCost: 50 }, plays: 'fracture',
  },
  // How a craft ends: the plan draws one finished card, and an item can finish in many ways. Until 2026-12-23 the
  // overlay called most of these finished items "not in your plan".
  {
    name: 'a ring that needs any 2 of 3 resistances', itemClass: 'Rings',
    req: { kind: 'item', item: white('Rings'), targets: [life, ...RES.map((modId) => ({ modId, tierDisplay: 5, slot: 0, need: 2 }))], runes: [] },
    prices: shipped, runs: 20, opts: { restartCost: 50 }, ends: 20,
  },
  {
    name: 'a ring that needs one resistance of 3, each at its own tier', itemClass: 'Rings',
    req: { kind: 'item', item: white('Rings'), targets: [life, ...RES.map((modId, i) => ({ modId, tierDisplay: 4 + i, slot: 0 }))], runes: [] },
    prices: shipped, runs: 20, opts: { restartCost: 50 }, ends: 20,
  },
  {
    name: 'a ring with free slots for any mod, its resistance finished with a Flux where another lands', itemClass: 'Rings',
    req: { kind: 'item', item: white('Rings'), targets: [life, { modId: RES[0]!, tierDisplay: 5 }], runes: [], spare: { prefixes: 1, suffixes: 1 } },
    prices: shipped, runs: 20, opts: { restartCost: 50 }, ends: 20, flux: true,
  },
  {
    name: 'a ring that wants Chaos Resistance, a Void Flux raising the tier of what lands', itemClass: 'Rings',
    req: { kind: 'item', item: white('Rings'), targets: [life, { modId: 'Rings/ChaosResistance', tierDisplay: 3 }], runes: [] },
    prices: { ...shipped, currency: { ...shipped.currency, 'flux:chaos': 1 } }, runs: 20, opts: { restartCost: 50 }, ends: 20, flux: true,
  },
  {
    name: 'an amulet with a Perfect Essence of the Infinite, whose wording holds an "or"', itemClass: 'Amulets',
    req: { kind: 'item', item: white('Amulets'), targets: [{ modId: 'Amulets/IncreasedLife', tierDisplay: 6 }, { modId: 'Amulets/PerfectEssence_PercentageStrength', tierDisplay: 1 }], runes: [] },
    prices: shipped, runs: 10, opts: { restartCost: 5 }, ends: 10,
  },
  {
    name: 'a jewel with three suffixes, room for the third made by Potent Liquid Contempt', itemClass: 'Jewels',
    req: { kind: 'item', item: white('Jewels_ruby'), targets: RUBY3.map((modId) => ({ modId, tierDisplay: 1 })), runes: [], spare: { prefixes: 1, suffixes: 0 } },
    prices: { ...shipped, currency: { ...shipped.currency, 'emotion:Potent Liquid Contempt': 1_800 } }, runs: 5, opts: { restartCost: 0 }, ends: 5,
  },
  {
    name: 'a jewel that wants the prefix of Potent Liquid Ferocity', itemClass: 'Jewels',
    req: { kind: 'item', item: white('Jewels_ruby'), targets: ['Jewels/CraftedJewelSuffixEffect', RUBY3[0]!].map((modId) => ({ modId, tierDisplay: 1 })), runes: [], spare: { prefixes: 1, suffixes: 1 } },
    prices: shipped, runs: 5, opts: { restartCost: 0 }, ends: 5,
  },
  {
    name: 'a held jewel whose unwanted suffix a liquid emotion made', itemClass: 'Jewels',
    req: {
      kind: 'item', runes: [], spare: { prefixes: 1, suffixes: 2 }, targets: [{ modId: 'Jewels/JewelAttackDamage', tierDisplay: 1 }],
      item: { baseId: 'Jewels_ruby', level: 82, rarity: 'rare', prefixes: [], suffixes: [{ modId: 'Jewels/JewelLifeRegeneration', tierDisplay: 1, crafted: true }, { modId: 'Jewels/JewelKnockback', tierDisplay: 1 }] },
    },
    prices: shipped, runs: 5, ends: 5,
  },
  // An unwanted modifier an essence made is drawn by name (2026-12-26), as a held jewel's emotion-made one is.
  {
    name: 'held boots whose unwanted prefix a Perfect Essence made', itemClass: 'Boots',
    req: {
      kind: 'item', runes: [], spare: { prefixes: 1, suffixes: 1 }, targets: [{ modId: 'Boots_dex/Dexterity', tierDisplay: 5 }, { modId: 'Boots_dex/MovementVelocity', tierDisplay: 4 }],
      item: { baseId: 'Boots_dex', level: 82, rarity: 'rare', prefixes: [{ modId: 'Boots_dex/PerfectEssence_LocalRunicWardPercent', tierDisplay: 1 }, { modId: 'Boots_dex/IncreasedLife', tierDisplay: 3 }], suffixes: [{ modId: 'Boots_dex/ColdResistance', tierDisplay: 3 }] },
    },
    prices: shipped, runs: 20, ends: 20,
  },
  // A rolled mod and an essence's print the same words: the wanted one is never read as the one to take off.
  {
    name: "a held wand that wants Cast Speed and holds an essence's own at too low a roll",
    req: {
      kind: 'item', runes: [], targets: [{ modId: spell, tierDisplay: 5 }, { modId: cast, tierDisplay: 3 }],
      item: { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [{ modId: spell, tierDisplay: 3 }], suffixes: [{ modId: 'Wands/Essence_IncreasedCastSpeed', tierDisplay: 3 }, { modId: crit, tierDisplay: 3 }] },
    },
    prices: simple({}), runs: 10, ends: 10, unsureShare: 0.08,
  },
  {
    name: 'a held ring whose unwanted prefix is the Mark of the Abyssal Lord', itemClass: 'Rings',
    req: {
      kind: 'item', runes: [], targets: [life, { modId: 'Rings/Dexterity', tierDisplay: 5 }],
      item: { baseId: 'Rings', level: 82, rarity: 'rare', prefixes: [{ modId: 'Rings/PerfectEssence_EssenceAbyss', tierDisplay: 1 }], suffixes: [{ modId: RES[1]!, tierDisplay: 3 }] },
    },
    prices: simple({}), runs: 10, ends: 10,
  },
  // A mod of a wanted mod's family blocks it, and carries the bone's or the Fracturing Orb's mark as any other does
  // (`classifyStart`): until 2026-12-27 the overlay dropped the mark, and this ring landed on a look-alike's card.
  {
    name: 'a held ring whose desecrated mod blocks the wanted Strength', itemClass: 'Rings',
    req: {
      kind: 'item', runes: [], targets: [life, { modId: 'Rings/Strength', tierDisplay: 5 }],
      item: { baseId: 'Rings', level: 82, rarity: 'rare', prefixes: [{ modId: life.modId, tierDisplay: 3 }], suffixes: [{ modId: 'Rings/Desecrated_Strength', tierDisplay: 1, desecrated: true }, { modId: RES[1]!, tierDisplay: 3 }] },
    },
    prices: simple({}), runs: 10, ends: 10,
  },
];

/** At most this many copies a craft: enough to pass every kind of card many times, quick enough to run each commit. */
const CAP = 6000;

describe('the overlay follows a craft played out in the game emulator', () => {
  for (const c of CRAFTS) {
    it(`${c.name}: every copied item is the card the play-out is on`, () => {
      const { m, played: all } = playOut(c.req, c.prices, c.runs, c.opts);
      expect(m.bound).toBe('exact');
      if (c.flux) expect(m.flux).toBeDefined();
      if (c.ends) expect(all.filter((p) => p.goal).length).toBe(c.ends);
      // Keep the copies around the move under test, and the start of the craft.
      const hit = c.plays ? all.findIndex((p) => p.action.currency === c.plays) : 0;
      expect(hit).toBeGreaterThanOrEqual(0);
      const from = Math.max(0, Math.min(hit - CAP / 2, all.length - CAP));
      const played = all.slice(0, 200).concat(all.slice(Math.max(200, from), from + CAP));
      const res = [false, true].map((advanced) => follow(data, c.req, m, played, c.itemClass ?? 'Wands', advanced));
      for (const t of res) {
        if (c.plays) expect(t.moves.has(c.plays)).toBe(true);
        expect(t.wrong).toEqual([]);
        expect(t.exact + t.alike + t.unsure + t.maybeWrong).toBe(played.length);
      }
      if (c.holds) expect(played.filter((p) => [...p.item.prefixes, ...p.item.suffixes].some((x) => x.modId.startsWith(c.holds!))).length).toBeGreaterThan(5);
      // Ctrl+Alt+C names every mod: every copy is certain, and right.
      const [, adv] = res;
      expect(adv!.maybe + adv!.unsure + adv!.maybeWrong).toBe(0);
      // A plain Ctrl+C that lands on the wrong card is always one the overlay flagged as unsure (measured 2026-12-04:
      // under 1% of copies on these crafts; 2026-12-12 on 1.0's data, 48 of 2,066 copies on the Fracturing wand, whose
      // "more Spell Damage" line its Mana hybrid prints too). The held Lock wand: 63 of 944 and 97 of 1,667 (~6%) since
      // Craft of Exile's 1.0 weights (2026-12-21) halved the wand's new suffixes and moved its plan.
      expect(res[0]!.maybeWrong).toBeLessThan(played.length * (c.unsureShare ?? 0.03));
    }, 300_000);
  }
});

describe('the overlay follows a craft by the mods a player does not want', () => {
  it('a ring with life and any okay suffixes: every copied item is the card the play-out is on', () => {
    const okay = [...data.bases.get('Rings')!.pools.normal.suffixes].slice(0, 9)
      .map((modId) => ({ modId, tierDisplay: Math.min(4, data.mods.get(modId)!.tiers.length), slot: 1, need: 3, okay: true as const }));
    const essence = { modId: 'Rings/Essence_FireResistance', tierDisplay: 4, slot: 1, need: 3, okay: true as const };
    const req: SolveRequest & { kind: 'item' } = { kind: 'item', item: white('Rings'), targets: [life, ...okay, essence], runes: [], spare: { prefixes: 2, suffixes: 0 } };
    const a = averaged({ data, prices: shipped }, req);
    const at = a.req as typeof req;
    const { emulator, realOf } = onRealItems(data, a, buildItemState(data, req.item));
    const played: Played[] = [];
    const m = optimizeItemMarkov(a.eng, at.item, at.targets, {
      keepRoutes: true, restartCost: 5, spare: req.spare!,
      replay: { runs: 20, seed: 7, emulator, onStart: () => { played.length = 0; }, onMove: (_f, action, key, goal, item) => { played.push({ key, item: realOf(item), goal, action }); } },
    });
    expect(m.bound).toBe('exact');
    expect(played.filter((p) => p.goal)).toHaveLength(20);
    for (const advanced of [false, true]) {
      const t = follow(data, req, m, played, 'Rings', advanced);
      expect(t.wrong).toEqual([]);
      if (advanced) expect(t.maybe + t.unsure + t.maybeWrong).toBe(0);
    }
  }, 120_000);
});

describe('an item finished with a mod in a free slot, in a craft of two parts', () => {
  // Part 1 wants the prefix and leaves the suffix side free; part 2 adds the suffix. So part 1 is finished by every
  // item of part 2 as well, and a copy made before the overlay knows where the player is must not land back on it.
  const start = white('Rings');
  const held = { baseId: 'Rings', level: 82, rarity: 'rare' as const, prefixes: [{ modId: life.modId, tierDisplay: 6 }], suffixes: [] };
  const fire = { modId: RES[0]!, tierDisplay: 5 };
  const one: SolveRequest & { kind: 'item' } = { kind: 'item', item: start, targets: [life], runes: [], spare: { prefixes: 0, suffixes: 2 } };
  const two: SolveRequest & { kind: 'item' } = { kind: 'item', item: held, targets: [life, fire], runes: [], spare: { prefixes: 0, suffixes: 1 } };
  const solve = (r: typeof one): EngineMarkovResult => optimizeItemMarkov({ data, prices: simple({}) }, r.item, r.targets, { keepRoutes: true, restartCost: 5, spare: r.spare! });
  const a = solve(one);
  const stages: MatchStage[] = [stageOf(one, a), stageOf(two, solve(two))];
  const ring = (...suffixes: string[]) => ['Item Class: Rings', 'Rarity: Rare', 'Doom Song', 'Gold Ring', '--------', 'Item Level: 82', '--------',
    '{ Prefix Modifier "Rotund" (Tier: 2) }', '+100 to maximum Life', ...suffixes, '--------'].join('\n');
  const FIRE = '{ Suffix Modifier "of the Volcano" (Tier: 3) }\n+31% to Fire Resistance';
  const DEX = '{ Suffix Modifier "of the Leopard" (Tier: 3) }\n+25 to Dexterity';
  const MANA = '{ Suffix Modifier "of Bliss" (Tier: 3) }\n40% increased Mana Regeneration Rate';

  it('calls part 1 finished while the player is on it', () => {
    const from = a.nodes.find((n) => n.isStart)!;
    expect(matchItem(data, stages, ring(DEX, MANA), { stage: 0, key: from.key })).toMatchObject({ kind: 'match', stage: 0, goal: true });
  });

  it('puts a finished item on the last part when the overlay has just opened', () => {
    expect(matchItem(data, stages, ring(FIRE))).toMatchObject({ kind: 'match', stage: 1, goal: true });
    expect(matchItem(data, stages, ring(FIRE, DEX))).toMatchObject({ kind: 'match', stage: 1, goal: true });
  });

  it('does not call an item finished with more junk than the free slots, or a Magic one', () => {
    const at = { stage: 1, key: 'x' };
    const three = matchItem(data, stages, ring(FIRE, DEX, MANA), at);
    expect(three.kind === 'match' && three.goal).toBe(false);
    const magic = matchItem(data, stages, ring(FIRE).replace('Rarity: Rare\nDoom Song', 'Rarity: Magic'), at);
    expect(magic.kind === 'match' && magic.goal).toBe(false);
  });

  it('counts the other mods of both sides together where the step does (fracture first\'s roll, 2026-12-30)', () => {
    const asked = { ...one, spare: { prefixes: 2, suffixes: 2, total: 2 } };
    const m = optimizeItemMarkov({ data, prices: simple({}) }, start, asked.targets, { keepRoutes: true, restartCost: 5, spare: asked.spare });
    const goal = (item: string): boolean => { const r = matchItem(data, [stageOf(asked, m)], item, { stage: 0, key: 'x' }); return r.kind === 'match' && r.goal; };
    const full = (text: string): string => text.replace('+100 to maximum Life', '+100 to maximum Life\n{ Prefix Modifier "Blue" (Tier: 3) }\n+80 to maximum Mana');
    expect(goal(ring(DEX, MANA))).toBe(true);
    expect(goal(full(ring(DEX)))).toBe(true);
    expect(goal(full(ring(DEX, MANA)))).toBe(false);
  });
});

// "30% increased Movement Speed" from a Perfect Essence of Hysteria finishes a part that wants the rolled mod, whose words have
// a # where the essence's have the number. The overlay read it as junk: a finished item went back to a card with none of the
// wanted mods, and part 2 was "not in your plan" for good (2026-12-29).
describe('two cards of a jewel that differ only in whether a liquid emotion made the wanted mod', () => {
  const target = { modId: 'Jewels/JewelAttackDamage', tierDisplay: 1 };
  const req: SolveRequest & { kind: 'item' } = { kind: 'item', item: white('Jewels_ruby'), targets: [target], runes: [] };
  const words = { text: data.mods.get(target.modId)!.text!, type: 'prefix', tier: 1 };
  const node = { rarity: 'rare', present: [words], blocked: [], junkPrefixes: 0, junkSuffixes: 0, isStart: false, isGoal: false };
  // The far likelier card is the one the item is not on.
  const on = (crafted: boolean): unknown => {
    const jewel = buildItemState(data, { baseId: 'Jewels_ruby', level: 82, rarity: 'rare', prefixes: [{ ...target, ...(crafted ? { crafted: true } : {}) }], suffixes: [] });
    return matchItem(data, [stageOf(req, {
      nodes: [{ ...node, key: 'rolled', visitRate: crafted ? 9 : 1 }, { ...node, key: 'made', craftedTarget: words, visitRate: crafted ? 1 : 9 }], edges: [],
    } as unknown as EngineMarkovResult)], copyText(jewel, 'Jewels', true));
  };

  it('is on the card that says how the mod came', () => {
    expect(on(true)).toMatchObject({ key: 'made' });
    expect(on(false)).toMatchObject({ key: 'rolled' });
  });
});

describe('an okay Essence’s mod that finished part 1 of "Anything except mods I don’t want"', () => {
  // Part 1 lists the Essence, one more way to fill an okay suffix; part 2 asks for the rolled ones alone.
  const essence = { modId: 'Rings/Essence_FireResistance', tierDisplay: 2 };
  const cold = { modId: 'Rings/ColdResistance', tierDisplay: 4 };
  const dex = { modId: 'Rings/Dexterity', tierDisplay: 4 };
  const okay = (xs: readonly { modId: string; tierDisplay: number }[], need: number) => xs.map((x) => ({ ...x, slot: 1, need, okay: true as const }));
  const one: SolveRequest & { kind: 'item' } = { kind: 'item', item: white('Rings'), targets: okay([cold, dex, essence], 2), runes: [], spare: { prefixes: 3, suffixes: 0 } };
  const two: SolveRequest & { kind: 'item' } = { kind: 'item', item: { ...white('Rings'), rarity: 'rare', prefixes: [], suffixes: [cold, dex] }, targets: [life, ...okay([cold, dex], 2)], runes: [], spare: { prefixes: 2, suffixes: 0 } };
  const any = { text: 'Any okay suffix', type: 'suffix', okay: true };
  const node = (key: string, okays: number, junkSuffixes: number, over: object = {}) => ({ key, rarity: 'rare', present: Array.from({ length: okays }, () => any), blocked: [], junkPrefixes: 0, junkSuffixes, isStart: false, isGoal: false, ...over });
  const stages = [stageOf(one, { nodes: [node('done', 2, 0, { isGoal: true })], edges: [] } as unknown as EngineMarkovResult),
    stageOf(two, { nodes: [node('start', 2, 0, { isStart: true }), node('short', 1, 1)], edges: [] } as unknown as EngineMarkovResult)];
  const ring = (tierDisplay: number): string => copyText(buildItemState(data, { baseId: 'Rings', level: 82, rarity: 'rare', prefixes: [], suffixes: [cold, { ...essence, tierDisplay }] }), 'Rings', true);

  it('counts as an okay mod on part 2’s cards, at its okay tier', () => {
    expect(matchItem(data, stages, ring(2), { stage: 0, plan: 0, key: 'done' })).toMatchObject({ stage: 1, key: 'start' });
    expect(matchItem(data, stages, ring(3), { stage: 1, plan: 0, key: 'start' })).toMatchObject({ stage: 1, key: 'short' });
  });
});

describe("a wanted mod finished by a Perfect Essence's copy of it", () => {
  const speed = 'Boots_dex_int/MovementVelocity';
  const hysteria = 'Boots_dex_int/PerfectEssence_MovementVelocity';
  const fire = { modId: 'Boots_dex_int/FireResistance', tierDisplay: 5 };
  const one: SolveRequest & { kind: 'item' } = {
    kind: 'item', item: white('Boots_dex_int'), targets: [{ modId: speed, tierDisplay: 4, slot: 1 }, { modId: hysteria, tierDisplay: 1, slot: 1 }], runes: [], spare: { prefixes: 2, suffixes: 3 },
  };
  const two: SolveRequest & { kind: 'item' } = {
    kind: 'item', item: { ...white('Boots_dex_int'), rarity: 'rare', prefixes: [{ modId: speed, tierDisplay: 4 }] }, targets: [{ modId: speed, tierDisplay: 4 }, fire], runes: [], spare: { prefixes: 2, suffixes: 2 },
  };
  const solve = (r: typeof one): EngineMarkovResult => optimizeItemMarkov({ data, prices: shipped }, r.item, r.targets, { keepRoutes: true, restartCost: 50, spare: r.spare! });
  const stages: MatchStage[] = [stageOf(one, solve(one)), stageOf(two, solve(two))];
  const boots = (suffixes: { modId: string; tierDisplay: number }[]): string => copyText(buildItemState(data, {
    baseId: 'Boots_dex_int', level: 82, rarity: 'rare', prefixes: [{ modId: hysteria, tierDisplay: 1 }], suffixes,
  }), 'Boots', true);
  const start = stages[0]!.plans[0]!.nodes.find((n) => n.isStart)!;

  it('is the finished part 1', () => {
    expect(matchItem(data, stages, boots([{ modId: 'Boots_dex_int/Dexterity', tierDisplay: 5 }]), { stage: 0, key: start.key })).toMatchObject({ kind: 'match', stage: 0, goal: true });
  });

  it('is the wanted mod on part 2’s cards', () => {
    const goal = { stage: 0, key: stages[0]!.plans[0]!.nodes.find((n) => n.isGoal)!.key };
    const r = matchItem(data, stages, boots([]), goal);
    expect(r).toMatchObject({ kind: 'match', stage: 1, goal: false });
    expect(stages[1]!.plans[0]!.nodes.find((n) => r.kind === 'match' && n.key === r.key)!.present).toHaveLength(1);
    expect(matchItem(data, stages, boots([fire]), goal)).toMatchObject({ kind: 'match', stage: 1, goal: true });
  });
});

// "Any 2 of Fire, Cold, Lightning": the solver keeps two that roll alike under one name, so no card names the Lightning a player
// rolled. The overlay found no such card and called the item part 1's finished one, orb after orb (2026-12-29).
describe('one of a group’s mods the plan keeps under another’s name', () => {
  const g = (id: string, slot: number) => ({ modId: `Gloves_str/${id}Resistance`, tierDisplay: 4, slot, need: 2 });
  const req: SolveRequest & { kind: 'item' } = {
    kind: 'item', item: white('Gloves_str'), targets: [{ modId: 'Gloves_str/IncreasedLife', tierDisplay: 4 }, g('Fire', 1), g('Cold', 1), g('Lightning', 1)], runes: [], spare: { prefixes: 2, suffixes: 1 },
  };
  const m = optimizeItemMarkov({ data, prices: shipped }, req.item, req.targets, { keepRoutes: true, restartCost: 50, spare: req.spare! });
  const gloves = (...ids: string[]): string => copyText(buildItemState(data, {
    baseId: 'Gloves_str', level: 82, rarity: 'magic', prefixes: [], suffixes: ids.map((x) => ({ modId: `Gloves_str/${x}Resistance`, tierDisplay: 4 })),
  }), 'Gloves', true);

  it('is on the card of the one it is kept as', () => {
    const at = (id: string) => matchItem(data, [stageOf(req, m)], gloves(id));
    const lone = m.nodes.filter((n) => n.rarity === 'magic' && n.present.length === 1 && n.junkPrefixes + n.junkSuffixes === 0 && /Resistance/.test(n.present[0]!.text)).map((n) => n.present[0]!.text);
    // The premise: a plan that names fewer than the three.
    expect(lone.length).toBeGreaterThan(0);
    expect(lone.some((x) => /Lightning/.test(x))).toBe(false);
    expect(at('Fire')).toMatchObject({ kind: 'match', goal: false });
    expect(at('Lightning')).toEqual(at('Fire'));
  });
});

// The same with two mods only a bone makes, which one item never holds together (2026-12-30).
describe('one of a group’s desecrated mods the plan keeps under another’s name', () => {
  const B = 'Body_Armours_str_dex', deflect = `${B}/Desecrated_DeflectDamageTaken`, crit = `${B}/Desecrated_ChanceToTakeCriticalStrike`;
  const req: SolveRequest & { kind: 'item' } = {
    kind: 'item', item: { ...white(B), rarity: 'rare', prefixes: [{ modId: `${B}/BaseSpirit`, tierDisplay: 5 }], suffixes: [] }, targets: [{ modId: `${B}/IncreasedLife`, tierDisplay: 6 }, { modId: deflect, tierDisplay: 1, slot: 1 }, { modId: crit, tierDisplay: 1, slot: 1 }], runes: [], spare: { prefixes: 2, suffixes: 2 },
  };
  const m = optimizeItemMarkov({ data, prices: shipped }, req.item, req.targets, { keepRoutes: true, restartCost: 50, spare: req.spare! });
  const armour = (id: string, junk: string[]): string => copyText(buildItemState(data, {
    baseId: B, level: 82, rarity: 'rare', prefixes: junk.map((x) => ({ modId: `${B}/${x}`, tierDisplay: 5 })), suffixes: [{ modId: id, tierDisplay: 1, desecrated: true }],
  }), 'Body Armours', true);

  it('is on the card of the one it is kept as', () => {
    const held = m.nodes.find((n) => !n.isGoal && n.present.length === 1 && n.desecratedTarget && n.junkPrefixes === 3 && n.junkSuffixes === 0)!;
    expect(held.present[0]!.text).toMatch(/Deflected|Critical Hit Chance against you/);
    const at = (id: string) => matchItem(data, [stageOf(req, m)], armour(id, ['BaseSpirit', 'LocalArmourAndEvasion', 'ThornsPhysicalDamage']));
    expect(at(crit)).toMatchObject({ kind: 'match' });
    expect(at(crit)).toEqual(at(deflect));
  });
});

// A Greater Essence on a ring whose Life is rolled already adds its own copy beside it. Part 2 counts one Life and draws the other
// as junk; the overlay counted two wanted mods, found no such card, and called every copy of part 2 part 1's finished item (2026-12-29).
describe('a wanted mod with an Essence’s copy of it beside it', () => {
  const rolled = 'Rings/IncreasedLife';
  const essence = 'Rings/Essence_IncreasedLife';
  const one: SolveRequest & { kind: 'item' } = {
    kind: 'item', item: white('Rings'), targets: [{ modId: rolled, tierDisplay: 4, slot: 1 }, { modId: essence, tierDisplay: 1, slot: 1 }], runes: [], spare: { prefixes: 2, suffixes: 3 },
  };
  const two: SolveRequest & { kind: 'item' } = {
    kind: 'item', item: { ...white('Rings'), rarity: 'rare', prefixes: [{ modId: rolled, tierDisplay: 4 }] }, targets: [{ modId: rolled, tierDisplay: 4 }, { modId: 'Rings/FireResistance', tierDisplay: 4 }], runes: [], spare: { prefixes: 2, suffixes: 2 },
  };
  const solve = (r: typeof one): EngineMarkovResult => optimizeItemMarkov({ data, prices: shipped }, r.item, r.targets, { keepRoutes: true, restartCost: 50, spare: r.spare! });
  const stages: MatchStage[] = [stageOf(one, solve(one)), stageOf(two, solve(two))];
  const goal = { stage: 0, key: stages[0]!.plans[0]!.nodes.find((n) => n.isGoal)!.key };

  it.each([['rolled first', [rolled, essence]], ['the Essence’s first', [essence, rolled]]])('is one wanted mod and one junk prefix in part 2 (%s)', (_, ids) => {
    const ring = copyText(buildItemState(data, { baseId: 'Rings', level: 82, rarity: 'rare', prefixes: ids.map((modId) => ({ modId, tierDisplay: 1 })), suffixes: [] }), 'Rings', true);
    const r = matchItem(data, stages, ring, goal);
    expect(r).toMatchObject({ kind: 'match', stage: 1, goal: false });
    const n = stages[1]!.plans[0]!.nodes.find((x) => r.kind === 'match' && x.key === r.key)!;
    expect([n.present.length, n.junkPrefixes, n.junkSuffixes]).toEqual([1, 1, 0]);
  });
});

describe('a craft a Flux may finish: which resistances end it (2026-12-26)', () => {
  const req: SolveRequest & { kind: 'item' } = { kind: 'item', item: white('Rings'), targets: [life, { modId: RES[0]!, tierDisplay: 5 }], runes: [] };
  const m = optimizeItemMarkov({ data, prices: shipped }, req.item, req.targets, { keepRoutes: true, restartCost: 50 });
  const stages: MatchStage[] = [stageOf(req, m)];
  const COLD = (locked = false) => `{ ${locked ? 'Fractured ' : ''}Suffix Modifier "of the Polar Bear" (Tier: 3) }\n+31% to Cold Resistance${locked ? ' (fractured)' : ''}`;
  const LIGHTNING = '{ Suffix Modifier "of the Maelstrom" (Tier: 3) }\n+31% to Lightning Resistance';
  const ends = (...suffixes: string[]): boolean => {
    const r = matchItem(data, stages, ['Item Class: Rings', 'Rarity: Rare', 'Doom Song', 'Gold Ring', '--------', 'Item Level: 82', '--------',
      '{ Prefix Modifier "Rotund" (Tier: 2) }', '+100 to maximum Life', ...suffixes, '--------'].join('\n'));
    return r.kind === 'match' && r.goal;
  };

  it('ends on another resistance, never on a fractured one or with one too many', () => {
    expect(m.flux).toBeDefined();
    expect(ends(COLD())).toBe(true);
    expect(ends(COLD(true))).toBe(false);
    expect(ends(COLD(), LIGHTNING)).toBe(false);
  });

  // The strip said "Done: your item has every mod this part wants" for a Cold Resistance, where Fire was asked for (2026-12-30).
  it('says which Flux the finished item still needs, and none where the resistance asked for is there', () => {
    const read = (suffix: string) => matchItem(data, stages, ['Item Class: Rings', 'Rarity: Rare', 'Doom Song', 'Gold Ring', '--------', 'Item Level: 82', '--------',
      '{ Prefix Modifier "Rotund" (Tier: 2) }', '+100 to maximum Life', suffix, '--------'].join('\n'));
    expect(read(COLD())).toMatchObject({ kind: 'match', goal: true, flux: { name: 'Blazing Flux', held: 'Rings/ColdResistance', wanted: 'Rings/FireResistance' } });
    const fire = read('{ Suffix Modifier "of the Volcano" (Tier: 3) }\n+31% to Fire Resistance');
    expect(fire).toMatchObject({ kind: 'match', goal: true });
    expect(fire).not.toHaveProperty('flux');
  });

  it('ends on another resistance where the one asked for shares its slot with its Essence copy (2026-12-30)', () => {
    const slotted = { ...req, targets: [life, { modId: RES[0]!, tierDisplay: 5, slot: 1 }, { modId: RES[0]!.replace('/', '/Essence_'), tierDisplay: 2, slot: 1 }] };
    // The essences dear, so the plan plays the Flux.
    const prices = { ...shipped, currency: { ...Object.fromEntries(Object.entries(shipped.currency).map(([k, v]) => [k, /essence/i.test(k) ? 5000 : v])), 'flux:fire': 1 } };
    const m1 = optimizeItemMarkov({ data, prices }, slotted.item, slotted.targets, { keepRoutes: true, restartCost: 50 });
    expect(data.mods.has(slotted.targets[2]!.modId)).toBe(true);
    expect(m1.flux).toBeDefined();
    const was = stages.splice(0, 1, stageOf(slotted, m1));
    try {
      expect(ends(COLD())).toBe(true);
      expect(ends(COLD(), LIGHTNING)).toBe(false);
    } finally { stages.splice(0, 1, ...was); }
  });

  it('never calls an item finished whose only resistance a Forgemark locked (2026-12-29)', () => {
    const held = { baseId: 'Rings', level: 82, rarity: 'rare' as const, prefixes: ['Rings/IncreasedMana', 'Rings/EvasionRating', life.modId].map((modId) => ({ modId, tierDisplay: 5 })), suffixes: ['Rings/Strength', 'Rings/Dexterity', 'Rings/Intelligence'].map((modId) => ({ modId, tierDisplay: 5 })) };
    const r1: SolveRequest & { kind: 'item' } = { kind: 'item', item: held, targets: [{ modId: RES[0]!, tierDisplay: 2 }], runes: [], spare: { prefixes: 3, suffixes: 2 } };
    const prices = { ...shipped, currency: { ...shipped.currency, 'forgemark:gold_perfect': 3 } };
    const m1 = optimizeItemMarkov({ data, prices }, r1.item, r1.targets, { keepRoutes: true, fractureOrb: true, restartCost: 660, spare: r1.spare! });
    expect(m1.flux).toBeDefined();
    const locked = copyText(buildItemState(data, { ...held, suffixes: [{ modId: RES[1]!, tierDisplay: 2, fractured: true }, ...held.suffixes.slice(1)] }), 'Rings', true);
    const r = matchItem(data, [stageOf(r1, m1)], locked, undefined);
    expect(r.kind === 'match' && r.goal).toBe(false);
  });

  it('ends beside a low roll in a free slot, never where the Flux could turn it or make two of one (2026-12-29)', () => {
    const FIRE = '{ Suffix Modifier "of the Volcano" (Tier: 3) }\n+31% to Fire Resistance';
    const low = (el: string, name: string): string => `{ Suffix Modifier "${name}" (Tier: 8) }\n+7% to ${el} Resistance`;
    const [lowCold, lowFire, lowLightning] = [low('Cold', 'of the Seal'), low('Fire', 'of the Whelpling'), low('Lightning', 'of the Cloud')];
    const roomy = { ...req, spare: { prefixes: 0, suffixes: 1 } };
    const m1 = optimizeItemMarkov({ data, prices: shipped }, roomy.item, roomy.targets, { keepRoutes: true, restartCost: 50, spare: roomy.spare });
    const was = stages.splice(0, 1, stageOf(roomy, m1));
    try {
      expect(m1.flux).toBeDefined();
      expect(ends(FIRE, lowCold)).toBe(true);
      expect(ends(COLD(), lowLightning)).toBe(false);
      expect(ends(COLD(), lowFire)).toBe(false);
      // The plan's own card for such an item wins above; with none drawn, the rule alone keeps it from reading as done.
      stages.splice(0, 1, stageOf(roomy, { ...m1, nodes: m1.nodes.filter((n) => n.isGoal || n.key.split(':')[1] === '0') }));
      expect(ends(FIRE, lowCold)).toBe(true);
      expect(ends(COLD(), lowLightning)).toBe(false);
      expect(ends(COLD(), lowFire)).toBe(false);
    } finally { stages.splice(0, 1, ...was); }
    expect(ends(FIRE, lowCold)).toBe(false);
  });
});

// Part 2 drawn from the item that finished part 1 knows that item's unwanted mods by side alone, so its cards call a Cold
// Resistance junk; the copy names it, and a Flux could turn it. No card matched, and the strip fell back to part 1 (2026-12-29).
describe('a resistance a Flux could use, on cards that draw it as junk', () => {
  const RESIST = 'Rings/LightningResistance';
  const one: SolveRequest & { kind: 'item' } = { kind: 'item', item: white('Rings'), targets: [life], runes: [], spare: { prefixes: 2, suffixes: 3 } };
  const two: SolveRequest & { kind: 'item' } = {
    kind: 'item', item: { ...white('Rings'), rarity: 'rare', prefixes: [life], suffixes: [{ modId: 'Rings/Dexterity', tierDisplay: 3 }] }, targets: [life, { modId: RESIST, tierDisplay: 5 }], runes: [],
  };
  const solve = (r: typeof one): EngineMarkovResult => optimizeItemMarkov({ data, prices: shipped }, r.item, r.targets, { keepRoutes: true, restartCost: 50, ...(r.spare ? { spare: r.spare } : {}) });
  const second = solve(two);
  const from = second.nodes.find((n) => n.isStart)!;
  const junk = { ...from, key: 'junk', isStart: false, junkSuffixes: 2 };
  const named = { ...junk, key: 'named', junkSuffixes: 1, present: [...from.present, { text: '+#% to Cold Resistance', type: 'suffix' as const, tier: 5 }] };
  const first = stageOf(one, solve(one));
  const goal = { stage: 0, key: first.plans[0]!.nodes.find((n) => n.isGoal)!.key };
  const ring = copyText(buildItemState(data, { baseId: 'Rings', level: 82, rarity: 'rare', prefixes: [life], suffixes: [{ modId: 'Rings/ColdResistance', tierDisplay: 3 }, { modId: 'Rings/Dexterity', tierDisplay: 3 }] }), 'Rings', true);
  const cardOf = (m: EngineMarkovResult) => {
    const r = matchItem(data, [first, stageOf(two, m)], ring, goal);
    return r.kind === 'match' && r.stage === 1 ? r.key : undefined;
  };

  it('is that card, and never where the part names the resistance', () => {
    expect(second.flux).toBeDefined();
    expect(cardOf({ ...second, nodes: [from, junk] })).toBe('junk');
    expect(cardOf({ ...second, nodes: [from, junk, named] })).toBe('named');
  });
});

// Part 2 began from Life and a junk suffix. Later, Life and a low Fire Resistance alone went back to that first card, as if the
// low roll were junk, where the plan has a card for the low roll itself, with another orb (2026-12-29).
describe('a low roll of a wanted mod, once the player is well into a part', () => {
  const targets = [life, { modId: 'Rings/FireResistance', tierDisplay: 3 }];
  const one: SolveRequest & { kind: 'item' } = { kind: 'item', item: white('Rings'), targets: [life], runes: [], spare: { prefixes: 2, suffixes: 3 } };
  const two: SolveRequest & { kind: 'item' } = { kind: 'item', item: { ...white('Rings'), rarity: 'rare', prefixes: [life], suffixes: [] }, targets, runes: [], spare: { prefixes: 2, suffixes: 2 } };
  const node = (key: string, junkSuffixes: number, low: boolean, over: object = {}) => ({
    key, rarity: 'rare', present: [{ text: data.mods.get(life.modId)!.text!, type: 'prefix' }], blocked: low ? [{ text: '+#% to Fire Resistance', type: 'suffix', tier: 3 }] : [],
    junkPrefixes: 0, junkSuffixes, isStart: false, isGoal: false, ...over,
  });
  const plan = (nodes: object[], edges: object[]) => ({ nodes, edges }) as unknown as EngineMarkovResult;
  const first = stageOf(one, plan([node('done', 0, false, { isGoal: true })], []));
  const second = stageOf(two, plan([node('start', 1, false, { isStart: true }), node('both', 1, true), node('low', 0, true)],
    ['start', 'low'].map((to) => ({ from: 'both', to, action: 'Annul', prob: 0.5 }))));
  const ring = copyText(buildItemState(data, { baseId: 'Rings', level: 82, rarity: 'rare', prefixes: [life], suffixes: [{ modId: 'Rings/FireResistance', tierDisplay: 6 }] }), 'Rings', true);

  it('is on its own card, also for the item that has just finished the part before', () => {
    expect(matchItem(data, [first, second], ring, { stage: 1, plan: 0, key: 'both' })).toMatchObject({ stage: 1, key: 'low' });
    // Nor does it stay on the card with junk alone, when a Chaos Orb traded that junk for the low roll.
    expect(matchItem(data, [first, second], ring, { stage: 1, plan: 0, key: 'start' })).toMatchObject({ stage: 1, key: 'low' });
    // The start's card says an Exalted Orb for the Fire Resistance, which the low one on the item blocks (2026-12-30).
    expect(matchItem(data, [first, second], ring, { stage: 0, plan: 0, key: 'done' })).toMatchObject({ stage: 1, key: 'low' });
    // Plain junk where the part has no card that names it: the page draws the part from an item whose junk it doesn't name.
    const unnamed = stageOf(two, plan([node('start', 1, false, { isStart: true })], []));
    expect(matchItem(data, [first, unnamed], ring, { stage: 0, plan: 0, key: 'done' })).toMatchObject({ stage: 1, key: 'start' });
  });
});

describe('two Whittling cards that look the same but for how low one mod sits', () => {
  const speed = { modId: 'Quivers/ProjectileSpeed', tierDisplay: 2 };
  const req: SolveRequest & { kind: 'item' } = { kind: 'item', item: white('Quivers'), targets: [speed], runes: [] };
  const base = { rarity: 'rare', present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, isStart: false, isGoal: false, lowJunk: { prefixes: 0, suffixes: 0, below: 44, under: [], lines: [44] } };
  // The far likelier card is the one the item is not on.
  const on = (nodes: object[], prefix: object): unknown => matchItem(data, [stageOf(req, { nodes: nodes.map((n) => ({ ...base, ...n })), edges: [] } as unknown as EngineMarkovResult)],
    copyText({ ...buildItemState(data, { baseId: 'Quivers', level: 82, rarity: 'rare', prefixes: [{ modId: 'Quivers/PhysicalDamage', tierDisplay: 1 }], suffixes: [] }), prefixes: [prefix] } as unknown as ItemState, 'Quivers', true));
  const mod = (modId: string, tier: { name: string }, desecrated = false): object => ({ modId, tierName: tier.name, fractured: false, crafted: false, ...(desecrated ? { desecrated: true } : {}) });
  const tierOf = (modId: string, low: boolean) => data.mods.get(modId)!.tiers.filter((t) => (t.ilvl < 44) === low).at(low ? 0 : -1)!;

  it("tells them apart by the bone's unwanted mod", () => {
    const [above, below] = [{ key: '2:0:1:0:1:2', junkPrefixes: 1, desecratedJunk: 'prefix' }, { key: '2:0:1:0:1:2~64', junkPrefixes: 1, desecratedJunk: 'prefix' }];
    const phys = 'Quivers/PhysicalDamage';
    expect(on([{ ...above }, { ...below, visitRate: 9 }], mod(phys, tierOf(phys, false), true))).toMatchObject({ key: above.key });
    expect(on([{ ...above, visitRate: 9 }, { ...below }], mod(phys, tierOf(phys, true), true))).toMatchObject({ key: below.key });
  });

  it('tells them apart by the low roll of a wanted mod', () => {
    const blocked = [{ text: data.mods.get(speed.modId)!.text!, type: 'prefix', tier: 2 }];
    const [above, below] = [{ key: '0:1:0:0:0:2', blocked }, { key: '0:1:0:0:0:2~512', blocked }];
    const tiers = data.mods.get(speed.modId)!.tiers;
    const lines = [tiers.at(-3)!.ilvl];
    const lowJunk = { ...base.lowJunk, below: lines[0], lines };
    expect(on([{ ...above, lowJunk }, { ...below, lowJunk, visitRate: 9 }], mod(speed.modId, tiers.at(-3)!))).toMatchObject({ key: above.key });
    expect(on([{ ...above, lowJunk, visitRate: 9 }, { ...below, lowJunk }], mod(speed.modId, tiers[0]!))).toMatchObject({ key: below.key });
  });
});

// "(21–26)% increased Energy Shield / +(25–40) to Stun Threshold" is one mod to a Ctrl+Alt+C copy. It was read twice all the
// same, and where two cards draw the item alike but for a resistance's name, the copy was "unsure" (2026-12-29).
describe('a Ctrl+Alt+C copy of a mod with two lines', () => {
  const speed = { modId: 'Boots_int/MovementVelocity', tierDisplay: 4 };
  const req: SolveRequest & { kind: 'item' } = { kind: 'item', item: white('Boots_int'), targets: [speed, { modId: 'Boots_int/LightningResistance', tierDisplay: 4 }], runes: [] };
  const m = optimizeItemMarkov({ data, prices: shipped }, req.item, req.targets, { keepRoutes: true, restartCost: 50 });
  const held = m.nodes.find((n) => n.isStart)!;
  const card = (el: string) => ({ ...held, key: el, isStart: false, rarity: 'rare' as const, junkPrefixes: 1, junkSuffixes: 0,
    present: [{ text: '#% increased Movement Speed', type: 'prefix' as const, tier: 4 }, { text: `+#% to ${el} Resistance`, type: 'suffix' as const, tier: 4 }] });
  const stages = [stageOf(req, { ...m, nodes: [card('Fire'), card('Cold')] })];
  const boots = copyText(buildItemState(data, {
    baseId: 'Boots_int', level: 82, rarity: 'rare', prefixes: [{ ...speed, tierDisplay: 1 }, { modId: 'Boots_int/LocalEnergyShieldAndStunThreshold', tierDisplay: 4 }], suffixes: [{ modId: 'Boots_int/ColdResistance', tierDisplay: 2 }],
  }), 'Boots_int', true);

  it('is never a question', () => {
    expect(m.flux).toBeDefined();
    expect(matchItem(data, stages, boots)).toMatchObject({ kind: 'match', sure: true });
  });
});

describe('a mod that comes fractured (the Essence of the Breach, 2026-12-26)', () => {
  it('keeps its place on the cards, though no Fracturing Orb of the plan locked it', () => {
    const breach = 'Rings/PerfectEssence_LocalMaximumQuality';
    const req: SolveRequest & { kind: 'item' } = {
      kind: 'item', item: { ...white('Rings'), rarity: 'rare', prefixes: [{ modId: 'Rings/IncreasedMana', tierDisplay: 6 }], suffixes: [] },
      targets: [{ modId: breach, tierDisplay: 1 }, life], spare: { prefixes: 1, suffixes: 3 }, runes: [],
    };
    const prices = { ...shipped, currency: { ...shipped.currency, [`essence:perfect:${breach}`]: 5 } };
    const { m, played } = playOut(req, prices, 40);
    expect(played.some((p) => p.item.prefixes.some((x) => x.modId === breach && x.fractured))).toBe(true);
    const t = follow(data, req, m, played, 'Rings', true);
    expect(t.wrong).toEqual([]);
    expect(t.exact).toBeGreaterThan(0);
  }, 300_000);
});

// The marks on a mod that is in a wanted mod's way (2026-12-27), on items a play-out seldom or never lands on.
describe('a wanted resistance, or its Essence’s, on cards of their own', () => {
  const rolled = { modId: 'Belts/FireResistance', tierDisplay: 4, slot: 1 }, essence = { modId: 'Belts/Essence_FireResistance', tierDisplay: 1, slot: 1 };
  const req: SolveRequest & { kind: 'item' } = { kind: 'item', item: white('Belts'), runes: [], spare: { prefixes: 3, suffixes: 0 },
    targets: [rolled, essence, { modId: 'Belts/ColdResistance', tierDisplay: 4, slot: 2 }, { modId: 'Belts/Essence_ColdResistance', tierDisplay: 1, slot: 2 },
      { modId: 'Belts/LightningResistance', tierDisplay: 4, slot: 3 }, { modId: 'Belts/Essence_LightningResistance', tierDisplay: 1, slot: 3 }] };
  const m = optimizeItemMarkov({ data, prices: loadFrozenPrices() }, req.item, req.targets, { keepRoutes: true, restartCost: 660, spare: req.spare! });
  const one = m.nodes.filter((n) => !n.isGoal && n.rarity === 'rare' && n.present.length === 1 && n.blocked.length === 0 && /Fire/.test(n.present[0]!.text) && !n.desecratedJunk && !n.desecratedTarget);

  it('is on the card that says which of the two it is', () => {
    const pairs = one.filter((n) => one.some((x) => x !== n && x.junkPrefixes === n.junkPrefixes && x.junkSuffixes === n.junkSuffixes));
    expect(pairs.length).toBeGreaterThan(1);
    for (const n of pairs) {
      const junk = (ids: readonly string[], k: number) => ids.slice(0, k).map((id) => ({ modId: `Belts/${id}`, tierDisplay: 1 }));
      const text = copyText(buildItemState(data, { baseId: 'Belts', level: 82, rarity: 'rare', prefixes: junk(['IncreasedLife', 'IncreasedMana', 'PhysicalDamageReductionRating'], n.junkPrefixes),
        suffixes: [n.present[0]!.essence ? essence : rolled, ...junk(['Strength', 'ChaosResistance'], n.junkSuffixes)] }), 'Belts', true);
      expect(matchItem(data, [stageOf(req, m)], text), n.key).toMatchObject({ kind: 'match', key: n.key });
    }
  });
});

describe('a plain copy whose numbers two tiers of a wanted mod roll', () => {
  // "Adds 4 to 8 Physical Damage to Attacks" is a quiver's tier 6 (4–6 to 8–11) or its tier 7 (2–4 to 5–8).
  const req: SolveRequest & { kind: 'item' } = { kind: 'item', item: white('Quivers'), runes: [], spare: { prefixes: 1, suffixes: 2 },
    targets: [{ modId: 'Quivers/PhysicalDamage', tierDisplay: 6 }, { modId: 'Quivers/IncreasedAttackSpeed', tierDisplay: 4 }] };
  const m = optimizeItemMarkov({ data, prices: simple({}) }, req.item, req.targets, { keepRoutes: true, restartCost: 50, spare: req.spare! });
  const quiver = (advanced: boolean) => copyText(buildItemState(data, { baseId: 'Quivers', level: 82, rarity: 'rare', prefixes: [{ modId: 'Quivers/PhysicalDamage', tierDisplay: 6 }], suffixes: [] }), 'Quivers', advanced)
    .replace(/Adds .* Physical/, 'Adds 4 to 8 Physical');

  it('is never surely the low roll', () => {
    const named = matchItem(data, [stageOf(req, m)], quiver(true));
    expect(m.nodes.find((n) => named.kind === 'match' && n.key === named.key)!.present).toHaveLength(1);
    const plain = matchItem(data, [stageOf(req, m)], quiver(false));
    expect(plain.kind === 'unsure' || (plain.kind === 'match' && !plain.sure)).toBe(true);
  });
});

describe('two wanted mods with the same words, a prefix and a suffix', () => {
  // "#% increased Rarity of Items found" is both on a ring: one with the suffix alone was called finished (2026-12-29).
  const pre = { modId: 'Rings/ItemFoundRarityIncreasePrefix', tierDisplay: 3 }, suf = { modId: 'Rings/ItemFoundRarityIncrease', tierDisplay: 3 };
  const req: SolveRequest & { kind: 'item' } = { kind: 'item', item: white('Rings'), targets: [pre, suf], runes: [], spare: { prefixes: 1, suffixes: 1 } };
  const m = optimizeItemMarkov({ data, prices: simple({ fracturing: 2, desecrate: 1 }) }, req.item, req.targets, { keepRoutes: true, fractureOrb: true, restartCost: 50, spare: req.spare! });
  const rolled = optimizeItemMarkov({ data, prices: simple({}) }, req.item, req.targets, { keepRoutes: true, restartCost: 50, spare: req.spare! });
  const on = (prefixes: ExistingItem['prefixes'], suffixes: ExistingItem['suffixes']) => {
    const r = matchItem(data, [stageOf(req, rolled)], copyText(buildItemState(data, { baseId: 'Rings', level: 82, rarity: 'rare', prefixes, suffixes }), 'Rings', true));
    return r.kind === 'match' ? { goal: r.goal, sides: r.goal ? [] : rolled.nodes.find((n) => n.key === r.key)!.present.map((x) => x.type) } : r;
  };

  it('is finished with both on it, never with one', () => {
    expect(on([pre], [suf])).toMatchObject({ goal: true });
    expect(on([], [suf])).toMatchObject({ goal: false, sides: ['suffix'] });
    expect(on([pre], [])).toMatchObject({ goal: false, sides: ['prefix'] });
  });

  it('knows which of the two is locked, and so do the cards', () => {
    // On a card with a junk mod too many, so not the finished one: the prefix was drawn gold on both (2026-12-29).
    const both = m.nodes.filter((n) => !n.isGoal && n.fracturedTarget !== undefined && n.present.length === 2);
    expect(both.length).toBeGreaterThan(0);
    for (const n of both) {
      expect(n.present.filter((x) => isLocked(n, x)).map((x) => x.type)).toEqual([n.fracturedSide]);
      const lock = (t: ItemModInput, side: 'prefix' | 'suffix') => [{ ...t, ...(n.fracturedSide === side ? { fractured: true } : {}) }];
      const junk = (ids: readonly string[], k: number) => ids.slice(0, k).map((id) => ({ modId: `Rings/${id}`, tierDisplay: 1 }));
      if (n.desecratedTarget || n.desecratedJunk) continue;
      const got = matchItem(data, [stageOf(req, m)], copyText(buildItemState(data, { baseId: 'Rings', level: 82, rarity: 'rare',
        prefixes: [...lock(pre, 'prefix'), ...junk(['IncreasedLife', 'IncreasedMana'], n.junkPrefixes)], suffixes: [...lock(suf, 'suffix'), ...junk(['Strength', 'Dexterity'], n.junkSuffixes)] }), 'Rings', true));
      expect(got).toMatchObject({ kind: 'match', key: n.key });
    }
  });

  it('goes on from the card the player was on with a plain copy, which names no side', () => {
    const req3: SolveRequest & { kind: 'item' } = { ...req, targets: [pre, { ...suf, tierDisplay: 2 }, { modId: 'Rings/IncreasedLife', tierDisplay: 4 }] };
    const plan = optimizeItemMarkov({ data, prices: simple({}) }, req3.item, req3.targets, { keepRoutes: true, restartCost: 50, spare: req3.spare! });
    const ring = (advanced: boolean, also: ExistingItem['suffixes']) => copyText(buildItemState(data, { baseId: 'Rings', level: 82, rarity: 'rare', prefixes: [{ modId: 'Rings/IncreasedLife', tierDisplay: 2 }], suffixes: [{ ...suf, tierDisplay: 2 }, ...also] }), 'Rings', advanced);
    const was = matchItem(data, [stageOf(req3, plan)], ring(true, []));
    const next = matchItem(data, [stageOf(req3, plan)], ring(true, [{ modId: 'Rings/Strength', tierDisplay: 5 }]), was as never);
    expect(next.kind).toBe('match');
    expect(matchItem(data, [stageOf(req3, plan)], ring(false, [{ modId: 'Rings/Strength', tierDisplay: 5 }]), was as never)).toMatchObject({ kind: 'match', key: (next as { key: string }).key, sure: false });
  });

  it('knows a low roll of one beside the other', () => {
    const low: SolveRequest & { kind: 'item' } = { ...req, targets: [{ ...pre, tierDisplay: 1 }, { ...suf, tierDisplay: 1 }] };
    const plan = optimizeItemMarkov({ data, prices: simple({}) }, low.item, low.targets, { keepRoutes: true, restartCost: 50, spare: low.spare! });
    const ring = copyText(buildItemState(data, { baseId: 'Rings', level: 82, rarity: 'rare', prefixes: [{ ...pre, tierDisplay: 1 }], suffixes: [suf] }), 'Rings', true);
    const r = matchItem(data, [stageOf(low, plan)], ring);
    const n = plan.nodes.find((x) => r.kind === 'match' && x.key === r.key)!;
    expect([n.isGoal, n.present.map((x) => x.type), n.blocked.map((x) => x.type)]).toEqual([false, ['prefix'], ['suffix']]);
  });
});

describe('a mod in the way of a wanted one, desecrated or fractured', () => {
  const itemOf = (req: SolveRequest & { kind: 'item' }) => buildItemState(data, req.item);

  it('knows the held item the plan starts from, whose desecrated mod blocks two wanted attributes', () => {
    const req: SolveRequest & { kind: 'item' } = {
      kind: 'item', runes: [], targets: ['Rings/Strength', 'Rings/Dexterity'].map((modId) => ({ modId, tierDisplay: 6 })),
      item: { ...white('Rings'), rarity: 'rare', suffixes: [{ modId: 'Rings/Desecrated_Strength_2', tierDisplay: 1, desecrated: true }] },
    };
    const m = optimizeItemMarkov({ data, prices: simple({}) }, req.item, req.targets, { keepRoutes: true });
    const start = m.nodes.find((n) => n.isStart)!;
    expect(start.obstacles).toHaveLength(1);
    expect(matchItem(data, [stageOf(req, m)], copyText(itemOf(req), 'Rings', true))).toMatchObject({ kind: 'match', key: start.key });
  });

  it('tells a wand whose blocking mod the Fracturing Orb locked from one where it is not locked', () => {
    const fire = 'Wands/GlobalIncreaseFireSpellSkillGemLevelWeapon';
    const any = (modId: string) => ({ modId, tierDisplay: data.mods.get(modId)!.tiers.length });
    const req: SolveRequest & { kind: 'item' } = { kind: 'item', item: white('Wands'), targets: [fire, cast, crit].map(any), runes: [] };
    const m = optimizeItemMarkov({ data, prices: simple({ fracturing: 2 }) }, req.item, req.targets, { keepRoutes: true, fractureOrb: true, restartCost: 50 });
    const fireText = data.mods.get(fire)!.text;
    const dead = m.nodes.find((n) => !n.isRestart && n.fracturedTarget === fireText && n.blocked.some((x) => x.text === fireText))!;
    expect(dead).toMatchObject({ junkPrefixes: 1, junkSuffixes: 0 });
    const wand = (fractured: boolean): string => copyText(buildItemState(data, {
      baseId: 'Wands', level: 82, rarity: 'rare', suffixes: [any(cast), any(crit)],
      prefixes: [{ modId: 'Wands/GlobalIncreaseLightningSpellSkillGemLevelWeapon', tierDisplay: 1, fractured }, { modId: 'Wands/IncreasedMana', tierDisplay: 3 }],
    }), 'Wands', true);
    expect(matchItem(data, [stageOf(req, m)], wand(true))).toMatchObject({ kind: 'match', key: dead.key });
    const loose = matchItem(data, [stageOf(req, m)], wand(false));
    expect(loose.kind).toBe('match');
    expect(loose).not.toMatchObject({ key: dead.key });
  });
});

describe('what the overlay does with a copy that is not a step of the plan', () => {
  // Maximum Mana, not Spell Damage: 1.0's "more Spell Damage" has no wording yet in the other languages' game text
  // (data/i18n/game), and the German copy below needs one. The Spell Damage and Mana hybrid prints a Mana line too.
  const mana = 'Wands/IncreasedMana';
  const req: SolveRequest & { kind: 'item' } = { kind: 'item', item: white('Wands'), targets: [{ modId: mana, tierDisplay: 4 }, { modId: cast, tierDisplay: 5 }], runes: [] };
  const m = optimizeItemMarkov({ data, prices: shipped }, req.item, req.targets, { keepRoutes: true, restartCost: 0 });
  const stages = [stageOf(req, m)];
  const head = (cls: string, base: string, rarity = 'Rare') => `Item Class: ${cls}\nRarity: ${rarity}\nDoom Song\n${base}\n--------\nItem Level: 82\n--------\n`;

  it('ignores text that is not an item, and items of another base', () => {
    expect(matchItem(data, stages, 'hello there')).toEqual({ kind: 'none' });
    expect(matchItem(data, stages, `${head('Rings', 'Gold Ring')}+20 to maximum Life\n--------`)).toEqual({ kind: 'other' });
  });

  it('takes a Genesis Tree ring for the plan’s own before and after a tree mod is on it', () => {
    // Nothing on a ring says the tree grew it: without a tree mod it reads as a plain ring, and was "not yours".
    const caster = 'Rings_genesis_caster';
    const spell: SolveRequest & { kind: 'item' } = { kind: 'item', item: white(caster), targets: [{ modId: `${caster}/SpellDamage`, tierDisplay: 8 }], runes: [] };
    const plan = optimizeItemMarkov({ data, prices: shipped }, spell.item, spell.targets, { keepRoutes: true, restartCost: 0 });
    const ring = [stageOf(spell, plan)];
    const white0 = matchItem(data, ring, 'Item Class: Rings\nRarity: Normal\nGold Ring\n--------\nItem Level: 82\n--------');
    expect(white0).toMatchObject({ kind: 'match', key: plan.nodes.find((n) => n.isStart)!.key });
    expect(matchItem(data, ring, `${head('Rings', 'Gold Ring')}+20 to maximum Life\n--------`).kind).not.toBe('other');
    expect(matchItem(data, ring, `${head('Rings', 'Gold Ring')}31% increased Spell Damage\n--------`)).toMatchObject({ kind: 'match', goal: true });
    expect(matchItem(data, ring, `${head('Amulets', 'Gold Amulet')}+20 to maximum Life\n--------`)).toEqual({ kind: 'other' });
  }, 300_000);

  it('waits for a Desecration to be revealed', () => {
    expect(matchItem(data, stages, `${head('Wands', 'Acrid Wand')}Unrevealed Desecrated Modifier\n--------`).kind).toBe('unrevealed');
  });

  it('says a white base is the start, and a finished wand is the goal', () => {
    const start = matchItem(data, stages, `Item Class: Wands\nRarity: Normal\nAcrid Wand\n--------\nItem Level: 82\n--------`);
    expect(start).toMatchObject({ kind: 'match', key: m.nodes.find((n) => n.isStart)!.key, sure: true });
    const done = matchItem(data, stages, `${head('Wands', 'Acrid Wand')}{ Prefix Modifier "Mazarine" (Tier: 2) }\n+140 to maximum Mana\n{ Suffix Modifier "of Finesse" (Tier: 1) }\n29% increased Cast Speed\n--------`);
    expect(done).toMatchObject({ kind: 'match', goal: true, sure: true });
  });

  // "Your item is on this card" stood over the next orb for an item no orb can change (2026-12-29).
  it('says a corrupted or mirrored item can be changed no more, unless it is the finished one', () => {
    const wand = `${head('Wands', 'Acrid Wand')}{ Prefix Modifier "Mazarine" (Tier: 2) }\n+140 to maximum Mana\n--------\n`;
    expect(matchItem(data, stages, wand).kind).not.toBe('dead');
    for (const flag of ['Corrupted', 'Mirrored']) expect(matchItem(data, stages, `${wand}${flag}\n--------`)).toEqual({ kind: 'dead' });
    const done = `${wand.slice(0, wand.lastIndexOf('\n--------'))}\n{ Suffix Modifier "of Finesse" (Tier: 1) }\n29% increased Cast Speed\n--------\nCorrupted`;
    expect(matchItem(data, stages, done)).toMatchObject({ kind: 'match', goal: true });
  });

  it('calls an item no card looks like "not in the plan", naming what it holds that the plan has no place for', () => {
    // Three junk prefixes beside the wanted ones: the plan never lets a wand get there.
    const off = matchItem(data, stages, `${head('Wands', 'Acrid Wand')}{ Prefix Modifier "Mazarine" (Tier: 2) }\n+140 to maximum Mana\n{ Prefix Modifier "Flamebound" (Tier: 1) }\nGain 29% of Damage as Extra Fire Damage\n{ Prefix Modifier "Sorceror's" (Tier: 1) }\n+3 to Level of all Spell Skills\n{ Suffix Modifier "of Finesse" (Tier: 1) }\n29% increased Cast Speed\n{ Suffix Modifier "of Bliss" (Tier: 3) }\n40% increased Mana Regeneration Rate\n{ Suffix Modifier "of the Apt" (Tier: 4) }\n20% reduced Attribute Requirements\n--------`);
    expect(off.kind).toBe('off');
  });

  // The overlay page reads a copy from a game client in the page's language as the paste box does (itemTextLang.ts):
  // until 2026-12-11 its "Item Class:" check turned every such copy away before the reader saw it.
  it('reads a copy from a game client in the page’s language as the English one', () => {
    const game = de as ItemGameData;
    const w = game.item!;
    const say = makeTextTranslator(game, undefined);
    const mod = (line: string): string => say.mod(line)!.replace(/\u2060/g, '').replace(/\u2011/g, '-');
    const wand = game.names['Acrid Wand']!;
    setItemReader(makeItemReader(game));
    try {
      const start = matchItem(data, stages, `${w.itemClass}: Zauberstäbe\n${w.rarity}: ${w.normal}\n${wand}\n--------\n${w.itemLevel}: 82\n--------`);
      expect(start).toMatchObject({ kind: 'match', key: m.nodes.find((n) => n.isStart)!.key, sure: true });
      const done = matchItem(data, stages, `${w.itemClass}: Zauberstäbe\n${w.rarity}: ${w.rare}\nDoom Song\n${wand}\n--------\n${w.itemLevel}: 82\n--------\n`
        + `{ ${w.prefix} "Mazarin" (${w.tier}: 2) }\n${mod('+140 to maximum Mana')}\n{ ${w.suffix} "der Finesse" (${w.tier}: 1) }\n${mod('29% increased Cast Speed')}\n--------`);
      expect(done).toMatchObject({ kind: 'match', goal: true, sure: true });
      // A plain copy of the same wand: Mana is a line the Spell Damage and Mana hybrid prints too, so the
      // card is the likeliest, not a certain one, as on an English copy. The reader writes its lines in lower case.
      const plain = (head: string, spellLine: string, castLine: string) => matchItem(data, stages, `${head}${spellLine}\n${castLine}\n--------`);
      const english = plain('Item Class: Wands\nRarity: Rare\nDoom Song\nAcrid Wand\n--------\nItem Level: 82\n--------\n', '+140 to maximum Mana', '29% increased Cast Speed');
      expect(english).toMatchObject({ kind: 'match', goal: true, sure: false });
      const german = plain(`${w.itemClass}: Zauberstäbe\n${w.rarity}: ${w.rare}\nDoom Song\n${wand}\n--------\n${w.itemLevel}: 82\n--------\n`,
        mod('+140 to maximum Mana'), mod('29% increased Cast Speed'));
      expect(german).toEqual(english);
    } finally {
      setItemReader(undefined);
    }
  });
});

// "Any 2 of Fire, Cold, Lightning", each rolled or from an Essence: a second copy of Fire is no second resistance. The overlay
// reads it as the plan's cards draw it, one wanted mod and one in the way (2026-12-29).
describe('an Essence’s copy beside the rolled one, in a group that needs two', () => {
  const g = ['Fire', 'Cold', 'Lightning'].flatMap((e): SolveRequest['targets'][number][] => {
    const modId = `Rings/${e}Resistance`;
    return [{ modId, tierDisplay: 4, slot: 1, need: 2 }, { modId: `Rings/Essence_${e}Resistance`, tierDisplay: 1, slot: 1, need: 2, copyOf: modId }];
  });
  const req: SolveRequest & { kind: 'item' } = { kind: 'item', item: { ...white('Rings'), rarity: 'rare', suffixes: [g[0]!, g[1]!].map(({ modId, tierDisplay }) => ({ modId, tierDisplay })) }, targets: g, runes: [], spare: { prefixes: 3, suffixes: 1 } };
  const m = optimizeItemMarkov({ data, prices: shipped }, req.item, req.targets, { keepRoutes: true, restartCost: 50, spare: req.spare! });
  const ring = (...ids: string[]): string => copyText(buildItemState(data, { baseId: 'Rings', level: 82, rarity: 'rare', prefixes: [], suffixes: ids.map((x) => ({ modId: `Rings/${x}Resistance`, tierDisplay: 1 })) }), 'Rings', true);

  it('is the card with one of the two, not the finished item', () => {
    const start = m.nodes.find((n) => n.isStart)!;
    expect([start.present.length, start.obstacles?.length]).toEqual([1, 1]);
    for (const both of [ring('Fire', 'Essence_Fire'), ring('Essence_Fire', 'Fire')]) expect(matchItem(data, [stageOf(req, m)], both)).toMatchObject({ kind: 'match', goal: false, key: start.key });
    expect(matchItem(data, [stageOf(req, m)], ring('Fire', 'Essence_Cold'))).toMatchObject({ kind: 'match', goal: true });
    expect(matchItem(data, [stageOf(req, m)], ring('Fire', 'Essence_Fire', 'Cold'))).toMatchObject({ kind: 'match', goal: true });
  });
});
