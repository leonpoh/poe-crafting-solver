// The answer to a quick craft and every way of reading it, once browser tests (e2e/scenarios.spec.ts S18, S20–S29,
// S35, S40, S41, S44, S53), now drawn in jsdom on a real solve: Movement Speed on the default boots.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, cleanup, within, fireEvent } from '@testing-library/react';
import {
  shippedEngine, openSimple, want, findIt, findButton, answered, settled, results, pageErrors, type User,
} from '../test/simplePage.tsx';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

/** An installer published, as on the live site once it is: the step cards offer it only then (S46 without one). */
// S46 (no installer published) is in flows.form.test.tsx: the page asks for the installer once per load (OverlayPrompt.tsx).
const OVERLAY: [RegExp, () => Response] = [/\/downloads\/overlay\.json/, () => new Response(JSON.stringify({ version: '1.0.0', file: '/downloads/PoE-Crafting-Overlay-1.0.0.exe' }), { status: 200 })];

/** Movement Speed on the default boots, worked out, read one step at a time unless `oneStep` is false. */
async function quickCraft(opts: { oneStep?: boolean; overlay?: boolean } = {}): Promise<User> {
  const user = await openSimple({ oneStep: opts.oneStep ?? true, routes: opts.overlay === false ? [] : [OVERLAY] });
  await want(user, 'movement speed');
  await findIt(user);
  await answered();
  await settled();
  return user;
}
const T = 300_000;

