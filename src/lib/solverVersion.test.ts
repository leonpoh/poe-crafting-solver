import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { solverDataFiles, solverVersion } from './solverVersion.ts';

const REPO = path.resolve(__dirname, '../..');

describe('solverVersion', () => {
  let root = '';
  const put = (rel: string, text: string) => {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), text);
  };
  const tree = () => {
    root = mkdtempSync(path.join(tmpdir(), 'solver-version-'));
    put('packages/engine/src/marks.ts', "import file from '../../../data/reforge/marks.json' with { type: 'json' };\nexport const n = file.n;\n");
    put('packages/optimizer/src/plan.ts', "import modsUrl from '../../../data/patches/mods.json?url';\nexport const u = modsUrl;\n");
    put('src/lib/i18n.ts', "import en from '../../data/i18n/en.json';\nexport const t = en;\n");
    put('data/reforge/marks.json', '{ "n": 35 }');
    put('data/patches/mods.json', '{ "mods": [] }');
    put('data/i18n/en.json', '{ "hello": "Hello" }');
  };
  afterEach(() => { if (root) rmSync(root, { recursive: true, force: true }); root = ''; });

  it('changes when a data file the solver imports changes', () => {
    // A Forgemark's floor fixed in its JSON moves every plan that plays one, as a code fix would: an answer a
    // browser kept from before must not be served after it.
    tree();
    const before = solverVersion(root);
    put('data/reforge/marks.json', '{ "n": 50 }');
    expect(solverVersion(root)).not.toBe(before);
  });

  it('changes when a source changes, and not for the page\'s words', () => {
    tree();
    const before = solverVersion(root);
    put('data/i18n/en.json', '{ "hello": "Hi" }');
    expect(solverVersion(root)).toBe(before);
    put('packages/engine/src/marks.ts', "import file from '../../../data/reforge/marks.json' with { type: 'json' };\nexport const n = file.n + 1;\n");
    expect(solverVersion(root)).not.toBe(before);
  });

  it('does not depend on where the repository sits', () => {
    tree();
    const here = solverVersion(root);
    const moved = mkdtempSync(path.join(tmpdir(), 'solver-version-moved-'));
    const old = root;
    root = moved;
    for (const [rel, text] of [
      ['packages/engine/src/marks.ts', "import file from '../../../data/reforge/marks.json' with { type: 'json' };\nexport const n = file.n;\n"],
      ['packages/optimizer/src/plan.ts', "import modsUrl from '../../../data/patches/mods.json?url';\nexport const u = modsUrl;\n"],
      ['src/lib/i18n.ts', "import en from '../../data/i18n/en.json';\nexport const t = en;\n"],
      ['data/reforge/marks.json', '{ "n": 35 }'],
    ] as const) put(rel, text);
    expect(solverVersion(moved)).toBe(here);
    rmSync(old, { recursive: true, force: true });
  });

  it('covers the data files the real solver imports', () => {
    const files = solverDataFiles(REPO).map((f) => path.relative(REPO, f).split(path.sep).join('/'));
    for (const f of ['data/reforge/forgemarks.json', 'data/quality/quality.json', 'data/flux/flux.json']) expect(files).toContain(f);
    expect(files.some((f) => f.startsWith('data/i18n/'))).toBe(false);
    expect(files.some((f) => f.startsWith('data/patches/'))).toBe(false);
  });
});
