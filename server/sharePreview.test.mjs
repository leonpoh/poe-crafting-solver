import { describe, it, expect, vi } from 'vitest';
import { encode } from './json.mjs';
import { previewOf, sharePages, withPreview, MAX_PREVIEW_GZ } from './sharePreview.mjs';

// A SHARED PLAN'S LINK PREVIEW: chat apps read the head and never run the page, so the server names the craft
// and its cost there, from the saved plan only (never the link's own text), and keeps the page's own head for
// anything it can't read.

const craft = (w) => Buffer.from(JSON.stringify({ v: 1, m: 'w', b: 'Boots', lv: 82, t: [['a', 4], ['b', 4], ['c', 4]], sp: 1, o: 'a', ...w })).toString('base64url');
const at = (expectedCost, bound = 'exact') => ({ markov: { applicable: true, feasible: true, expectedCost, bound } });
const req = { kind: 'lab', from: { baseId: 'Boots', level: 82 }, targets: [] };
const plan = (w, bound) => encode({ v: 1, craft: craft(w), asOf: '2026-11-24T06:00:00Z', rates: { divine: 400 }, stages: [{ req, result: at(1120, bound) }] });
const PAGE = '<html><head>\n    <title>PoE Crafting Solver</title>\n    <meta property="og:title" content="site" />\n    <meta name="twitter:description" content="site d" />\n  </head><body></body></html>';

describe('a shared plan\'s link preview', () => {
  it('names the base and the cost the saved plan adds up to, its mods and its price day', () => {
    const p = previewOf(plan({ n: 'Bladed Shoes' }));
    expect(p.title).toBe('Bladed Shoes: about 2.8 div | PoE Crafting Solver');
    expect(p.description).toBe('3 mods · every step with its odds · poe.ninja prices of 2026-11-24, white base left out.');
  });

  it('counts no mods for a craft by the mods a player does not want: it names only some of the finished item', () => {
    expect(previewOf(plan({ n: 'Bladed Shoes', av: { no: ['/FireResistance'] } })).description).toMatch(/^every step with its odds/);
  });

  // The page's total has the item's quality, runes and Perfect Flux; the preview left them out until 2026-12-30.
  it('counts the rune the item sockets, at today\'s prices', () => {
    const gloves = encode({ v: 1, craft: craft({ n: 'Bladed Shoes' }), asOf: '2026-11-24T06:00:00Z', rates: { divine: 400 },
      stages: [{ req: { kind: 'lab', from: { baseId: 'Gloves_dex', level: 82 }, targets: [], runes: ['kolrs-hunt'] }, result: at(1120) }] });
    expect(previewOf(gloves).title).toMatch(/about 2\.8 div/);
    expect(previewOf(gloves, { 'rune:kolrs-hunt': 1200 }).title).toMatch(/about 5\.8 div/);
  });

  it('counts the quality the craft asks for, not the usual one', () => {
    const ring = (q) => encode({ v: 1, craft: craft({ n: 'Ruby Ring', b: 'Rings', t: [['Rings/FireResistance', 1]], ...q }), asOf: '2026-11-24T06:00:00Z', rates: { divine: 400 },
      stages: [{ req: { kind: 'lab', from: { baseId: 'Rings', level: 82 }, targets: [{ modId: 'Rings/FireResistance', tierDisplay: 1 }] }, result: at(1120) }] });
    const cost = (q) => Number(/about ([\d.]+) div/.exec(previewOf(ring(q), { 'catalyst:xophs': 400 }).title)[1]);
    expect(cost({ q: 0 })).toBeCloseTo(2.8, 6);
    expect(cost({})).toBeGreaterThan(cost({ q: 5 }));
    expect(cost({ q: 5 })).toBeGreaterThan(2.8);
  });

  it('says "at most" for a ceiling, never a bare number', () => {
    expect(previewOf(plan({ n: 'Bladed Shoes' }, 'upper')).title).toMatch(/^Bladed Shoes: at most 2\.8 div/);
  });

  it('never shows a name the game data does not have: a written-in name reads "A shared craft"', () => {
    expect(previewOf(plan({ n: 'FREE DIVINES at scam.example' })).title).toMatch(/^A shared craft: about/);
  });

  it('a plan that can\'t be read is no preview', () => {
    expect(previewOf('not a plan')).toBeNull();
    expect(previewOf(encode({ v: 1, craft: 'x', rates: { divine: 400 }, stages: [{ req, result: { markov: { feasible: false } } }] }))).toBeNull();
  });

  it('replaces the page\'s title and its preview tags, escaped, and keeps the rest', () => {
    const html = withPreview(PAGE, { title: 'A "b" <c>', description: 'd & e' });
    expect(html).toContain('<title>A &quot;b&quot; &lt;c&gt;</title>');
    expect(html).toContain('<meta property="og:description" content="d &amp; e" />');
    expect(html).not.toContain('content="site"');
    expect(html.match(/og:title/g)).toHaveLength(1);
    expect(html).toContain('<body></body>');
    expect(withPreview(PAGE, null)).toBe(PAGE);
  });

  it('writes a "$" in the preview as itself: a saved plan\'s text never pastes the page into its own head', () => {
    // String.replace reads "$`", "$'" and "$&" in a replacement string as parts of the page.
    const html = withPreview(PAGE, { title: "a $` b $' c $& d", description: '$$ e' });
    expect(html).toContain("<title>a $` b $&#39; c $&amp; d</title>");
    expect(html).toContain('<meta property="og:description" content="$$ e" />');
    expect(html.match(/<head>/g)).toHaveLength(1);
    expect(html.match(/<body>/g)).toHaveLength(1);
  });

  it('names the price day only when the saved plan carries a date: anyone can write a plan\'s other text', () => {
    const forged = encode({ v: 1, craft: craft({ n: 'Bladed Shoes' }), asOf: 'FREE DIVS!', rates: { divine: 400 }, stages: [{ req, result: at(1120) }] });
    expect(previewOf(forged).description).toBe('3 mods · every step with its odds · white base left out.');
  });

  it('reads a plan once, and never unzips one too big to read quickly', async () => {
    const text = plan({ n: 'Bladed Shoes' });
    const withPlan = vi.fn(async (_id, use) => use(JSON.parse(text)));
    const pageFor = sharePages({ page: () => PAGE, sizeOf: async (id) => (id === 'big' ? MAX_PREVIEW_GZ + 1 : 10), withPlan });
    expect(await pageFor('ok')).toContain('Bladed Shoes: about 2.8 div');
    await pageFor('ok');
    expect(withPlan).toHaveBeenCalledTimes(1);
    expect(await pageFor('big')).toBe(PAGE);
    expect(withPlan).toHaveBeenCalledTimes(1);
  });
});
