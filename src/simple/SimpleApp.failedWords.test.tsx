// A search in a player's own words, a held item copied off a site, and a solver that crashes once (2026-12-24: in the first
// 15 hours counted, 96 visits searched and found nothing, 211 had a pasted line unread and 21 had a search fail).
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { waitFor } from '@testing-library/react';
import { answered, findIt, holdItem, openSimple, pickBase, searchBox, settled, shippedEngine, want } from '../test/simplePage.tsx';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));
const rows = (): string[] => [...document.querySelectorAll('.s-pickrow')].map((r) => r.textContent ?? '');
/** How many of the page's next solves crash. One class for the whole file: the page keeps its worker between tests. */
const crash = { left: 0, seen: 0 };
const InProcess: typeof Worker = globalThis.Worker;
globalThis.Worker = class extends InProcess {
  override postMessage(msg: { id: number; req?: unknown }): void {
    if (!msg.req || crash.left <= 0) { super.postMessage(msg); return; }
    crash.left--;
    crash.seen++;
    setTimeout(() => this.onmessage?.({ data: { id: msg.id, type: 'error', message: 'out of memory' } } as MessageEvent), 1);
  }
};
beforeEach(() => { crash.left = 0; crash.seen = 0; });

describe('what used to fail', () => {
  it('finds a modifier by a short form and past a slip of the keyboard', async () => {
    const user = await openSimple();
    for (const [typed, found] of [['max hp', /maximum Life/], ['ligthning resistence', /Lightning Resistance/]] as const) {
      await user.clear(searchBox()!);
      await user.type(searchBox()!, typed);
      await waitFor(() => expect(rows().some((r) => found.test(r))).toBe(true));
    }
  }, 60_000);

  it('finds a modifier typed in a language the page is not in (2026-12-30)', async () => {
    const user = await openSimple();
    await pickBase(user, engine.data.bases.get('Amulets')!.bases![0]!);
    for (const [typed, found] of [['全部法術技能等級', /Level of all Spell Skills/], ['degats de froid', /Cold Damage/]] as const) {
      await user.clear(searchBox()!);
      await user.type(searchBox()!, typed);
      await waitFor(() => expect(rows().some((r) => found.test(r))).toBe(true), { timeout: 5000 });
    }
  }, 60_000);

  it('says why a search found nothing, once the typing stops', async () => {
    const user = await openSimple();
    await pickBase(user, 'Sapphire Ring');
    const note = (): string => document.querySelector('#plan-want .s-caveat')?.textContent ?? '';
    await user.type(searchBox()!, 'movement speed');
    expect(note()).toBe('');
    await waitFor(() => expect(note()).toBe("Rings can't have this mod. “movement speed” goes on: Boots, Jewels. To craft one of those, change the base in step 1."));
    await user.clear(searchBox()!);
    await waitFor(() => expect(note()).toBe(''));
    await user.type(searchBox()!, 'qwertyuiop');
    await waitFor(() => expect(note()).toBe('No mod matches “qwertyuiop”. Try one word of it, like “life” or “crit”, or press “Browse every mod”.'));
    // One a socketed rune brings is not refused: the note names the rune.
    await pickBase(user, engine.data.bases.get('Gloves_dex')!.bases![0]!);
    await user.clear(searchBox()!);
    await user.type(searchBox()!, 'projectile speed');
    await waitFor(() => expect(note()).toBe('This mod needs Kolr’s Hunt in the item. Tick it below, under “Runes in the item”.'));
  }, 60_000);

  it('says how to copy an item when the paste is none', async () => {
    const user = await openSimple();
    await holdItem(user, 'boots with movement speed pls');
    await waitFor(() => expect(document.querySelector('#plan-start .s-caveat')?.textContent).toMatch(/^This isn't an item we can read yet\. In the game/));
  }, 60_000);

  it('takes a held item copied off a site, without the game’s header', async () => {
    const user = await openSimple();
    await holdItem(user, 'Doom Loop\nSapphire Ring\nItem Level: 82\n+105 to maximum Life\n+42% fire res');
    await waitFor(() => expect(document.querySelector('#plan-start .s-cardwrap')?.textContent).toMatch(/Fire Resistance/));
  }, 60_000);

  it('tries a crashed step once more, alone, and still answers', async () => {
    crash.left = 1;
    const user = await openSimple();
    await want(user, 'maximum life');
    await findIt(user);
    await answered();
    await settled();
    expect(crash.seen).toBe(1);
  }, 280_000);

  it('says so when it crashes again', async () => {
    crash.left = 99; // another craft: the one above is remembered
    const user = await openSimple();
    await want(user, 'cold resistance');
    await findIt(user);
    await waitFor(() => expect([...document.querySelectorAll('.s-error')].some((e) => /out of memory/.test(e.textContent ?? ''))).toBe(true), { timeout: 30_000 });
    await settled();
    expect(crash.seen).toBeGreaterThanOrEqual(2);
  }, 60_000);
});
