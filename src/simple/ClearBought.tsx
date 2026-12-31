// The first card of a plan that starts from a base bought already fractured (boughtPlans.ts `already`, and step 0's third
// way, stepZeroWays.ts `locked`): its other mods come off with Orbs of Annulment, drawn as fracture first's own annul card
// (LockIn.tsx). Until 2026-12-29 those orbs were in the cost and on no card, and no shopping list named them.
import { useRef, type ReactNode } from 'react';
import { LockInBand, type LockCard } from './LockIn.tsx';
import type { MiniLine } from './MiniCard.tsx';
import type { Caps, ItemLook } from './StateStrip.tsx';
import { jumpTo } from './jump.ts';
import { useI18n } from './I18n.tsx';

/** The card: the Rare as it is sold, with `n` mods besides `mod`, and the Annulments that take them off. */
export function clearCard(mod: MiniLine, n: number): LockCard {
  const held: MiniLine = { ...mod, fractured: true };
  const others = Array.from({ length: n }, (): MiniLine => ({ t: 'Any mod', k: 'junk' }));
  return {
    kind: 'annul', loose: true, from: { rarity: 'rare', lines: [held, ...others] }, orbs: others.map(() => 'Orb of Annulment'),
    outs: [{ p: 1, item: { rarity: 'rare', lines: [held, ...others.map((l) => ({ ...l, removed: true }))] } }],
  };
}

/** The shopping list with those orbs in it: `n` for the first base, and for every other one the step buys. */
export function withClearing(shop: readonly { readonly name: string; readonly count: number }[], n: number): { name: string; count: number }[] {
  const bases = 1 + (shop.find((x) => x.name === 'New white base')?.count ?? 0);
  const has = shop.some((x) => x.name === ANNUL);
  return [...shop.map((x) => (x.name === ANNUL ? { ...x, count: x.count + n * bases } : { ...x })), ...(has ? [] : [{ name: ANNUL, count: n * bases }])]
    .sort((a, b) => b.count - a.count);
}
export const ANNUL = 'Orb of Annulment';

const ID = 'clear';

export function ClearBought({ mod, n, cost, look, caps, icons }: {
  /** The fractured mod, as the cards name it. */
  mod: MiniLine;
  n: number;
  /** What the orbs for one base cost, as the page writes it. */
  cost: string;
  look: ItemLook; caps: Caps; icons: (label: string) => ReactNode;
}) {
  const { t } = useI18n();
  const box = useRef<HTMLElement>(null);
  /** On to whatever the page draws after this card: the quality, or the first part's first card. */
  const goOn = () => {
    let el = box.current?.nextElementSibling;
    while (el && !el.matches('section')) el = el.nextElementSibling;
    const card = el?.querySelector<HTMLElement>('.lv-one, .fl-step');
    if (card) jumpTo(card, 'start'); else if (el) jumpTo(el as HTMLElement, 'start');
  };
  return (
    <section className="s-card s-result" ref={box} data-testid="clear-first">
      <h2>{t('clear.title')}</h2>
      <p className="s-muted">{t('clear.why', { n, cost })}</p>
      <ol className="lv">
        {/* Numbered 1.1: with one of the wanted mods on it already, the plan's own cards start at 2.1. */}
        <LockInBand cards={[clearCard(mod, n)]} spots={['1-1']} cur="1-1" whole={false} no={1} idp={ID} look={look} caps={caps} icons={icons}
          part={0} level={-1} nav={() => null} to={() => undefined} toStart={() => undefined} onDone={() => undefined} lockName={mod.t} next={1} success={1} bought
          listed="Annul the other mods" end={<><b className="fl-done">{t('clear.done')}</b> <button className="sc-link" onClick={goOn}>{t('clear.next')}</button></>} />
      </ol>
    </section>
  );
}