describe('the answer to a quick craft', () => {
  it('S20 — the headline cost, the 9-in-10 line and what to buy', async () => {
    await quickCraft();
    const r = within(results());
    expect(r.getByText('This craft costs')).toBeInTheDocument();
    expect(r.getAllByText(/9 in 10/).length).toBeGreaterThan(0);
    expect(r.getByText('What it costs (average amounts)')).toBeInTheDocument();
    expect(r.getAllByRole('listitem').some((li) => /Orb|Omen|bone|Rib|Essence|base/.test(li.textContent ?? ''))).toBe(true);
  }, T);

  it('S21 — a result\'s "Next:" link opens that step, and Back and Forward move between steps', async () => {
    const user = await quickCraft();
    const r = within(results());
    const nav = within(r.getAllByRole('navigation', { name: 'Step navigation' })[0]!);
    expect(nav.getByRole('button', { name: '← Back' })).toBeDisabled();
    // The innermost result that says "Next: <move>": its last button is the step it goes to.
    const items = r.getAllByRole('listitem').filter((li) => /Next: /.test(li.textContent ?? ''));
    const item = items.find((li) => !items.some((o) => o !== li && li.contains(o)))!;
    const buttons = within(item).getAllByRole('button');
    const next = buttons[buttons.length - 1]!;
    expect(next.textContent).toMatch(/^\s*\d+\.\d+\s*$/);
    const to = (next.textContent ?? '').trim();
    const step = (s: string) => new RegExp(`Step ${s.replace('.', '\\.')}`);
    await user.click(next);
    await waitFor(() => expect(r.getAllByText(step(to)).length).toBeGreaterThan(0));
    await user.click(nav.getByRole('button', { name: '← Back' }));
    await waitFor(() => expect(r.getAllByText(/Step 1\.1/).length).toBeGreaterThan(0));
    await user.click(nav.getByRole('button', { name: 'Forward →' }));
    await waitFor(() => expect(r.getAllByText(step(to)).length).toBeGreaterThan(0));
  }, T);

  it('S22 — "Show the whole plan" draws every step', async () => {
    const errors = pageErrors();
    const user = await quickCraft();
    await user.click(within(results()).getByRole('button', { name: 'Show the whole plan' }));
    await waitFor(() => expect(within(results()).getAllByText(/^Every step of the plan/).length).toBeGreaterThan(0));
    expect(errors).toEqual([]);
  }, T);

  it('S23 — "Show every outcome" opens', async () => {
    const user = await quickCraft();
    await user.click(within(results()).getAllByText('Show every outcome')[0]!);
    await waitFor(() => expect(results().querySelector('details[open]')).not.toBeNull());
    // Your mods with the numbers you asked for, as on the cards: it said "X% increased Movement Speed" (2026-12-30).
    const said = [...results().querySelectorAll('.s-walk')].map((x) => x.textContent).join(' ');
    expect(said).toMatch(/\d+[–\d)]*%? (?:increased|to) /);
    expect(said).not.toMatch(/\bX\b/);
  }, T);

  it('S24 — the plan opens as a map and closes again (Escape)', async () => {
    const errors = pageErrors();
    const user = await quickCraft();
    const open = within(results()).getAllByRole('button', { name: 'Map of the whole plan' })[0]!;
    await user.click(open);
    const map = await screen.findByRole('dialog', { name: 'Map of the whole plan' });
    await waitFor(() => expect(map.querySelector('.pm-card[data-card]')).not.toBeNull());
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Map of the whole plan' })).toBeNull());
    expect(within(results()).getAllByRole('button', { name: 'Map of the whole plan' }).length).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  }, T);

  it('S25 — resting on a move explains why the plan makes it', async () => {
    const user = await quickCraft();
    await user.hover(results().querySelector<HTMLElement>('button.why')!);
    expect((await within(results()).findAllByRole('tooltip')).length).toBeGreaterThan(0);
  }, T);

  it('S26 — Start crafting opens the step cards, one step at a time, from the recipe too', async () => {
    const user = await quickCraft();
    const views = within(within(results()).getByRole('group', { name: 'How to show the plan' }));
    await user.click(views.getByRole('button', { name: 'Recipe' }));
    await waitFor(() => expect(results().querySelector('[data-recipe-row]')).not.toBeNull());
    await user.click(within(results()).getByRole('button', { name: 'Start crafting' }));
    expect(screen.queryByRole('dialog', { name: 'Craft along' })).toBeNull();
    await waitFor(() => expect(results().querySelector('.lv-one')).not.toBeNull());
    expect(within(results()).getAllByRole('button', { name: '← Back' }).length).toBeGreaterThan(0);
    expect(localStorage.getItem('simple-plan-view2')).toBe('cards');
  }, T);

  it('S27 — the step cards offer the overlay; "Download the overlay" opens the Tools page at its card; Share copies a link to this plan', async () => {
    const user = await quickCraft();
    const ask = await waitFor(() => { const a = results().querySelector<HTMLElement>('.s-alttab'); expect(a).not.toBeNull(); return a!; });
    expect(within(ask).getByText('Sick of alt-tabbing?')).toBeInTheDocument();
    expect(within(ask).queryByRole('button', { name: 'Open this plan in the overlay' })).toBeNull();
    await user.click(within(ask).getByRole('button', { name: 'Download the overlay' }));
    await waitFor(() => expect(within(document.querySelector<HTMLElement>('#tool-overlay')!).getByRole('heading', { name: 'In-game overlay' })).toBeInTheDocument());
    await user.click(within(screen.getAllByRole('navigation', { name: 'Pages' })[0]!).getByRole('link', { name: 'Plan a craft' }));
    const copied: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (t: string) => { copied.push(t); return Promise.resolve(); } } });
    await user.click(await within(results()).findByRole('button', { name: /^Share this craft$/ }));
    await waitFor(() => expect(screen.getAllByText(/^Link copied/).length).toBeGreaterThan(0), { timeout: 30_000 });
    expect(copied[0]).toMatch(/simple\.html\?/);
    expect(copied[0]).toMatch(/[?&]c=/);
  }, T);

  it('S29 — a copied link offers "Open this plan in the overlay" once downloaded, and in the overlay app asks the app to open it', async () => {
    // The overlay app loads a plan's link with ?overlay=1 and hands the page each item the game copies (overlayEvents.ts).
    const errors = pageErrors();
    const user = await quickCraft();
    const copied: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (t: string) => { copied.push(t); return Promise.resolve(); } } });
    await user.click(await within(results()).findByRole('button', { name: /^Share this craft$/ }));
    await waitFor(() => expect(screen.getAllByText(/^Link copied/).length).toBeGreaterThan(0), { timeout: 30_000 });
    expect(copied[0]).toMatch(/[?&]c=/);
    const link = new URL(copied[0]!);
    const at = link.pathname + link.search;
    // Once this browser has downloaded it, the strip offers to open the plan there instead.
    cleanup();
    localStorage.setItem('poe2htc.overlay.downloaded.v1', '1');
    await openSimple({ url: at, oneStep: true, keepStorage: true, routes: [OVERLAY] });
    await answered();
    await waitFor(() => expect(within(results().querySelector<HTMLElement>('.s-alttab')!).getByRole('button', { name: 'Open this plan in the overlay' })).toBeInTheDocument());
    // In the overlay app's own window, off the overlay view, the same button asks the app to open the plan there
    // (overlay/inApp.ts), not the browser's link scheme.
    cleanup();
    let sent = '';
    (window as unknown as { overlayApp?: object }).overlayApp = { version: '0.3.0', checkKey: () => 'Alt+S', openPlan: (l: string) => { sent = l; } };
    try {
      await openSimple({ url: at, oneStep: true, keepStorage: true, routes: [OVERLAY] });
      await answered();
      const open = await waitFor(() => within(results().querySelector<HTMLElement>('.s-alttab')!).getByRole('button', { name: 'Open this plan in the overlay' }));
      await user.click(open);
      await waitFor(() => expect(sent).toContain('c='));
    } finally {
      delete (window as unknown as { overlayApp?: object }).overlayApp;
    }
    // The overlay view itself (?overlay=1, read once as the page loads) is flows.overlay.test.tsx's.
    expect(errors).toEqual([]);
  }, T);

  it('S28 — the tip closes', async () => {
    const user = await quickCraft();
    const close = within(results()).queryByRole('button', { name: 'Close tip' });
    if (!close) return;
    await user.click(close);
    await waitFor(() => expect(within(results()).queryByRole('button', { name: 'Close tip' })).toBeNull());
  }, T);

  it('S35 — a step card whose picture fails to load is drawn with text only', async () => {
    await quickCraft();
    const one = results().querySelector('.lv-one')!;
    const img = one.querySelector<HTMLImageElement>('.fl-from .mc-art')!;
    expect(img).not.toBeNull();
    fireEvent.error(img);
    await waitFor(() => expect(one.querySelectorAll('.fl-from .mc.mc-art-missing')).toHaveLength(1));
    // The class hides the picture (stepcard.css); the plate and mods stay.
    expect(one.querySelector('.fl-from .mc-head')).not.toBeNull();
  }, T);

  it('S41 — a step card is marked to slide in from the side it comes from, only once the player moves, and not with Reduce motion', async () => {
    const user = await quickCraft();
    const ladder = results().querySelector('ol.lv')!;
    expect(ladder.className).not.toMatch(/fx-(fwd|back)/);
    await user.click(results().querySelector<HTMLElement>('.lv-one .fl-go')!);
    await waitFor(() => expect(ladder).toHaveClass('fx-fwd'));
    await user.click(within(results()).getAllByRole('button', { name: '← Back' })[0]!);
    await waitFor(() => expect(ladder).toHaveClass('fx-back'));
    // The site's own Reduce motion switch, in the footer: the page is marked calm, which stops every effect (Calm.tsx).
    await user.click(screen.getByRole('button', { name: 'Reduce motion: off' }));
    expect(document.documentElement).toHaveClass('s-calm');
  }, T);

  it('S44 — the plan reads as a recipe: steps on the left, tick boxes and a Start to Finish bar, the item at the step you read on the right', async () => {
    const errors = pageErrors();
    const user = await quickCraft({ oneStep: false });
    const r = within(results());
    expect(r.getByRole('heading', { name: /How to craft your/ })).toBeInTheDocument();
    // One step at a time is the default and the first button (the maintainer's call, 2026-12-07); the recipe is one click away.
    const views = within(r.getByRole('group', { name: 'How to show the plan' })).getAllByRole('button');
    expect(views[0]).toHaveTextContent('One step at a time');
    expect(views[0]).toHaveAttribute('aria-pressed', 'true');
    expect(r.getAllByRole('button', { name: '← Back' }).length).toBeGreaterThan(0);
    await user.click(views[1]!);
    await waitFor(() => expect(views[1]).toHaveAttribute('aria-pressed', 'true'));
    await waitFor(() => expect(results().querySelector('[data-recipe-row]')).not.toBeNull());
    expect(r.getByRole('link', { name: /Buy this base on trade/ }).getAttribute('href')).toMatch(/pathofexile\.com\/trade2/);
    expect(r.getByText(/About [\d.]+ white bases used on average/)).toBeInTheDocument();
    expect(r.queryAllByRole('button', { name: '← Back' })).toHaveLength(0);
    // Tick the first step: the bar counts it, and it is kept for this plan.
    const bar = r.getByRole('group', { name: 'Your progress' });
    expect(bar).toHaveTextContent(/0 of \d+ moves ticked/);
    await user.click(r.getByRole('button', { name: /^Move 1\.1: Done\? Tick it/ }));
    await waitFor(() => expect(bar).toHaveTextContent(/1 of \d+ moves ticked/));
    expect(r.getByRole('button', { name: /^Move 1\.1: Done, click to untick/ })).toHaveAttribute('aria-pressed', 'true');
    // The step list jumps to a card, and the item panel names the step you are reading.
    const steps = within(r.getByRole('navigation', { name: 'Steps' }));
    await user.click(steps.getAllByRole('button', { name: /^Go to step 1\.2/ })[0]!);
    await waitFor(() => expect(r.getByRole('complementary', { name: 'Your item at the step you are reading' })).toHaveTextContent(/Your item at step 1\.\d/));
    // One step at a time is one click away, and remembered.
    await user.click(r.getByRole('button', { name: 'One step at a time' }));
    await waitFor(() => expect(r.getAllByRole('button', { name: '← Back' }).length).toBeGreaterThan(0));
    expect(localStorage.getItem('simple-plan-view2')).toBe('cards');
    // One card per item and move in a goal: a roll back onto the same item says "again", never a new card of it
    // (2026-12-17). A Whittling move may split by junk level.
    await user.click(r.getAllByRole('button', { name: 'Show the whole plan' })[0]!);
    await waitFor(() => expect(results().querySelectorAll('li.fl-step').length).toBeGreaterThan(1));
    const looks = [...results().querySelectorAll('li.fl-step')].map((e) => {
      const lines = [...e.querySelectorAll('.fl-from li[class^="mc-"]')].map((l) => `${l.className}:${(l.textContent ?? '').trim()}`).join(',');
      const orb = (e.querySelector('.fl-orb b')?.textContent ?? '').trim();
      const goal = (e.querySelector('.fl-num')?.textContent ?? '').split('.')[0];
      return `${goal}|${lines}|${orb}`;
    }).filter((k) => !/Whittling/.test(k));
    expect(looks.filter((k, i) => looks.indexOf(k) !== i)).toEqual([]);
    expect(errors).toEqual([]);
  }, T);

});

