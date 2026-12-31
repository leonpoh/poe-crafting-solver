// THE CARDS AGAINST THE SIMULATOR'S DICE, for every move a plan makes. The item on a card is made for real, the card's move is played
// on it with the emulator's own functions (emulate.ts), and every item it can leave is counted. The card's results have to be those
// items at those chances. The plan knows how many junk mods an item holds, not which: the item is made with each junk it could hold,
// as likely as an orb rolls it, so a card with junk is right to within a few percent and one without is right to the last digit.
import { fluxRoute } from '../../packages/optimizer/src/flux.ts';
import { boneAllIn } from '../../packages/engine/src/bone.ts';
import { addDraws, desecrationCandidates, moveOutcomes, type BoneCandidate, type EmuMove } from '../../packages/engine/src/emulate.ts';
import { forgemarkFloor } from '../../packages/engine/src/forgemarks.ts';
import { limitsOf, sideCap } from '../../packages/engine/src/item.ts';
import { excluded, familiesOf, floorFor, itemFamilies } from '../../packages/engine/src/pool.ts';
import { abyssMarkFloor } from '../../packages/engine/src/probability.ts';
import { CATALYST_BY_ID, omenMultiplier } from '../../packages/engine/src/quality.ts';
import { ALLOWED_PREFIX_MOD, ALLOWED_SUFFIX_MOD, comesFractured, markFractured } from '../../packages/engine/src/comesFractured.ts';
import { withRunes } from '../../packages/engine/src/runes.ts';
import type { ItemState, Mod, PatchData, PlacedMod } from '../../packages/engine/src/types.ts';
import { rerollLines } from '../../packages/optimizer/src/markovRoute.ts';
import { CONTEMPT_TARGET, type McAction } from '../../packages/optimizer/src/markovActions.ts';
import { FRAC_MULTI_DEAD, craftedTargetOf, extraOn, flagLowOf, blockedLowOf, decodeState, flaggedTarget, fracJunkSide, FRAC_FLAGGED_JUNK, has, isPend, lockedTargets, lowAt, secondCopies, tracksBlocked, type McState, type StateKey } from '../../packages/optimizer/src/markovState.ts';
import { toTierTargets } from '../lib/engineMap.ts';
import type { Engine } from '../lib/engine.ts';
import type { EngineMarkovResult, EnginePolicyNode } from '../lib/engineTypes.ts';
import type { SolveRequest } from '../lib/solve.ts';
import { finishReader } from '../simple/realFinish.ts';
import { numberless } from '../simple/lowRoll.ts';
import { modWords } from '../simple/words.ts';
import type { ReadCard } from './readCards.ts';

type Side = 'prefix' | 'suffix';
const SIDES = ['prefix', 'suffix'] as const;
export interface DiceReport { checked: number; exact: number; readonly skipped: Map<string, number>; readonly byMove: Map<string, number>; readonly wrong: string[]; readonly said: string[] }

/** A move's name without its numbers, for counting. */
export const kindOf = (a: McAction): string => {
  if (a.currency === 'lock') return `lock ${kindOf(a.orb)}${a.else ? ` or ${kindOf(a.else)}` : ''}`;
  const x = a as Record<string, unknown>;
  return [a.currency, ...['side', 'strength', 'double', 'light', 'whittle', 'ancient', 'gnawed', 'boss', 'echoes', 'mark', 'altered', 'via'].filter((k) => x[k]).map((k) => (x[k] === true ? k : String(x[k]))),
    ...(x.catalyst ? ['catalyst'] : []), ...((x.alsoOn as unknown[] | undefined)?.length ? [`with ${(x.alsoOn as unknown[]).length} more`] : []), ...(x.over !== undefined ? ['full'] : [])].join(' ');
};

