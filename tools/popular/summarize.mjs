// Popular rare items: what each popular build's players wear in each gear slot, and which prefixes and suffixes they
// look for there. The input is the characters read off poe.ninja's builds pages (tools/popular/collect.js, run in a
// real browser: poe.ninja's pages sit behind a human check no script passes), each item in poe.ninja's own format.
//
// One build = ascendancy + main skill (the maintainer's call, 2026-12-07, as server/profitCrafts.mjs `buildOf`).
// Inside a build, per slot (rings pooled as one slot, two rings on one character counted once):
//  - how many characters wear a rare there, how many a unique (a slot nearly everyone fills with a unique is no craft);
//  - the bases worn, most first;
//  - every mod by the share of the build's rare-wearers that hold it, its side and median tier (1 = best);
//  - COMPULSORY mods: held by at least `compulsory` (0.7) of them (the maintainer's rule, 2026-12-08: "found on >=70%
//    of that build's players"); the rest, from `minShare` up, are the POOL that fills the remaining slots, and every
//    other mod any of them wears is ALSO WORN (fine as filler too, the maintainer's call 2026-12-18);
//  - one craft: the most worn base, the compulsory mods, then the pool's most held mods while the base has room
//    on that side, as a solver link the maintainer can open.
//
// Fire, cold and lightning resistance count as one (src/lib/pooled.ts, the maintainer's call 2026-12-07): an item's
// pooled mods are counted as "N of the three", and the craft aims for any N of them.
//
// Pure apart from the resolver it is handed: tests feed it a fake one.

export const SLOT_NAMES = {
  Helm: 'Helmet', BodyArmour: 'Body armour', Gloves: 'Gloves', Boots: 'Boots', Amulet: 'Amulet', Ring: 'Ring',
  Ring2: 'Ring', Belt: 'Belt', Weapon: 'Weapon', Offhand: 'Off hand', Weapon2: 'Weapon (swap)', Offhand2: 'Off hand (swap)',
};
/** The gear slots summarised, in the order a character sheet lists them. */
export const SLOTS = ['Weapon', 'Off hand', 'Helmet', 'Body armour', 'Gloves', 'Boots', 'Amulet', 'Ring', 'Belt'];
export const POOL_ID = '~elemental-res';

export const buildOf = (c) => (c.skill ? `${c.className} · ${c.skill}` : c.className || '(unknown)');
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length === 0 ? 0 : s[Math.floor((s.length - 1) / 2)];
};
const rarityOf = (it) => it?.rarity ?? ({ 0: 'Normal', 1: 'Magic', 2: 'Rare', 3: 'Unique' })[it?.frameType] ?? '';

/**
 * @param {Array<{who?: string, className: string, skill?: string, items: any[]}>} characters
 * @param {{
 *   resolve: (items: any[]) => Array<{slot: string, baseId: string, baseName: string, level: number, mods: Array<{modId: string, tierDisplay: number}>}>,
 *   modInfo: (id: string) => ({text: string, side: 'prefix'|'suffix'|string, pooled?: boolean} | undefined),
 *   caps: (baseId: string) => ({prefixes: number, suffixes: number}),
 *   compulsory?: number, minShare?: number, minWearers?: number, topBuilds?: number,
 * }} opts
 */
export function summarize(characters, opts) {
  const compulsory = opts.compulsory ?? 0.7;
  const minShare = opts.minShare ?? 0.1;
  const minWearers = opts.minWearers ?? 3;
  const builds = new Map();
  for (const c of characters) {
    const b = buildOf(c);
    if (!builds.has(b)) builds.set(b, []);
    builds.get(b).push(c);
  }
  const out = [];
  for (const [name, chars] of builds) {
    const slots = [];
    for (const slot of SLOTS) {
      // A weapon slot holds different item kinds (a bow, a wand): each kind is its own craft, so its own row.
      const kinds = SPLIT.has(slot) ? kindsIn(chars, slot, opts) : [null];
      for (const kind of kinds) {
        const s = slotSummary(chars, slot, { ...opts, compulsory, minShare }, kind);
        if (s.rare >= minWearers) slots.push(s);
      }
    }
    out.push({ build: name, characters: chars.length, slots });
  }
  out.sort((a, b) => b.characters - a.characters || a.build.localeCompare(b.build));
  return opts.topBuilds ? out.slice(0, opts.topBuilds) : out;
}

