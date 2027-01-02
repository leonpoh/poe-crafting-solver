// BUILD-TIME ONLY (node:fs): imported by vite.config.ts, never by application code.
//
// The solver's version, `VITE_SOLVER_VERSION`: a hash of its sources. Every answer a browser keeps on its own disk
// is keyed by it (src/simple/solveDisk.ts `SOLVE_VERSION`), so a new solver never serves an answer the old one
// worked out.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** Where the solver's sources are, from the repository's root. */
export const SOLVER_DIRS = ['packages/engine/src', 'packages/optimizer/src', 'src/lib'] as const;

/** Every source file under the solver's folders (tests and fixtures left out), in a fixed order. */
function sourcesOf(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== '__fixtures__') walk(p); continue; }
      if (!/\.tsx?$/.test(e.name) || /\.test\.tsx?$/.test(e.name)) continue;
      out.push(p);
    }
  };
  for (const d of SOLVER_DIRS) walk(path.resolve(root, d));
  return out;
}

/** A static import of a JSON file (`?url` imports are left out: their content-hashed URLs are in the key already). */
const JSON_IMPORT = /\bfrom\s+['"]([^'"?]+\.json)['"]/g;

/**
 * The data files the solver's sources import (data/reforge/forgemarks.json, data/quality/quality.json,
 * data/flux/flux.json…), sorted. A fix to one changes answers as much as a fix to the code does (CLAUDE.md: a wrong
 * number is fixed in the data, never in engine logic). The page's own words (data/i18n/) are left out: they change
 * no answer, and turning every key over for a copy edit would have players solve big crafts again for nothing.
 */
export function solverDataFiles(root: string): string[] {
  const files = new Set<string>();
  for (const src of sourcesOf(root)) {
    for (const m of readFileSync(src, 'utf8').matchAll(JSON_IMPORT)) {
      const file = path.resolve(path.dirname(src), m[1]!);
      if (!file.split(path.sep).includes('i18n')) files.add(file);
    }
  }
  return [...files].sort();
}

/**
 * The price sheet this build ships (`VITE_PRICE_SHEET`), named as the solve server names its own (server/library.mjs
 * `priceHash`, held equal by solverVersion.test.ts): a page says it with each plan it sends, and reads it on each it is handed.
 */
export const priceSheet = (root: string): string =>
  createHash('sha256').update(readFileSync(path.resolve(root, 'data/patches/0.5.0/prices.json'))).digest('hex').slice(0, 16);

/** The hash: the solver's sources and the data files they import, each by its path from `root` and its bytes. */
export function solverVersion(root: string): string {
  const h = createHash('sha256');
  for (const p of [...sourcesOf(root), ...solverDataFiles(root)]) h.update(path.relative(root, p)).update(readFileSync(p));
  return h.digest('base64url').slice(0, 12);
}