export function cardsAgainstDice(engine: Engine, req: Extract<SolveRequest, { kind: 'lab' }>, m: EngineMarkovResult, cards: Iterable<ReadCard>, o: { perMove?: number; draws?: number; only?: string } = {}): DiceReport {
  const report: DiceReport = { checked: 0, exact: 0, skipped: new Map(), byMove: new Map(), wrong: [], said: [] };
  const t = m.routes;
  if (!t) return report;
  const skip = (why: string): void => { report.skipped.set(why, (report.skipped.get(why) ?? 0) + 1); };
  const at = 'item' in req.from ? { baseId: req.from.item.baseId, level: req.from.item.level } : req.from;
  const base = withRunes(engine.data.bases.get(at.baseId)!, req.runes ?? []);
  const mods = new Map(engine.data.mods), data: PatchData = { ...engine.data, mods };
  const minOf = new Map(toTierTargets(engine.data, req.targets).map((x) => [x.modId, x.minTierIndex ?? 0]));
  // The resistances a Flux turns into the wanted one, at the tiers that turn into its tier.
  for (const x of fluxRoute(engine.data, { base, level: at.level, rarity: 'normal', prefixes: [], suffixes: [] }, [...base.pools.normal.prefixes, ...base.pools.normal.suffixes], toTierTargets(engine.data, req.targets), engine.prices)?.targets ?? []) if (!minOf.has(x.modId)) minOf.set(x.modId, x.minTierIndex ?? 0);
  const obstacle = (i: number): boolean => has(t.obstacles.prefix, i) || has(t.obstacles.suffix, i);
  const P = t.positions.map((ids, i) => {
    const all = ids.map((id) => engine.data.mods.get(id)!);
    return { i, ids, mod: all[0]!, side: all[0]!.type, junk: obstacle(i), fams: new Set(all.flatMap(familiesOf)), text: ids.map((id) => engine.data.mods.get(id)?.text ?? id).join(' or ') };
  });
  const LINES = t.whittleLines ?? [], K = LINES.length;
  const indexOf = new Map(t.keys.map((k, i) => [k as string, i]));
  const twins = finishReader(engine, m)?.twins;
  // A mod the plan can't tell from others is the class of them.
  const name = (text: string): string => twins?.get(modWords(text))?.join('|') ?? modWords(text);

  // ── Items as words: what a card draws and what the dice leave are compared by these ──
  interface Seen { rarity: string; want: string[]; low: string[]; way: string[]; jp: number; js: number; bone: string; lock: string; mark: boolean; held: string; made: string; lo?: string }
  const sig = (x: Seen): string => `${x.rarity} [${x.want.sort().join(' + ')}] low[${x.low.sort().join(' + ')}] way[${x.way.sort().join(' + ')}] ${x.jp}P${x.js}S${x.bone ? ` bone:${x.bone}` : ''}${x.lock ? ` lock:${x.lock}` : ''}${x.mark ? ' mark' : ''}${x.made ? ` made:${x.made}` : ''}`;
  /** With how low its junk sits, on a plan with the Omen of Whittling: another state, at another cost, that a card may draw the same. */
  const full = (x: Seen): string => sig(x) + (x.lo ? `§${x.lo}` : '');
  const finished = (want: readonly string[], left = ''): string => `DONE [${[...want].sort().join(' + ')}]${left}`;
  const ofNode = (n: EnginePolicyNode): Seen => ({
    rarity: n.rarity, want: n.present.map((x) => name(x.text) + (x.essence ? '(e)' : '')), low: n.blocked.map((x) => name(x.text)), way: (n.obstacles ?? []).map((x) => modWords(x.text)),
    jp: n.junkPrefixes, js: n.junkSuffixes, bone: n.desecratedTarget !== undefined ? name(n.desecratedTarget) : n.desecratedJunk ?? '',
    lock: [...(n.fracturedTarget !== undefined ? [name(n.fracturedTarget) + (n.fracturedMade ? '(e)' : '')] : []), ...(n.fracturedAlso ?? []).map(name)].sort().join(',') || (n.fracturedJunk ?? (decodeState(n.key as StateKey).frac === FRAC_MULTI_DEAD ? 'dead' : '')), mark: n.abyssMark === true, held: '',
    made: n.allowedMod ? `room ${n.allowedMod}` : n.craftedJunk ? `other ${n.craftedJunk}` : n.craftedTarget ? name(n.craftedTarget.text) : '',
  });
  const isEssence = (mod: Mod): boolean => mod.source === 'essence' || mod.source === 'perfect_essence';
  /** The position a mod fills or blocks. */
  const readMod = (p: PlacedMod): { as: 'want' | 'low' | 'way' | 'junk'; i: number } => {
    const id = p.modId.split('#')[0]!, mod = mods.get(p.modId)!;
    const made = /#low(\d+)$/.exec(p.modId);
    if (made) return { as: 'low', i: Number(made[1]) };
    if (p.modId.includes('#')) return { as: 'junk', i: -1 };
    const own = P.find((x) => x.ids.includes(id));
    if (own) return own.junk ? { as: 'way', i: own.i } : { as: mod.tiers.findIndex((y) => y.name === p.tierName) >= (minOf.get(id) ?? 0) ? 'want' : 'low', i: own.i };
    const hit = P.filter((x) => !x.junk && x.side === mod.type && familiesOf(mod).some((f) => x.fams.has(f)));
    // One family for the rolled mod and a Perfect Essence's like it (a staff's levels of Spell Skills): the plan calls another of it a low roll of the rolled one.
    const low = hit.length === 1 ? hit[0] : hit.filter((x) => !isEssence(x.mod)).length === 1 ? hit.find((x) => !isEssence(x.mod)) : undefined;
    return low ? { as: 'low', i: low.i } : { as: 'junk', i: -1 };
  };
  const ofItem = (it: ItemState, mark = false): Seen => {
    const s: Seen = { rarity: it.rarity, want: [], low: [], way: [], jp: 0, js: 0, bone: '', lock: '', mark, held: '', made: '' };
    const locks: string[] = [], lo: string[] = [];
    const twice = secondCopies([...it.prefixes, ...it.suffixes].map(readMod).reduce((x, r) => (r.as === 'want' ? x | (1 << r.i) : x), 0), t.copies ?? []);
    for (const side of SIDES) for (const p of it[side === 'prefix' ? 'prefixes' : 'suffixes']) {
      // An emotion's mod that nobody asked for sits outside the junk counts.
      if (p.modId === ALLOWED_PREFIX_MOD || p.modId === ALLOWED_SUFFIX_MOD) { s.made = `room ${side}`; continue; }
      const { as, i } = readMod(p);
      if (p.crafted === true && i < 0) { s.made = `other ${side}`; continue; }
      if (p.crafted === true) s.made = name(P[i]!.text);
      const said = as === 'want' || as === 'low' ? name(P[i]!.text) : side;
      if (as === 'want' && has(twice, i)) s.way.push(modWords(P[i]!.text));
      else if (as === 'want') s.want.push(said + (isEssence(P[i]!.mod) ? '(e)' : ''));
      else if (as === 'low') s.low.push(said);
      else if (as === 'way') s.way.push(modWords(P[i]!.text));
      else if (side === 'prefix') s.jp++; else s.js++;
      const boned = p.desecrated === true || mods.get(p.modId)!.source === 'desecrated';
      if (boned) s.bone = said;
      const line = LINES.findIndex((l) => mods.get(p.modId)!.tiers.find((x) => x.name === p.tierName)!.ilvl < l);
      if (line >= 0 && as === 'junk') lo.push(`${boned ? 'bone' : side}${line}`);
      if (line >= 0 && as === 'low' && tracksBlocked(K, P.length)) lo.push(`low${i}:${line}`);
      // One that always comes fractured is drawn locked, and the plan keeps no lock for it.
      if (p.fractured && !comesFractured(mods.get(p.modId)!)) locks.push(as === 'way' ? modWords(P[i]!.text) : said + (i >= 0 && isEssence(P[i]!.mod) ? '(e)' : ''));
    }
    // Several marks reforged together: every lock a wanted mod, or the item is given up on, whatever they made.
    const dead = locks.length > 1 && [...it.prefixes, ...it.suffixes].some((p) => p.fractured && !comesFractured(mods.get(p.modId)!) && readMod(p).as !== 'want');
    s.lock = dead ? 'dead' : locks.sort().join(','); s.lo = lo.sort().join(',');
    return s;
  };
  /** The plan's cost from an item, by its words: which offer of a bone is kept hangs on it. */
  const costOf = new Map<string, number>();
  const loOf = (st: McState): string => {
    if (!K) return '';
    const f = flagLowOf(st.lo, K);
    return [...SIDES.flatMap((side) => LINES.flatMap((_, b) => Array<string>(lowAt(st.lo, K, side, b)).fill(`${side}${b}`))), ...(f >= 0 && (st.flagged === 1 || st.flagged === 2) ? [`bone${f}`] : []),
      ...(tracksBlocked(K, P.length) ? P.flatMap((x) => { const b = has(st.blocked, x.i) ? blockedLowOf(st.lo, K, x.i) : -1; return b >= 0 ? [`low${x.i}:${b}`] : []; }) : [])].sort().join(',');
  };
  const madeOf = (st: McState): string => { const i = craftedTargetOf(st), sd = extraOn(st); return i >= 0 ? name(P[i]!.text) : sd ? `${st.extra! > 0 ? 'room' : 'other'} ${sd}` : ''; };
  const seenOf = (st: McState): Seen => {
    const on = (mask: number, junk: boolean) => P.filter((x) => has(mask, x.i) && x.junk === junk);
    const f = flaggedTarget(st.flagged), locked = P.filter((x) => has(lockedTargets(st.frac), x.i)), twice = secondCopies(st.present, t.copies ?? []);
    return { rarity: st.rarity, want: on(st.present & ~twice, false).map((x) => name(x.text) + (isEssence(x.mod) ? '(e)' : '')), low: on(st.blocked, false).map((x) => name(x.text)), way: P.filter((x) => has(st.present, x.i) && (x.junk || has(twice, x.i))).map((x) => modWords(x.text)),
      jp: st.jp, js: st.js, bone: f >= 0 ? (P[f]!.junk ? P[f]!.side : name(P[f]!.text)) : st.flagged === 1 ? 'prefix' : st.flagged === 2 ? 'suffix' : '',
      lock: locked.map((x) => (x.junk ? modWords(x.text) : name(x.text) + (isEssence(x.mod) ? '(e)' : ''))).sort().join(',') || (fracJunkSide(st) ?? (st.frac === FRAC_MULTI_DEAD ? 'dead' : '')), mark: st.mark === true, held: '',
      made: madeOf(st), lo: loOf(st) };
  };
  // Two states can read the same (which twin of a low roll sits there): of those, the one this very move lands on.
  const viaCopy = new Set<string>();
  const near = new Map<string, number>();
  const nearOf = (i: number, deep = true): void => {
    if (deep) near.clear();
    for (let e = t.outStart[i]!; e < t.outStart[i + 1]!; e++) {
      const j = t.outTo[e]!;
      if (isPend(t.keys[j]!)) nearOf(j, false); else near.set(full(seenOf(decodeState(t.keys[j]!))), t.value[j]!);
    }
  };
  const goals = new Set<string>();
  t.keys.forEach((k, i) => {
    const st = decodeState(k);
    if (isPend(k)) return;
    // A bone never makes an Essence's mod: no such item.
    const boned = flaggedTarget(st.flagged);
    if (boned >= 0 && isEssence(P[boned]!.mod)) return;
    const x = seenOf(st), id = full(x);
    if (t.goal[i]) goals.add(sig(x));
    const v = t.goal[i] ? 0 : t.value[i]!;
    // A low roll of a mod's Essence copy reads as one of the mod itself, and is dearer or cheaper: the rolled one's cost goes first.
    const made = P.some((x) => has(st.blocked, x.i) && isEssence(x.mod));
    if (made ? !costOf.has(id) : !(costOf.get(id)! <= v) || viaCopy.has(id)) { costOf.set(id, v); if (made) viaCopy.add(id); else viaCopy.delete(id); }
  });
  const end = (it: ItemState, mark = false, left = ''): string => { const s = ofItem(it, mark); return goals.has(sig(s)) ? finished(s.want, left) : full(s); };

  // ── The item for real ──
  const make = (id: string, from: Pick<Mod, 'type' | 'family' | 'families' | 'source'>, ilvl: number): string => {
    const full = id.replace('#', `@${ilvl}#`);
    if (!mods.has(full)) mods.set(full, { ...(from as Mod), id: full, tags: [], tiers: [{ name: 'T', ilvl, weight: 0, ranges: [] }] });
    return full;
  };
  const levels = (st: McState, side: Side, flagged: boolean, n: number): number[] => {
    if (flagged) { const b = flagLowOf(st.lo, K); return [b >= 0 ? LINES[b]! - 1 : 101]; }
    const out: number[] = [];
    for (let b = 0; b < K; b++) for (let j = 0; j < lowAt(st.lo, K, side, b); j++) out.push(LINES[b]! - 1);
    while (out.length < n) out.push(101);
    return out;
  };
  const draw = <T extends { w: number }>(xs: readonly T[], rng: () => number): T => { let r = rng() * xs.reduce((a, x) => a + x.w, 0); for (const x of xs) if ((r -= x.w) < 0) return x; return xs.at(-1)!; };
  // ── A jewel's liquid emotions ──
  /** The base with the slot Potent Liquid Contempt's mod on `side` opens on the other. */
  const roomier = (side: Side): typeof base => { const l = limitsOf(base); return { ...base, limits: { ...l, ...(side === 'prefix' ? { suffixes: l.suffixes + 1 } : { prefixes: l.prefixes + 1 }) } }; };
  const contemptMod = (side: Side): PlacedMod => { const id = side === 'prefix' ? ALLOWED_SUFFIX_MOD : ALLOWED_PREFIX_MOD; return { modId: id, tierName: mods.get(id)!.tiers[0]!.name, crafted: true, fractured: true }; };
  /** The two mods of an emotion that adds one of two (Potent Liquid Ferocity). */
  const pairOf = (emotion: string): Mod[] => Object.entries(base.emotions ?? {}).filter(([, e]) => e === emotion).map(([id]) => mods.get(id)!);
  const otherMod = (side: Side): PlacedMod => { const mod = (base.pairedEmotions ?? []).flatMap(pairOf).find((x) => x.type === side)!; return { modId: mod.id, tierName: mod.tiers[0]!.name, crafted: true }; };
  /** The item of a state, once for each junk it can hold (`draws` of them where they are many), each with its share. */
  const real = (st: McState, draws: number): { p: number; item: ItemState }[] => {
    const pre: PlacedMod[] = [], suf: PlacedMod[] = [];
    const locked = lockedTargets(st.frac), f = flaggedTarget(st.flagged);
    const flags = (i: number) => ({ ...(has(locked, i) ? { fractured: true as const } : {}), ...(f === i ? { desecrated: true as const } : {}), ...(craftedTargetOf(st) === i ? { crafted: true as const } : {}) });
    for (const x of P) {
      const to = x.side === 'prefix' ? pre : suf;
      if (has(st.present, x.i)) to.push({ modId: x.mod.id, tierName: x.mod.tiers[x.junk ? 0 : minOf.get(x.mod.id) ?? 0]!.name, ...flags(x.i) });
      else if (has(st.blocked, x.i)) {
        const b = tracksBlocked(K, P.length) ? blockedLowOf(st.lo, K, x.i) : -1;
        to.push({ modId: make(`low#low${x.i}`, { type: x.side, family: x.mod.family, ...(x.mod.families ? { families: x.mod.families } : {}), source: isEssence(x.mod) ? x.mod.source : 'normal' }, b >= 0 ? LINES[b]! - 1 : 101), tierName: 'T', ...flags(x.i) });
      }
    }
    const extra = extraOn(st);
    if (extra) (extra === 'prefix' ? pre : suf).push(st.extra! > 0 ? contemptMod(extra) : otherMod(extra));
    const bareItem = markFractured(data, { base: st.extra === 1 || st.extra === 2 ? roomier(extra!) : base, level: at.level, rarity: st.rarity, prefixes: pre, suffixes: suf });
    const slots = SIDES.flatMap((side) => {
      const n = side === 'prefix' ? st.jp : st.js;
      const bone = st.flagged === (side === 'prefix' ? 1 : 2), lock = fracJunkSide(st) === side, same = st.frac === FRAC_FLAGGED_JUNK;
      const special = [...(bone ? [{ side, ilvl: levels(st, side, true, 1)[0]!, desecrated: true, fractured: lock && same }] : []), ...(lock && !same ? [{ side, ilvl: 101, desecrated: false, fractured: true }] : [])];
      return [...special, ...levels(st, side, false, n - special.length).map((ilvl) => ({ side, ilvl, desecrated: false, fractured: false }))];
    });
    const roll = (it: ItemState, slot: (typeof slots)[number]): { w: number; next: ItemState }[] => {
      // Each family once, at the weight all of its mods roll with: none a wanted mod is kept from by.
      const by = new Map<string, { w: number; mod: Mod }>();
      // A bone's own junk comes from the bone's pool, whose desecrated mods share few families with the rest.
      const bone = slot.desecrated ? desecrationCandidates(data, { ...it, rarity: 'rare' }, { kind: 'desecrate', grade: 'preserved', side: slot.side }) : [];
      for (const d of bone.length > 0 ? bone : addDraws(data, { ...it, rarity: 'rare' }, 0, 'rare', slot.side)) {
        if (P.some((x) => x.ids.includes(d.mod.id) || familiesOf(d.mod).some((q) => x.fams.has(q)))) continue;
        const g = by.get(d.mod.id); by.set(d.mod.id, { w: (g?.w ?? 0) + d.w, mod: d.mod });
      }
      return [...by.values()].map(({ w, mod }) => {
        const pm: PlacedMod = { modId: make(`${mod.id}#junk`, mod, slot.ilvl), tierName: 'T', ...(slot.desecrated ? { desecrated: true } : {}), ...(slot.fractured ? { fractured: true } : {}) };
        return { w, next: slot.side === 'prefix' ? { ...it, prefixes: [...it.prefixes, pm] } : { ...it, suffixes: [...it.suffixes, pm] } };
      });
    };
    if (slots.length === 0) return [{ p: 1, item: bareItem }];
    if (slots.length === 1) { const all = roll(bareItem, slots[0]!), W = all.reduce((a, x) => a + x.w, 0); return all.map((x) => ({ p: x.w / W, item: x.next })); }
    let seed = 12345; const rng = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const out: { p: number; item: ItemState }[] = [];
    for (let k = 0; k < draws; k++) {
      let it = bareItem;
      for (const s of slots) { const all = roll(it, s); if (all.length === 0) return []; it = draw(all, rng).next; }
      out.push({ p: 1 / draws, item: it });
    }
    return out;
  };

  // ── The move, by the emulator ──
  type Dist = Map<string, number>;
  const add = (d: Dist, k: string, p: number): void => { if (p > 0) d.set(k, (d.get(k) ?? 0) + p); };
  const put = (it: ItemState, mod: Mod, tierName: string, flags: Partial<PlacedMod> = {}): ItemState => { const pm = { modId: mod.id, tierName, ...flags }; return mod.type === 'prefix' ? { ...it, prefixes: [...it.prefixes, pm] } : { ...it, suffixes: [...it.suffixes, pm] }; };
  const boosts = new Map<string, PatchData>();
  const boosted = (id: string, quality: number): PatchData => {
    const key = `${id} ${quality}`, tag = CATALYST_BY_ID.get(id)!.tag, k = omenMultiplier(quality);
    if (!boosts.has(key)) boosts.set(key, { ...data, mods: new Map([...mods].map(([i, x]) => [i, x.tags.includes(tag) ? { ...x, tiers: x.tiers.map((y) => ({ ...y, weight: y.weight * k })) } : x])) });
    const d = boosts.get(key)!;
    for (const [i, x] of mods) if (!d.mods.has(i)) (d.mods as Map<string, Mod>).set(i, x);
    return d;
  };
  const omen = (s?: Side) => (s ? { omen: s === 'prefix' ? 'sinistral' as const : 'dextral' as const } : {});
  /**
   * The chance each offer is the one kept: the best of the three a bone deals (bone.ts), each at a tier of its own. The bone
   * settles the side first, and a reroll stays on it. `bar`: the plan's reroll line for a side.
   */
  const kept = (cands: readonly BoneCandidate[], it: ItemState, left: string, bar: ((side: Side) => number) | undefined): Dist | string => {
    const atoms = cands.map((c) => {
      const outs = new Map<string, number>(), T = c.tiers.reduce((a, x) => a + x.w, 0);
      for (const x of c.tiers) { const id = end(put(it, c.mod, x.name, { desecrated: true }), false, left); outs.set(id, (outs.get(id) ?? 0) + x.w / T); }
      return outs;
    });
    const ids = [...new Set(atoms.flatMap((a) => [...a.keys()]))];
    const cost = (id: string): number | undefined => (id.startsWith('DONE') ? 0 : near.get(id) ?? costOf.get(id));
    const lost = ids.find((id) => cost(id) === undefined);
    if (lost !== undefined) return `the plan has no item "${lost}"`;
    ids.sort((a, b) => cost(a)! - cost(b)!);
    const out: Dist = new Map(), sides = SIDES.filter((s) => cands.some((c) => c.side === s));
    for (const side of sides) {
      const own = cands.flatMap((c, i) => (c.side === side ? [i] : [])), cards = own.map((i) => cands[i]!);
      const tail = ids.map((_, k) => boneAllIn(cards, own.map((i) => ids.slice(k).reduce((s, id) => s + (atoms[i]!.get(id) ?? 0), 0))));
      const once = ids.map((_, k) => tail[k]! - (tail[k + 1] ?? 0)), line = bar?.(side) ?? Infinity;
      const again = ids.reduce((s, id, k) => s + (cost(id)! > line ? once[k]! : 0), 0);
      ids.forEach((id, k) => add(out, id, ((cost(id)! > line ? 0 : once[k]!) + again * once[k]!) / sides.length));
    }
    return out;
  };
  /** Everything a bone can offer where the emulator has no grade for it: on the Mark, and the Altered Collarbone's. */
  const offers = (it: ItemState, a: Extract<McAction, { currency: 'desecrate' }>): BoneCandidate[] => {
    if ((!a.mark || a.boss) && !a.altered) return desecrationCandidates(data, it, { kind: 'desecrate', grade: a.ancient ? 'ancient' : a.gnawed ? 'gnawed' : 'preserved', ...(a.side ? { side: a.side } : {}), ...(a.boss ? { boss: a.boss } : {}) });
    const floor = a.mark ? Math.max(abyssMarkFloor(at.level), a.ancient ? 40 : 0) : 0, on = itemFamilies(data, it);
    return SIDES.filter((s) => (!a.side || a.side === s) && it[s === 'prefix' ? 'prefixes' : 'suffixes'].length < sideCap(it.base, 'rare', s)).flatMap((side) => {
      const k = side === 'prefix' ? 'prefixes' as const : 'suffixes' as const;
      return [...base.pools.normal[k], ...base.pools.desecrated[k], ...(a.altered ? base.pools.altered?.[k] ?? [] : [])].flatMap((id) => {
        const mod = mods.get(id)!;
        if (excluded(mod, on)) return [];
        const from = floorFor(mod, floor, at.level), tiers = mod.tiers.filter((x) => x.ilvl >= from && x.ilvl <= at.level && x.weight > 0).map((x) => ({ name: x.name, w: x.weight }));
        const w = tiers.reduce((s, x) => s + x.w, 0);
        return w > 0 ? [{ mod, side, w, tiers, carved: mod.source === 'desecrated' }] : [];
      });
    });
  };
  const without = (it: ItemState, side: Side, i: number): ItemState => (side === 'prefix' ? { ...it, prefixes: it.prefixes.filter((_, j) => j !== i) } : { ...it, suffixes: it.suffixes.filter((_, j) => j !== i) });
  function play(a: McAction, i: number, it: ItemState): Dist | string {
    const out: Dist = new Map();
    const listed = (d: PatchData, mv: EmuMove, w = 1): boolean => { const all = moveOutcomes(d, it, mv); for (const x of all) add(out, end(x.item), x.p * w); return all.length > 0; };
    switch (a.currency) {
      case 'transmute': case 'augment': case 'regal': return listed(data, { kind: a.currency, tier: a.strength }) ? out : 'refused';
      case 'exalt': {
        const d = a.catalyst ? boosted(a.catalyst.id, a.catalyst.quality) : data;
        const mv: EmuMove = { kind: 'exalt', tier: a.strength, ...omen(a.side) };
        if (!a.double) return listed(d, mv) ? out : 'refused';
        for (const x of moveOutcomes(d, it, mv)) { const next = moveOutcomes(d, x.item, mv); if (next.length === 0) add(out, end(x.item), x.p); for (const y of next) add(out, end(y.item), x.p * y.p); }
        return out;
      }
      case 'alchemy': {
        let from: { item: ItemState; p: number }[] = [{ item: { ...it, prefixes: [], suffixes: [], rarity: 'rare' }, p: 1 }];
        let seed = 99; const rng = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
        // Four mods: every first one, then the rest by chance.
        const first = moveOutcomes(data, from[0]!.item, { kind: 'exalt' });
        from = first.map((x) => ({ item: x.item, p: x.p }));
        for (const x of from) for (let r = 0; r < 60; r++) {
          let y = x.item;
          for (let k = 0; k < 3; k++) { const ds = addDraws(data, y, 0, 'rare'); if (ds.length === 0) break; const z = draw(ds, rng); y = put(y, z.mod, z.tierName); }
          add(out, end(y), x.p / 60);
        }
        return out;
      }
      case 'annul': return listed(data, { kind: 'annul', ...(a.light ? { omen: 'light' as const } : omen(a.side)) }) ? out : 'refused';
      case 'chaos': return listed(data, { kind: 'chaos', tier: a.strength ?? 'base', ...(a.whittle ? { omen: 'whittling' as const } : omen(a.side)) }) ? out : 'refused';
      case 'fracture': return listed(data, { kind: 'fracture' }) ? out : 'refused';
      case 'essence': return listed(data, { kind: 'essence', modId: a.target, tierIndex: a.tierIndex }) ? out : 'refused';
      case 'perfect-essence': {
        if (mods.get(a.target)?.family === 'EssenceAbyss') {
          const all = moveOutcomes(data, it, { kind: 'annul', ...omen(a.side) });
          for (const x of all) add(out, end(x.item, true), x.p);
          return out;
        }
        if (a.via !== undefined) {
          // A random mod goes, then the emotion's: its one, or one of two on a side with room.
          for (const x of moveOutcomes(data, it, { kind: 'annul' })) {
            const free = (side: Side): boolean => x.item[side === 'prefix' ? 'prefixes' : 'suffixes'].length < sideCap(it.base, 'rare', side);
            const had = itemFamilies(data, x.item);
            const adds: PlacedMod[] = a.target === CONTEMPT_TARGET ? SIDES.filter(free).map(contemptMod)
              : (base.pairedEmotions?.includes(a.via) ? pairOf(a.via) : [mods.get(a.target)!]).filter((m2) => free(m2.type) && !excluded(m2, had))
                .map((m2) => ({ modId: m2.id, tierName: m2.tiers[minOf.get(m2.id) ?? 0]!.name, crafted: true }));
            if (adds.length === 0) { if (a.target !== CONTEMPT_TARGET && !base.pairedEmotions?.includes(a.via)) return 'refused'; add(out, end(x.item), x.p); }
            for (const pm of adds) {
              const side = mods.get(pm.modId)!.type, k = side === 'prefix' ? 'prefixes' as const : 'suffixes' as const;
              add(out, end({ ...x.item, ...(a.target === CONTEMPT_TARGET ? { base: roomier(side) } : {}), [k]: [...x.item[k], pm] }), x.p / adds.length);
            }
          }
          return out;
        }
        return listed(data, { kind: 'perfect-essence', modId: a.target, ...omen(a.side) }) ? out : 'refused';
      }
      case 'forgemark': {
        let mid = it;
        for (const on of [a.on, ...(a.alsoOn ?? [])]) {
          const side = typeof on === 'number' ? P[on]!.side : on, list = mid[side === 'prefix' ? 'prefixes' : 'suffixes'];
          // The player marks the junk that sits highest.
          const spots = list.map((p, j) => ({ j, r: readMod(p), lv: mods.get(p.modId)!.tiers.find((x) => x.name === p.tierName)!.ilvl })).filter(({ r }) => (typeof on === 'number' ? r.as === 'low' && r.i === on : r.as === 'junk')).sort((x, y) => y.lv - x.lv);
          if (spots.length === 0) return 'nothing to mark';
          mid = without(mid, side, spots[0]!.j);
        }
        // One new mod for each mark, the earlier ones already on, every one locked.
        let from = [{ item: mid, p: 1 }];
        for (let n = 0; n < 1 + (a.alsoOn?.length ?? 0); n++) {
          const next = new Map<string, { item: ItemState; p: number }>();
          for (const x of from) {
            const ds = addDraws(data, x.item, forgemarkFloor(a.strength), 'rare'), W = ds.reduce((q, d) => q + d.w, 0);
            for (const d of ds) {
              const as = readMod({ modId: d.mod.id, tierName: d.tierName }).as, k = `${[...x.item.prefixes, ...x.item.suffixes].map((q) => `${q.modId} ${q.tierName}`).sort().join()} ${d.mod.id} ${as}`, had = next.get(k);
              next.set(k, { item: had?.item ?? put(x.item, d.mod, d.tierName, { fractured: true }), p: (had?.p ?? 0) + x.p * d.w / W });
            }
          }
          from = [...next.values()];
        }
        for (const x of from) add(out, end(x.item), x.p);
        return out;
      }
      case 'bloodmark': {
        const on = a.on, j = it.suffixes.findIndex((p) => { const r = readMod(p); return typeof on === 'number' ? r.as === 'low' && r.i === on : r.as === 'junk'; });
        if (j < 0) return 'nothing to mark';
        const mid = without(it, 'suffix', j), had = itemFamilies(data, mid);
        const pool = base.pools.bloodforged![a.faction]!.suffixes.map((id) => mods.get(id)!).filter((x) => !excluded(x, had) && x.tiers.some((y) => y.ilvl <= at.level));
        // One that isn't wanted is locked on the item either way: junk, of a wanted one's family or not.
        for (const x of pool) {
          const mine = P.some((y) => y.ids.includes(x.id)), mod = mine ? x : mods.get(make(`${x.id}#junk`, x, 101))!;
          add(out, end(put(mid, mod, mine ? x.tiers.at(-1)!.name : 'T', { fractured: true })), 1 / pool.length);
        }
        return out;
      }
      case 'desecrate': {
        const barAt = (s: number) => { const b = rerollLines(t!, s); return b && ((side: Side): number => b[side]); };
        if (a.over === undefined) return kept(offers(it, a), it, '', a.echoes ? barAt(i) : undefined);
        for (const x of moveOutcomes(data, it, { kind: 'annul', ...omen(a.side) })) {
          const mid = full(ofItem(x.item)), lows = [...x.item.prefixes, ...x.item.suffixes].map(readMod).reduce((b, r) => (r.as === 'low' ? b | (1 << r.i) : b), 0);
          // A low roll and its Essence copy's read the same: which of the two is left decides what the plan rerolls.
          let bar: ReturnType<typeof barAt>;
          for (let e = t!.outStart[i]!; e < t!.outStart[i + 1]!; e++) { const j = t!.outTo[e]!, q = decodeState(t!.keys[j]!); if (isPend(t!.keys[j]!) && (q.blocked === lows || !bar) && full({ ...seenOf(q), mark: false }) === mid) bar = barAt(j); }
          const d = kept(offers(x.item, a), x.item, '', bar);
          if (typeof d === 'string') return d;
          for (const [k, p] of d) add(out, k, p * x.p);
        }
        return out;
      }
      default: return a.currency;
    }
  }

  const per = new Map<string, number>();
  for (const { spot, step: s, card } of cards) {
    if (o.only && o.only !== spot) continue;
    const i = indexOf.get(s.node.key), a = i === undefined ? undefined : t.actions[t.act[i]!];
    if (i === undefined || !a) { skip('no such state'); continue; }
    if (a.currency === 'restart') continue;
    const kind = kindOf(a);
    // The cards held to the exact chance are counted apart: they are the ones that show a small fault.
    const st = decodeState(t.keys[i]!), kin = `${kind}${st.jp + st.js === 0 ? ' exact' : ''}`;
    if ((per.get(kin) ?? 0) >= (o.perMove ?? Infinity)) continue;
    per.set(kin, (per.get(kin) ?? 0) + 1);
    const at0 = `card ${spot} ${s.label} on ${sig(seenOf(st))}`;
    // The card's own item is the state's.
    if (sig(ofNode(s.node)) !== sig(seenOf(st))) report.wrong.push(`${at0}: the card draws ${sig(ofNode(s.node))}`);
    nearOf(i);
    const rolled = new Set<string>();
    const items = real(st, o.draws ?? 60);
    if (items.length === 0) { skip('no junk to make it with'); continue; }
    const everyRoll = (mv: McAction): Dist | string => { const sum: Dist = new Map(); for (const x of items) { const d = play(mv, i, x.item); if (typeof d === 'string') return d; for (const [k, p] of d) { rolled.add(k); add(sum, k, p * x.p); } } return sum; };
    const looks = (d: Dist): Dist => { const sum: Dist = new Map(); for (const [k, p] of d) add(sum, k.split('§')[0]!, p); return sum; };
    const dice = (mv: McAction): Dist | string => { const d = everyRoll(mv); return typeof d === 'string' ? d : looks(d); };
    const said = (rs: typeof card.results): Dist => { const d: Dist = new Map(); for (const r of rs) { const n = r.fin?.node ?? r.item; const x = ofNode(n); add(d, (r.kind === 'done' && !r.then) || goals.has(sig(x)) ? finished(x.want) : sig(x), r.p); } return d; };
    let got = said(card.results), want: Dist | string;
    if (a.currency === 'lock') {
      // The orb is used on a result by the very state it leaves, how low its junk sits included: two that are drawn alike may differ.
      const orb = everyRoll(a.orb), other = a.else ? dice(a.else) : 'no other move';
      if (typeof orb === 'string' || typeof other === 'string') { skip(`${kind}: ${[orb, other].find((x) => typeof x === 'string') as string}`); continue; }
      const shown = new Set<string>();
      for (const o of [{ node: s.nextNode, shown: s.nextShown }, ...s.otherwise]) if (o.shown && o.node) {
        const x = seenOf(decodeState(o.node.key as StateKey));
        shown.add(o.node.isGoal || goals.has(sig(x)) ? 'DONE' : full(x));
      }
      const uses: Dist = new Map(); let used = 0;
      for (const [k, p] of orb) if (shown.has(k.startsWith('DONE') ? 'DONE' : k)) { used += p; add(uses, k, p); }
      want = looks(uses);
      for (const [k, p] of other) add(want, k, p * (1 - used));
      got = said(card.results);
    } else want = dice(a);
    // What each result says and draws of the change is the change its item shows.
    const was = ofNode(s.node), minus = (x: readonly string[], y: readonly string[]): string => { const left = [...y]; return x.filter((q) => { const j = left.indexOf(q); if (j >= 0) left.splice(j, 1); return j < 0; }).sort().join(' + '); };
    // An Essence's copy can print its number ("30%") where the rolled one has a range.
    const bareName = (xs: readonly string[]): string[] => xs.map((x) => numberless(x.replace('(e)', '')));
    if (a.currency !== 'alchemy') for (const r of card.results) {
      const now = ofNode(r.fin?.node ?? r.item), bad = (what: string): void => { report.said.push(`${at0}: "${r.what}" / row "${card.rowSaid(r, card.diffOf(card.outcome(r), r, r.did))}" (${(100 * r.p).toFixed(1)}%), ${what}, on ${sig(now)}`); };
      if (!r.fin && r.item.isGoal) { skip('a finish with no item of its own'); continue; }
      const said1 = (on: 'lands' | 'removed', as: 'want' | 'low'): string[] => r.did.changes.flatMap((c) => (c.on === on && c.as === as ? c.mods ?? [] : [])).map((x) => numberless(name(x)));
      for (const as of ['want', 'low'] as const) {
        const lands = said1('lands', as), gone = said1('removed', as), [b0, b1] = [bareName(was[as]), bareName(now[as])];
        const fresh = (x: string, had: readonly string[]): string => x.split(' + ').filter((q) => q && !(as === 'want' && had.includes(q))).join(' + ');
        // One the plan counted as wanted and now as in the way, or the other way round, never moved.
        const turned = (x: string, from: readonly string[], to: readonly string[]): string => x.split(' + ').filter((q) => q && !(as === 'want' && bareName(to).includes(q) && !bareName(from).includes(q))).join(' + ');
        const [up, down] = [turned(fresh(minus(b1, b0), b0), bareName(now.way), bareName(was.way)), turned(fresh(minus(b0, b1), b1), bareName(was.way), bareName(now.way))];
        // Unless a weaker copy, in the way before, came off as the good one landed (or the other way round): the two read the same.
        const [won, lost] = [fresh(minus(b1, b0), b0), fresh(minus(b0, b1), b1)];
        // A mod the item has already, once from an Essence and once rolled, is no use twice: drawn as an extra one.
        if (minus(lands, gone) !== up && minus(lands, gone) !== won && !(as === 'want' && b0.includes(up))) bad(`says ${as} "${lands.join(' + ')}" lands, the item gained "${up}"`);
        // A low roll a Chaos Orb or a bone took off is not in the roll's words: the item drawn shows it gone (below).
        if (minus(gone, lands) !== down && minus(gone, lands) !== lost && (as === 'want' || gone.length > 0) && !(as === 'want' && b1.includes(down))) bad(`says ${as} "${gone.join(' + ')}" comes off, the item lost "${down}"`);
      }
      const drawn = card.diffOf(card.outcome(r), r, r.did), n = (side: Side, f: (l: (typeof drawn)[number]) => boolean): number => drawn.filter((l) => l.side === side && f(l)).length;
      // A jewel's crafted mod nobody asked for is a line of its own, outside the plan's junk counts.
      if (![s.node, r.fin?.node ?? r.item].some((n1) => n1.craftedJunk !== undefined)) for (const side of SIDES) {
        const total = (x: Seen, nd: EnginePolicyNode): number => nd.present.filter((y) => y.type === side).length + nd.blocked.filter((y) => y.type === side).length + (nd.obstacles ?? []).filter((y) => y.type === side).length + (side === 'prefix' ? x.jp : x.js) + (nd.allowedMod === side ? 1 : 0);
        const end1 = total(now, r.fin?.node ?? r.item), start = total(was, s.node);
        if (n(side, (l) => !l.removed) !== end1) bad(`draws ${n(side, (l) => !l.removed)} ${side} lines, the item has ${end1}`);
        if (start + n(side, (l) => l.added === true) - n(side, (l) => l.removed === true) !== end1) bad(`marks +${n(side, (l) => l.added === true)} -${n(side, (l) => l.removed === true)} ${side}, it went from ${start} to ${end1}`);
      }
      // One line is drawn locked, and it is the mod that is.
      const shut = drawn.filter((l) => l.fractured && !l.removed && l.crafted !== true), only = shut[0];
      if (now.lock && !now.lock.includes(',') && shut.length !== 1) bad(`draws ${shut.length} locked lines`);
      if (now.lock.endsWith('(e)') && only && only.k === 'want' && only.tier !== 'essence') bad('draws the rolled one locked, the lock is on the Essence copy');
      const net = (f: (l: (typeof drawn)[number]) => boolean): number => drawn.filter((l) => l.added && f(l)).length - drawn.filter((l) => l.removed && f(l)).length;
      // A second copy of a mod is drawn as one nobody asked for.
      const each = (x: Seen): number => new Set(bareName(x.want)).size;
      const twice = bareName(was.want).length !== each(was);
      if (!t.copies?.length && !twice && !drawn.some((l) => l.spare !== undefined) && net((l) => l.k === 'want') !== each(now) - each(was)) bad(`marks ${net((l) => l.k === 'want')} more wanted mods, the item has ${each(now) - each(was)} more: ${JSON.stringify(drawn)}`);
      if (sig(now) !== sig(was) && now.lock === was.lock && now.mark === was.mark && !drawn.some((l) => l.added || l.removed)) bad('marks nothing');
      const [plus, off1] = [drawn.filter((l) => l.added).length, drawn.filter((l) => l.removed).length];
      const most = a.currency === 'exalt' ? (a.double ? [2, 0] : [1, 0]) : a.currency === 'annul' ? [0, 1] : a.currency === 'fracture' ? [0, 0] : a.currency === 'desecrate' && a.over === undefined && !a.mark || ['essence', 'regal', 'augment', 'transmute'].includes(a.currency) ? [1, 0] : a.currency === 'lock' ? [2, 1] : [1, 1];
      if (plus > most[0]! || off1 > most[1]!) bad(`marks ${plus} new and ${off1} removed, more than the move does`);
      if (was.lock && now.lock !== was.lock) bad(`the locked ${was.lock} is gone`);
    }
    if (typeof want === 'string') { skip(`${kind}: ${want}`); continue; }
    report.checked++; report.byMove.set(kind, (report.byMove.get(kind) ?? 0) + 1);
    const plain = st.jp + st.js === 0 && !/alchemy|double/.test(kind);
    if (plain) report.exact++;
    // Two offers that cost the same to finish from: the player may keep either, so their chances are read together.
    if (/desecrate/.test(kind)) {
      // One the plan never keeps, as another costs the same, is not among the plan's results: the dice made it.
      const costs = [...near, ...[...rolled].flatMap((k) => { const c = near.has(k) ? undefined : costOf.get(k); return c === undefined ? [] : [[k, c] as const]; })].map(([k, c]) => ({ k: k.split('§')[0]!, c: goals.has(k.split('§')[0]!) ? 0 : c })), root = new Map<string, string>();
      const top = (k: string): string => { const x = root.get(k); return x === undefined || x === k ? k : top(x); };
      for (const x of costs) for (const y of costs) if (Math.abs(x.c - y.c) <= 1e-9 * Math.max(1, x.c)) root.set(top(x.k), top(y.k));
      for (const d of [got, want]) for (const [k, p] of [...d]) { d.delete(k); add(d, k.startsWith('DONE') ? 'DONE' : `as dear as ${top(k)}`, p); }
    }
    const off: string[] = [];
    for (const k of new Set([...got.keys(), ...want.keys()])) {
      const g = got.get(k) ?? 0, w = want.get(k) ?? 0;
      if (plain ? Math.abs(g - w) > 1e-6 : Math.abs(g - w) > Math.max(a.currency === 'alchemy' ? 0.02 : 0.006, (/catalyst|liege|blackblooded|sovereign/.test(kind) ? 0.14 : 0.06) * Math.max(g, w)) || ((g === 0 || w === 0) && Math.max(g, w) > (a.currency === 'alchemy' ? 0.006 : 0.002))) off.push(`    ${k}: card ${(100 * g).toFixed(4)}% dice ${(100 * w).toFixed(4)}%`);
    }
    if (off.length) report.wrong.push(`${at0}\n${off.join('\n')}`);
  }
  return report;
}
