#!/usr/bin/env node
// Put "Small/Notable Passive Skills in Radius also grant" on the Time-Lost jewel modifiers that lack it. apply_jewels.mjs
// reads which of the two a modifier says from Exiled Exchange 2's trade wordings; the pinned file predates 1.0, so 18 of
// 1.0's modifiers kept RePoE's bare stat and a pasted jewel's line went unread (2026-12-27). data/jewels/radius_leads.json
// says which each one is. Idempotent; run after apply_jewels.mjs, before gear_trade_stats.mjs (which
// finds the line's trade stat by this wording), and again after game_i18n*.mjs.
//
//  - mods.json: the text.
//  - data/i18n/game/*.json: the line in each language, built as the game builds it: every radius line there is the lead's
//    words around the plain line's, so the words around one known line are put around the new one.
//
// Usage: node tools/refresh/apply_radius_leads.mjs
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { modShape } from './modShape.mjs';

const lead = (kind) => `${kind} Passive Skills in Radius also grant `;
/** A plain line each language has both alone and behind the lead. */
const KNOWN = { Small: '#% increased Fire Damage', Notable: '#% increased Stun Buildup' };

/** The mods with their lead, and each changed one's `{ kind, plain }` (also of those that have it already). */
export function withLeads(mods, leads) {
  const kinds = new Map([...leads.small.map((id) => [`Jewels/${id}`, 'Small']), ...leads.notable.map((id) => [`Jewels/${id}`, 'Notable'])]);
  const changed = [];
  const out = mods.map((m) => {
    const kind = kinds.get(m.id);
    if (!kind) return m;
    const plain = m.text.startsWith(lead(kind)) ? m.text.slice(lead(kind).length) : m.text;
    changed.push({ id: m.id, kind, plain });
    return { ...m, text: `${lead(kind)}${plain}` };
  });
  return { mods: out, changed };
}

/** One language's lines (shape → line) with the changed modifiers' added; a language without the plain line stays as it is. */
export function translated(lines, changed) {
  const out = { ...lines };
  for (const { kind, plain } of changed) {
    const known = lines[modShape(KNOWN[kind])];
    const around = lines[modShape(`${lead(kind)}${KNOWN[kind]}`)]?.split(known);
    const said = lines[modShape(plain)];
    if (known === undefined || said === undefined || around?.length !== 2) continue;
    out[modShape(`${lead(kind)}${plain}`)] = around.join(said);
  }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const load = (p) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));
  const save = (p, o, indent) => writeFileSync(join(ROOT, p), `${JSON.stringify(o, null, indent)}\n`);
  const MODS = 'data/patches/0.5.0/mods.json';
  const file = load(MODS);
  const { mods, changed } = withLeads(file.mods, load('data/jewels/radius_leads.json'));
  save(MODS, { ...file, mods }, 2);
  for (const f of readdirSync(join(ROOT, 'data/i18n/game'))) {
    const lang = load(`data/i18n/game/${f}`);
    save(`data/i18n/game/${f}`, { ...lang, mods: translated(lang.mods, changed) });
  }
  console.log(`${changed.length} Time-Lost jewel modifiers have their lead`);
}
