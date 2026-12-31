// The site's colour and type tokens, each with what it MEANS on the page: the design reference (DesignApp.tsx) draws a
// swatch per token, its value read from the live stylesheet, never copied here, so the page can't drift from the site.
// tokens.test.ts fails when a stylesheet gains a :root token this list does not explain.

export interface Token { readonly name: string; readonly use: string }
export interface TokenGroup { readonly title: string; readonly note: string; readonly tokens: readonly Token[] }

export const TOKEN_GROUPS: readonly TokenGroup[] = [
  {
    title: 'Page and surfaces',
    note: 'A warm near-black page in low light, beside the game, often at night. Panels sit one step lighter; inputs sit in a darker well.',
    tokens: [
      { name: '--bg', use: 'The page behind everything' },
      { name: '--panel', use: 'Cards and panels (.s-card)' },
      { name: '--panel-2', use: 'Buttons, the on tab, raised rows' },
      { name: '--well', use: 'Inputs, notes (.s-caveat), sunk areas' },
      { name: '--line', use: 'Card borders and dividers' },
      { name: '--line-2', use: 'Input and button borders' },
    ],
  },
  {
    title: 'Text',
    note: 'Parchment ink. Muted for secondary text; faint only for small print and placeholders.',
    tokens: [
      { name: '--ink', use: 'Body text' },
      { name: '--muted', use: 'Secondary text, labels' },
      { name: '--faint', use: 'Small print (.s-fine), placeholders, junk mods' },
    ],
  },
  {
    title: 'Accent and verdicts',
    note: 'One amber accent for the action and links. Good and bad only for a verdict (profit, a check that failed).',
    tokens: [
      { name: '--accent', use: 'The main button (.s-primary), links, focus ring' },
      { name: '--accent-ink', use: 'Text on the accent' },
      { name: '--good', use: 'A gain, a pass' },
      { name: '--bad', use: 'A loss, an error (.s-error)' },
    ],
  },
  {
    title: 'Mods on an item (the maintainer\'s colours)',
    note: 'Prefix blue, suffix purple, desecrated green, fractured gold. Green means desecrated ONLY; a target item is framed gold.',
    tokens: [
      { name: '--pre', use: 'Prefix mods and their P tag' },
      { name: '--suf', use: 'Suffix mods and their S tag' },
      { name: '--desecrated', use: 'A desecrated mod, a bone, nothing else' },
      { name: '--gold', use: 'A fractured mod, the "Fracture here?" panel, the goal frame' },
      { name: '--fractured', use: 'Fractured lines inside the item box' },
      { name: '--implicit', use: 'Implicit lines inside the item box' },
    ],
  },
  {
    title: 'Item rarity (the game\'s own)',
    note: 'The name band of an item box, after the game\'s tooltip.',
    tokens: [
      { name: '--normal', use: 'White (normal) item name; also the base\'s name' },
      { name: '--magic', use: 'Magic item name' },
      { name: '--rare', use: 'Rare item name; also every page heading (h1, h3)' },
      { name: '--unique', use: 'Unique item name' },
    ],
  },
  {
    title: 'What a roll does (step card results)',
    note: 'Each result on a step card is tinted by what it does to the craft, with a chance bar in the same colour.',
    tokens: [
      { name: '--o-done', use: 'The item is finished' },
      { name: '--o-progress', use: 'Closer to the goal' },
      { name: '--o-onward', use: 'Goes on to the next step' },
      { name: '--o-same', use: 'No change worth noting' },
      { name: '--o-setback', use: 'A step back' },
      { name: '--o-restart', use: 'Start over' },
    ],
  },
  {
    title: 'Library card frame',
    note: 'The bronze frame around each library item card.',
    tokens: [{ name: '--lib-frame', use: 'The frame\'s line' }],
  },
];

/** The non-colour tokens: fonts, the ornament, the easing. Shown by name, not as swatches. */
export const OTHER_TOKENS: readonly Token[] = [
  { name: '--display', use: 'Headings: Cormorant SC (served from /fonts/, never Google Fonts)' },
  { name: '--body', use: 'Everything else: Source Sans 3' },
  { name: '--tip', use: 'The item box lettering: the site\'s plain font (the maintainer\'s call 2026-12-07)' },
  { name: '--orn', use: 'Our own ornament (line, diamond, dot), tinted by mask' },
  { name: '--ease-out', use: 'The one easing every effect uses' },
  { name: '--jump-clear', use: 'How far below the top a link lands on a tall step card, so the bars that stick there do not cover it' },
  { name: '--lib-c-tl', use: 'Library frame corner (top left); -tr, -br, -bl the other three' },
  { name: '--lib-c-tr', use: 'Library frame corner' },
  { name: '--lib-c-br', use: 'Library frame corner' },
  { name: '--lib-c-bl', use: 'Library frame corner' },
];
