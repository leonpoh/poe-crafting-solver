// A split craft's two steps share the item's one crafted modifier (craftedSlot.ts). Step 1 asks each rolled mod
// "or its essence twin" and ends holding the essence's mod most of the time, and step 2 was solved as if the slot
// were free: it played a Perfect Essence or Essence of the Abyss on top, a plan the game refuses (2026-11-25).
// These read the requests the page sends for each step.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { EN } from '../lib/i18n.ts';
import { runSolve, type SolveRequest, type SolveResult, type SolveProgress } from '../lib/solve.ts';
import { I18nProvider } from './I18n.tsx';
import { SimpleApp } from './SimpleApp.tsx';
import { encodeCraft, SHARE_PARAM, type SharedCraft } from './share.ts';

const patch = 'data/patches/0.5.0';
const engine = { data: loadShippedPatch(patch), prices: loadPrices(patch) };
vi.mock('../lib/engine.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));

/** Every request the page sends. Each is answered by a real solve with its targets cut to one, to be quick. */
const sent: SolveRequest[] = [];
function fakeSolve(req: SolveRequest, onProgress?: (p: SolveProgress) => void) {
  const promise = new Promise<SolveResult>((ok, no) => {
    setTimeout(() => {
      try {
        sent.push(req);
        ok(runSolve(engine, { ...req, targets: req.targets.slice(0, 1).map(({ slot: _s, need: _n, ...t }) => t) }, onProgress));
      } catch (e) { no(e instanceof Error ? e : new Error(String(e))); }
    }, 0);
  });
  return { promise, cancel: () => undefined };
}
vi.mock('../lib/engineClient.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/engineClient.ts')>()),
  solve: (req: SolveRequest, p?: (p: SolveProgress) => void) => fakeSolve(req, p),
  createSolver: () => ({ solve: fakeSolve, prewarm: () => undefined, dispose: () => undefined }),
  prewarm: () => undefined,
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

const craft = (targets: SharedCraft['targets']): SharedCraft => ({
  startMode: 'white', baseId: 'Rings', level: 82, startText: '', targets, runes: [], baseDiv: '1', budgetDiv: '', spare: true, split: 'suffixes', fracture: true, whittle: true,
});

/** Open the craft from a link, press Find, and hand back the two steps it sends (step 1 from white, step 2 from the Rare). */
async function steps(c: SharedCraft): Promise<{ step1: SolveRequest; step2: SolveRequest }> {
  sent.length = 0;
  localStorage.clear();
  Element.prototype.scrollIntoView = () => undefined;
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))));
  window.history.replaceState(null, '', `/?${SHARE_PARAM}=${encodeCraft(c)}`);
  render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
  await screen.findByRole('heading', { level: 1, name: EN['head.title'] }, { timeout: 20_000 });
  await userEvent.setup().click(await screen.findByRole('button', { name: EN['run.go'] }));
  await waitFor(() => expect(sent.some((r) => r.kind === 'item')).toBe(true), { timeout: 120_000 });
  const step1 = sent.find((r) => r.kind === 'lab' && !('item' in r.from))!;
  const step2 = sent.find((r) => r.kind === 'item')!;
  return { step1, step2 };
}

