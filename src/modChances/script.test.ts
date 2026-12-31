// The Mod weights pages' own script (public/mods/mods.js) on the pages as written: what a press, a tag or a search does.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { kindPages, kinds, data } from './data.ts';
import { kindPage, listPage } from './page.ts';
import { decodeCraft } from '../simple/share.ts';

const PAGES = kindPages();
const KINDS = kinds(PAGES);
const SCRIPT = readFileSync('public/mods/mods.js', 'utf8');
/** Draw a page and run its script on it; '' is the list of every item. */
function open(slug: string): void {
  const html = slug ? kindPage(PAGES.find((p) => p.slug === slug)!, PAGES, KINDS) : listPage(PAGES, KINDS);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  document.body.className = doc.body.className;
  document.body.innerHTML = doc.body.innerHTML;
  // Its listeners sit on the document, so each page gets a document of its own listeners.
  vi.spyOn(document, 'addEventListener').mockImplementation((type, fn) => { document.body.addEventListener(type, fn as EventListener); });
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- the page's own committed script, run as the page runs it
  new Function(SCRIPT)();
}
afterEach(() => { vi.restoreAllMocks(); document.documentElement.replaceChild(document.createElement('body'), document.body); localStorage.clear(); });

const el = (sel: string): HTMLElement => document.querySelector<HTMLElement>(sel)!;
const press = (sel: string): void => el(sel).click();
const type = (sel: string, text: string): void => { const i = document.querySelector<HTMLInputElement>(sel)!; i.value = text; i.dispatchEvent(new Event('input', { bubbles: true })); };
const craftOf = (a: Element) => decodeCraft(new URL(a.getAttribute('href')!, 'https://x.test').searchParams.get('c')!, data())!.craft;
const rowOf = (label: RegExp): Element => [...document.querySelectorAll('.ds:not([hidden]) li.m')].find((li) => label.test(li.querySelector('.mn')!.textContent))!;

describe('the planner links on an item page', () => {
  it('the button names the item and opens it, not the last craft', () => {
    open('staves');
    const c = craftOf(el('.plan-any'));
    expect(data().bases.get(c.baseId)!.category).toBe('Staves');
    expect(c.baseName).toBe(el('.bsel b').textContent);
    expect(c.targets).toEqual([]);
    expect(c.level).toBe(82);
  });

  it('keep the base and item level picked on the page, and aim for the best tier that level can roll', () => {
    open('rings');
    press('.bc[data-n="Dusk Ring"]');
    press('[data-set="65"]');
    const res = rowOf(/to Fire Resistance$/).querySelector('.plan')!;
    const ils = [...rowOf(/to Fire Resistance$/).querySelectorAll<HTMLElement>('.tt tbody tr')].map((tr) => Number(tr.dataset.il));
    expect(craftOf(res)).toMatchObject({ baseName: 'Dusk Ring', level: 65, targets: [{ modId: 'Rings/FireResistance', tierDisplay: ils.findIndex((x) => x <= 65) + 1 }] });
    expect(ils[0]).toBeGreaterThan(65);
    expect(craftOf(el('.plan-any'))).toMatchObject({ baseName: 'Dusk Ring', level: 65, targets: [] });
    expect(data().bases.get(craftOf(res).baseId)!.limits).toMatchObject({ prefixes: 4, suffixes: 2 });
  });

  it('a Genesis Tree ring opens as one', () => {
    open('rings');
    press('[data-gen]:not([data-gen=""])');
    expect(data().bases.get(craftOf(el('.ds:not([hidden]) .plan')).baseId)!.genesis).toBeDefined();
  });
});

