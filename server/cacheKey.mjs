// A craft's key in the shared cache (solveServer.mjs): the request without what only paces the solve (its
// effort, a play-out, a plan sent to start it from or check), and
// the game data and price sheet it is solved on, so a refresh of either changes every key.
import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';

const DATA = ['data/patches/0.5.0/prices.json', 'data/patches/0.5.0/mods.json', 'data/patches/0.5.0/base_items.json'];

/** What the answers are solved on: the data files' sizes and times. */
export function dataVersion(files = DATA) {
  return files.map((f) => { try { const s = statSync(f); return `${s.size}:${Math.round(s.mtimeMs)}`; } catch { return '-'; } }).join('|');
}

export function keyOf(req, version = dataVersion()) {
  const craft = { ...req };
  delete craft.effort;
  delete craft.playOut;
  delete craft.seed;
  delete craft.checkOnly;
  return createHash('sha256').update(JSON.stringify(craft)).update(version).digest('hex').slice(0, 32);
}