describe("a split craft's one crafted modifier", () => {
  it('step 1 uses its essence twins, and step 2 then plays no Essence of the Abyss', async () => {
    const { step1, step2 } = await steps(craft([
      { modId: 'Rings/FireResistance', tierDisplay: 4 }, { modId: 'Rings/ColdResistance', tierDisplay: 4 },
      { modId: 'Rings/IncreasedLife', tierDisplay: 4 },
    ]));
    expect(step1.targets.map((t) => t.modId)).toContain('Rings/Essence_FireResistance');
    expect(step2.excluded).toContain('essence:perfect:Rings/PerfectEssence_EssenceAbyss');
  }, 300_000);

  it('step 2 naming a Perfect Essence keeps the slot: step 1 gets no twins', async () => {
    const { step1, step2 } = await steps(craft([
      { modId: 'Rings/FireResistance', tierDisplay: 4 }, { modId: 'Rings/ColdResistance', tierDisplay: 4 },
      { modId: 'Rings/PerfectEssence_MaximumManaIncreasePercent', tierDisplay: 1 },
    ]));
    expect(step1.targets.map((t) => t.modId).some((id) => id.includes('Essence_'))).toBe(false);
    expect(step2.targets.map((t) => t.modId)).toContain('Rings/PerfectEssence_MaximumManaIncreasePercent');
  }, 300_000);

  // A Perfect Essence's mod that prints like the rolled one ("+2 to Level of all Spell Skills", Perfect Essence of
  // Sorcery) is asked as either, on the Rare step 2 starts from too (essenceTwins.ts, 2026-12-20).
  const wand = (targets: SharedCraft['targets']): SharedCraft => ({ ...craft(targets), baseId: 'Wands', level: 81 });

  it('step 2 asks the rolled +2 spell skills or the Perfect Essence of Sorcery\'s', async () => {
    const { step2 } = await steps(wand([
      { modId: 'Wands/GlobalIncreaseSpellSkillGemLevelWeapon', tierDisplay: 2 }, { modId: 'Wands/SpellCriticalStrikeMultiplier', tierDisplay: 4 },
    ]));
    expect(step2.targets).toContainEqual(expect.objectContaining({ modId: 'Wands/PerfectEssence_IncreaseSocketedGemLevel', tierDisplay: 1 }));
  }, 300_000);

  it('but not where step 1 may end on an essence twin: the crafted slot could be taken', async () => {
    const { step1, step2 } = await steps(wand([
      { modId: 'Wands/GlobalIncreaseSpellSkillGemLevelWeapon', tierDisplay: 2 }, { modId: 'Wands/IncreasedCastSpeed', tierDisplay: 4 },
    ]));
    expect(step1.targets.map((t) => t.modId)).toContain('Wands/Essence_IncreasedCastSpeed');
    expect(step2.targets.map((t) => t.modId)).not.toContain('Wands/PerfectEssence_IncreaseSocketedGemLevel');
  }, 300_000);

  // A jewel's liquid emotion leaves a crafted mod too, and step 2 was solved with the slot free (craftedSlot.ts, 2026-12-26).
  const ruby = (ids: string[], split: SharedCraft['split']): SharedCraft => ({
    ...craft(ids.map((id) => ({ modId: `Jewels/${id}`, tierDisplay: 1 }))), baseId: 'Jewels_ruby', split, fracture: false, whittle: false,
  });
  const DAMAGE_KEY = 'essence:perfect:Jewels/JewelAttackDamage';

  it('a jewel with one mod a side saves its liquid emotion for step 2', async () => {
    const { step1, step2 } = await steps(ruby(['JewelAttackDamage', 'JewelWarcrySpeed'], 'prefixes'));
    expect(step1.excluded).toContain(DAMAGE_KEY);
    expect(step2.excluded ?? []).not.toContain(DAMAGE_KEY);
    expect(step2.kind === 'item' && step2.item?.prefixes).toEqual([expect.not.objectContaining({ crafted: true })]);
  }, 300_000);

  it('a jewel with two mods to land first uses it there, and step 2 starts with that mod crafted', async () => {
    const { step1, step2 } = await steps(ruby(['JewelLifeRegeneration', 'JewelWarcrySpeed', 'JewelAttackDamage'], 'suffixes'));
    expect(step1.excluded ?? []).not.toContain(DAMAGE_KEY);
    const held = step2.kind === 'item' ? step2.item.suffixes : [];
    expect(held).toHaveLength(2);
    expect(held.filter((m) => m.crafted)).toHaveLength(1);
  }, 300_000);

  it('a jewel with three suffixes starts step 2 holding the locked mod that made room', async () => {
    const { step2 } = await steps(ruby(['JewelLifeRegeneration', 'JewelWarcrySpeed', 'JewelKnockback', 'JewelAttackDamage'], 'suffixes'));
    const item = step2.kind === 'item' ? step2.item : undefined;
    expect(item!.suffixes).toHaveLength(3);
    expect(item!.prefixes).toEqual([{ modId: 'Jewels/CraftedJewelAdditionalSuffixAllowed', tierDisplay: 1, fractured: true }]);
  }, 300_000);
});