describe('around a run', () => {
  it("S18 — pressing Find asks first, with a rough time for the craft's tier 1 mods; \"Don't ask again\" sticks for small crafts", async () => {
    const user = await openSimple();
    localStorage.removeItem('poe2htc.simple.askRun.v1');
    await want(user, 'movement speed');
    await user.click(findButton());
    const ask = await screen.findByRole('alertdialog');
    expect(ask).toHaveTextContent('Before it starts');
    expect(ask).toHaveTextContent(/orking it out takes/);
    await user.click(within(ask).getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await user.click(findButton());
    const again = await screen.findByRole('alertdialog');
    await user.click(within(again).getByRole('checkbox'));
    await user.click(within(again).getByRole('button', { name: 'Start working it out' }));
    await answered();
    await settled();
    await user.click(screen.getByRole('button', { name: 'Find the cheapest way' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await answered();
  }, T);

  it('S40 — the planner\'s jump strip names its four parts and jumps; "Your plan" waits for one', async () => {
    const errors = pageErrors();
    // A mouse screen: the jump puts the cursor in the part's first box (a phone would open its keyboard).
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(pointer: fine)', media: q, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined }));
    const user = await openSimple();
    const strip = screen.getByRole('navigation', { name: 'Parts of the planner' });
    expect([...strip.querySelectorAll('.jump-name')].map((n) => n.textContent)).toEqual(['Where you start', 'The item you want', 'Prices', 'Your plan']);
    const s = within(strip);
    expect(s.getByRole('link', { name: /Your plan/ })).toHaveAttribute('aria-disabled', 'true');
    // Each pill says where its part stands, and the waiting plan says how to get one (a player's report, 2026-12-05).
    expect(s.getByRole('link', { name: /The item you want/ })).toHaveTextContent('No mods yet');
    fireEvent.click(s.getByRole('link', { name: /Your plan/ }));
    await waitFor(() => expect(s.getByRole('status')).toHaveTextContent('First add a mod you want'));
    await user.click(s.getByRole('link', { name: /Prices/ }));
    await waitFor(() => expect(s.getByRole('link', { name: /Prices/ })).toHaveAttribute('aria-current', 'step'));
    // The part it went to lights up, and the cursor is in its first box: a click shows where it went.
    await waitFor(() => expect(document.querySelector('#plan-prices')).toHaveClass('jump-lit'));
    await waitFor(() => expect(document.activeElement).toBe(document.querySelector('#plan-prices input')));
    expect(window.location.hash).not.toMatch(/plan-prices/);
    await want(user, 'movement speed');
    await findIt(user);
    await answered();
    await waitFor(() => expect(s.getByRole('link', { name: /Your plan/ })).not.toHaveAttribute('aria-disabled', 'true'));
    expect(errors).toEqual([]);
  }, T);

  it('S53 — a rune ticked for the item shows on every step card: its socket on the picture and a line naming it', async () => {
    const user = await openSimple({ oneStep: true });
    await want(user, 'movement speed');
    await user.click(screen.getByLabelText(/Serle/));
    await findIt(user);
    await answered();
    await settled();
    const one = results().querySelector('.lv-one')!;
    const now = one.querySelector('.fl-from .mc')!;
    // The game's own picture of the socket that holds Serle's Triumph, on the item's picture, never the rune's icon.
    expect(now.querySelectorAll('svg.mc-socketed image[href$="/sockets/WarpedRuneSocketFilledSpecial.png"]')).toHaveLength(1);
    expect(now.querySelector('.mc-sock-in')).toHaveTextContent('Serle’s Triumph socketed');
    expect(now.querySelector('.mc-rune-effect')).toHaveTextContent('+1 Suffix Modifier allowed');
    expect(one.querySelector('.fl-out .mc-sock-in')).not.toBeNull();
  }, T);
});