const SPLIT = new Set(['Weapon', 'Off hand']);
/** The item kinds (`kind` from the resolver: the base row's class) worn as rares in a slot, most first. */
function kindsIn(chars, slot, opts) {
  const n = new Map();
  for (const c of chars) {
    const seen = new Set();
    for (const it of opts.resolve((c.items ?? []).filter((x) => SLOT_NAMES[x?.inventoryId] === slot && rarityOf(x) === 'Rare'))) {
      const k = opts.kindOf?.(it.baseId) ?? it.baseId;
      if (!seen.has(k)) { seen.add(k); n.set(k, (n.get(k) ?? 0) + 1); }
    }
  }
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k);
}

function slotSummary(chars, slot, opts, kind = null) {
  const kindOf = (it) => opts.kindOf?.(it.baseId) ?? it.baseId;
  let rare = 0; let unique = 0; let other = 0;
  const bases = new Map();
  const mods = new Map(); // id -> { n, tiers[] }
  const levels = [];
  for (const c of chars) {
    const raw = (c.items ?? []).filter((it) => SLOT_NAMES[it?.inventoryId] === slot);
    if (raw.length === 0) continue;
    const mine = kind === null ? opts.resolve(raw.filter((x) => rarityOf(x) === 'Rare'))
      : opts.resolve(raw.filter((x) => rarityOf(x) === 'Rare')).filter((it) => kindOf(it) === kind);
    if (kind !== null) { if (mine.length) rare++; else continue; } else if (raw.some((it) => rarityOf(it) === 'Rare')) rare++;
    else if (raw.some((it) => rarityOf(it) === 'Unique')) { unique++; continue; } else { other++; continue; }
    // One character holds a mod once per slot, even across two rings (its best tier kept).
    const held = new Map();
    let pooled = 0;
    for (const it of mine) {
      const had = bases.get(it.baseName);
      bases.set(it.baseName, { baseId: it.baseId, n: (had?.n ?? 0) + 1 });
      if (it.level) levels.push(it.level);
      let p = 0;
      for (const m of it.mods) {
        const info = opts.modInfo(m.modId);
        if (info?.pooled) { p++; continue; }
        held.set(m.modId, Math.min(held.get(m.modId) ?? 99, m.tierDisplay));
      }
      pooled = Math.max(pooled, p);
    }
    for (const [id, t] of held) {
      if (!mods.has(id)) mods.set(id, { n: 0, tiers: [] });
      mods.get(id).n++;
      mods.get(id).tiers.push(t);
    }
    if (pooled > 0) {
      if (!mods.has(POOL_ID)) mods.set(POOL_ID, { n: 0, tiers: [], counts: [] });
      mods.get(POOL_ID).n++;
      mods.get(POOL_ID).counts.push(pooled);
    }
  }
  const list = [...mods].map(([id, m]) => {
    const info = id === POOL_ID ? { text: 'Fire, Cold or Lightning Resistance', side: 'suffix' } : opts.modInfo(id);
    return {
      modId: id, text: (info?.text ?? id).replace(/\n/g, ' / '), side: info?.side ?? '?', ...(info?.source && info.source !== 'normal' ? { source: info.source } : {}), wearers: m.n, share: rare ? m.n / rare : 0,
      ...(id === POOL_ID ? { count: median(m.counts) } : { tier: median(m.tiers) }),
    };
  }).sort((a, b) => b.wearers - a.wearers || a.modId.localeCompare(b.modId));
  const pool = list.filter((m) => m.share < opts.compulsory && m.share >= opts.minShare).slice(0, opts.maxPool ?? 15);
  const baseList = [...bases].map(([name, b]) => ({ name, baseId: b.baseId, n: b.n })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  return {
    slot: kind === null ? slot : `${slot} — ${opts.kindName?.(kind) ?? kind}`, rare, unique: kind === null ? unique : 0, other: kind === null ? other : 0, bases: baseList.slice(0, 5), level: median(levels),
    compulsory: list.filter((m) => m.share >= opts.compulsory),
    pool,
    // Every other mod at least one of these players wears here, most worn first: fine to roll as filler
    // (the maintainer, 2026-12-18), so a craft's free room may be "any N of" pool + other.
    alsoWorn: list.filter((m) => m.share < opts.compulsory && !pool.includes(m)),
    craft: null,
  };
}

/** The solver's own cap on wanted mods (`MAX_POSITIONS`, markovFromItem.ts): the "any N of" members past it are left out. */
export const MAX_WANTED = 16;
/** "Any N of" group numbers in a link: 1 is the pooled resistances' own group (`craftLink`). */
const GROUP_SLOT = { prefix: 2, suffix: 3 };

/** How many of the most worn extras each side offers, of which the craft wants any ONE (the maintainer, 2026-12-18:
 *  "too difficult for the solver, let's have less mods, or make some slots any"). */
export const EXTRAS_PER_SIDE = 3;

/**
 * The craft a slot asks for: the compulsory mods fixed, then on each side with room left, any ONE of the
 * `EXTRAS_PER_SIDE` most worn other mods there (`s.pool` then `s.alsoWorn`; the fire, cold and lightning resistances
 * count as one choice), and every slot still left open is "any mod" (the link's free slots, `sp: 1`). Never two mods of
 * one exclusion family between a fixed mod and any other (the game's rule; the engine's familiesOf). Group members
 * carry `slot` and `need`. Mods the resolver gave for `baseId` only. Null when it comes to fewer than 2 mods in all.
 */
export function craftOf(s, baseId, caps, baseMods, familyOf = () => null, pooledIds = []) {
  const room = { prefix: caps.prefixes, suffix: caps.suffixes };
  const fixed = [];
  const families = new Set();
  const famOf = (m) => (m.modId === POOL_ID ? [] : [familyOf(m.modId) ?? []].flat());
  const fits = (m) => (m.side in room) && (m.modId === POOL_ID || !baseMods || baseMods.has(m.modId)) && !famOf(m).some((f) => families.has(f));
  for (const m of s.compulsory) {
    const need = m.modId === POOL_ID ? m.count : 1;
    if (!fits(m) || room[m.side] < need) continue;
    for (const f of famOf(m)) families.add(f);
    room[m.side] -= need;
    fixed.push(m);
  }
  const fixedRows = fixed.reduce((n, m) => n + (m.modId === POOL_ID ? pooledIds.length : 1), 0);
  const resFixed = fixed.some((m) => m.modId === POOL_ID);
  const members = { prefix: [], suffix: [] };
  const choices = { prefix: 0, suffix: 0 };
  let rows = fixedRows;
  for (const m of [...(s.pool ?? []), ...(s.alsoWorn ?? [])]) {
    if (!fits(m) || room[m.side] === 0 || choices[m.side] >= EXTRAS_PER_SIDE) continue;
    if (m.modId === POOL_ID) {
      // The fire, cold and lightning resistances join as three members, unless they are already a must-have.
      if (resFixed || rows + pooledIds.length > MAX_WANTED) continue;
      for (const id of pooledIds) members.suffix.push({ modId: id, text: id, side: 'suffix', tier: 4, wearers: m.wearers });
      rows += pooledIds.length;
      choices.suffix++;
      continue;
    }
    if (rows + 1 > MAX_WANTED) continue;
    members[m.side].push(m);
    rows++;
    choices[m.side]++;
  }
  const out = [...fixed];
  for (const side of ['prefix', 'suffix']) {
    const list = members[side];
    const need = Math.min(1, room[side], list.length);
    if (need === 0) continue;
    // A group as big as its need is no choice: each member is simply wanted.
    if (list.length === need) out.push(...list);
    else out.push(...list.map((m) => ({ ...m, slot: GROUP_SLOT[side], need })));
  }
  return out.length >= 2 ? out : null;
}

/** A link to the solver for a craft (src/simple/share.ts's wire format, version 1). `pooledIds` = the base's three
 *  resistance mods. The base price is 1 div unless given: a blank one counts every new base as free (2026-12-16). */
export function craftLink(site, { baseId, baseName, level, mods, pooledIds = [], runes = [], baseDiv = '1' }) {
  const t = [];
  for (const m of mods) {
    if (m.modId === POOL_ID) { for (const id of pooledIds) t.push([id, 4, 1, m.count]); continue; }
    t.push(m.slot ? [m.modId, Math.max(1, m.tier), m.slot, m.need] : [m.modId, Math.max(1, m.tier)]);
  }
  const wire = { v: 1, m: 'w', b: baseId, n: baseName, lv: level || 82, t, ...(runes.length ? { ru: runes } : {}), bd: baseDiv, sp: 1, o: 'a', fr: 0, wh: 0 };
  return `${site}/?c=${Buffer.from(JSON.stringify(wire)).toString('base64url')}`;
}