describe('finding on the pages', () => {
  it('a tag leaves the desecrated and essence lists, so their links still lead somewhere', () => {
    open('rings');
    press('.tf[data-tag="life"]');
    expect(document.querySelectorAll('.ds:not([hidden]) li.m:not([hidden])').length).toBeLessThan(10);
    expect(el('.dsec').hidden).toBe(false);
    expect(el('.dsec').querySelectorAll('.dl li[hidden]')).toHaveLength(0);
  });

  it('a link to a list the search has emptied goes with it', () => {
    open('rings');
    const jump = (): HTMLElement => el('[data-jump=".dsec"]').parentElement!;
    expect(jump().hidden).toBe(false);
    type('#q', 'to maximum Life');
    expect(el('.dsec').hidden).toBe(true);
    expect(jump().hidden).toBe(true);
    type('#q', '');
    expect(jump().hidden).toBe(false);
  });

  it.each([['rings', 'Ring'], ['wands', 'Wand'], ['belts', 'Belt'], ['staves', 'Staff'], ['shields', 'Shield'], ['jewels', 'Jewel'], ['body armours', 'Body armour']])('the list finds %s', (typed, card) => {
    open('');
    type('#kq', typed);
    expect([...document.querySelectorAll('.klist > li:not([hidden]) .kcard b')].map((b) => b.textContent)).toContain(card);
  });
});

describe('what the pages write', () => {
  const html = new Map(PAGES.map((p) => [p.slug, kindPage(p, PAGES, KINDS)]));
  it('no minus sign before "reduced", and one is singular', () => {
    for (const [slug, h] of html) {
      expect(h.match(/(?:^|[>\s])-\d[^<>"%]*% (?:reduced|faster)/g) ?? [], slug).toEqual([]);
      expect(h, slug).not.toMatch(/\b1\u00a0tiers|>1 bases/);
    }
    expect(html.get('crossbows')).toContain('>15–35% reduced Attribute Requirements<');
  });
  it('added damage and Light Radius say every number, and the best crossbow tier its two bolts', () => {
    expect(html.get('rings')).toContain('>Adds 1–29 to 3–45 Fire damage to Attacks<');
    expect(html.get('rings')).toContain('<td>25–29 to 37–45</td>');
    expect(html.get('two-hand-swords')).toContain('<td>15% / +41–60</td>');
    expect(html.get('crossbows')).toContain('>Loads 1–2 additional bolts<');
  });
});

describe('what the pages say', () => {
  const html = new Map(PAGES.map((p) => [p.slug, kindPage(p, PAGES, KINDS)]));
  it('the list says so when no item matches', () => {
    open('');
    type('#kq', 'zzz');
    expect(el('.knone').hidden).toBe(false);
    type('#kq', 'ring');
    expect(el('.knone').hidden).toBe(true);
  });

  it('marks a best tier the item level locks, in the table and in the opened row', () => {
    open('rings');
    const row = (): Element => rowOf(/to Fire Resistance$/);
    const said = (): string => [...row().querySelectorAll<HTMLElement>('.btl > :not([hidden])')].map((x) => x.textContent).join(': ');
    expect(row().querySelector('.tl')!.classList.contains('need')).toBe(false);
    expect(said()).toMatch(/^41–45: 1\u00a0in\u00a0\d+ per modifier an orb adds, from item level 82\.$/);
    press('[data-set="65"]');
    expect(row().querySelector('.tl')!.classList.contains('need')).toBe(true);
    expect(said()).toBe('41–45: needs item level 82.');
  });

  it('a jewel page asks nothing its assumed weights and its one base can\'t answer', () => {
    const faq = (slug: string): string => html.get(slug)!.split('id="faq"')[1]!.split('</section>')[0]!;
    for (const slug of ['jewel-ruby', 'jewel-diamond', 'jewel-time-lost-ruby']) expect(faq(slug), slug).not.toMatch(/most common|rarest|item level|different number/);
    expect(faq('jewel-ruby')).toContain('How many modifiers can a ruby hold?');
    expect(faq('rings')).toMatch(/most common.*rarest.*item level.*different number/s);
    for (const [slug, h] of html) expect(h, slug).not.toMatch(/rubys/i);
  });

  it('a Desecration is not said to show three of the desecrated ones', () => {
    for (const [slug, h] of html) expect(h, slug).not.toContain('three of these');
  });
});
