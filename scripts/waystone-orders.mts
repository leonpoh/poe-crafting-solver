// The Waystones guide's step orders, played in the emulator (2026-12-03): what a tier 15 waystone ends with
// for each loot kind under each order, and for Waystones found, what a final omen reroll is worth.
// Run: npx tsx scripts/waystone-orders.mts
import raw from '../data/waystones/waystones.json' with { type: 'json' };
import { WaystoneEmulator, seeded, type LootKind, type Waystone, type WaystoneModData, type WaystoneMove } from '../packages/optimizer/src/audit/waystoneEmulator.ts';

const data = raw as unknown as { brackets: { id: string; prefixes: string[]; suffixes: string[] }[]; mods: Record<string, WaystoneModData> };
const b = data.brackets.find((x) => x.id === 'map_key_high')!;
const pool = [...b.prefixes, ...b.suffixes].map((id) => data.mods[id]!);
const RUNS = 20000;
const KINDS = ['rarity', 'pack', 'monsters', 'effectiveness'] as const;

// eslint-disable-next-line no-unused-vars -- `w` names a parameter of the function type, not a variable
function play(score: (w: Waystone) => number, moves: WaystoneMove[]): { score: number; mods: number } {
  const emu = new WaystoneEmulator(pool);
  const rnd = seeded(1);
  let s = 0; let mods = 0;
  for (let r = 0; r < RUNS; r++) {
    let w: Waystone = { rarity: 'normal', mods: [] };
    for (const m of moves) { const p = emu.play(w, m, rnd); if (!p.ok) throw new Error(p.why); w = p.w; }
    s += score(w); mods += w.mods.length;
  }
  return { score: s / RUNS, mods: mods / RUNS };
}

const A: WaystoneMove = { kind: 'alchemy' };
const E: WaystoneMove = { kind: 'exalt' };
const C = (omens: LootKind[]): WaystoneMove => ({ kind: 'chaos', omens });
const fmt = (x: { score: number; mods: number }) => `+${x.score.toFixed(1)}% (${x.mods.toFixed(2)} mods)`;

for (const goal of ['rarity', 'pack', 'monsters'] as const) {
  const kind = (w: Waystone) => w.mods.filter((m) => m.loot.kind === goal).reduce((s, m) => s + m.loot.value, 0);
  const omens = KINDS.filter((k) => k !== goal);
  console.log(goal.padEnd(9),
    `reroll at 5 then Exalt: ${fmt(play(kind, [A, E, C(omens), E]))}`,
    `| Exalt to 6, reroll last: ${fmt(play(kind, [A, E, E, C(omens)]))}`,
    goal === 'monsters' ? `| Exalt to 6, reroll, Exalt the 6th: ${fmt(play(kind, [A, E, E, C(omens), E]))}` : '');
}

const found = (w: Waystone) => w.mods.reduce((s, m) => s + m.loot.waystones, 0);
console.log('waystones found: Alchemy + 2 Exalts', fmt(play(found, [A, E, E])));
for (const keep of KINDS) {
  const omens = KINDS.filter((k) => k !== keep);
  console.log(`  + reroll into ${keep} only`, fmt(play(found, [A, E, E, C(omens)])));
}
for (let i = 0; i < KINDS.length; i++) {
  for (let j = i + 1; j < KINDS.length; j++) {
    console.log(`  + reroll keeping ${KINDS[i]} and ${KINDS[j]} off`, fmt(play(found, [A, E, E, C([KINDS[i], KINDS[j]])])));
  }
}
