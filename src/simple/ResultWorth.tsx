// What stands under a plan's cost: what the craft really lands as (LikelyResult.tsx), and what that sells for. A craft
// that can land better than asked is priced as one of its results, the player's pick (SellPicks.tsx); one that always lands just what was asked, or
// whose results can't be played out, on one price (PriceCheck.tsx). `ready` is false while the search still runs, whose plan
// may not be the one it ends on: nothing is played until it is.
import { useMemo } from 'react';
import type { EngineMarkovResult, TargetInput } from '../lib/engineTypes.ts';
import type { SolveRequest } from '../lib/solve.ts';
import type { CardItem } from './ItemCard.tsx';
import PriceCheck, { type PriceCheckProps } from './PriceCheck.tsx';
import SellPicks from './SellPicks.tsx';
import { LikelyResult, WORTH_SAYING } from './LikelyResult.tsx';
import { boughtWords, useBought } from './BuyInstead.tsx';
import type { ModsById } from './finishWords.ts';
import { useFinishes, type PlanToPlay } from './useFinishes.ts';
import { raiseRange, raisedBy, type Raise } from './raised.ts';

/** A name for each plan's table, so a plan drawn again (carried, re-published) is the same plan. */
const ids = new WeakMap<object, number>();
let nextId = 0;
const idOf = (o: object | undefined): number => {
  if (!o) return -1;
  if (!ids.has(o)) ids.set(o, ++nextId);
  return ids.get(o)!;
};

export function ResultWorth({ ready, steps, level, mods, asked, sell: whole, quality, noSale = false }: {
  ready: boolean;
  steps: readonly { readonly req: SolveRequest; readonly markov: EngineMarkovResult }[];
  level: number;
  mods: ModsById;
  /** The item asked for, as the page draws it. */
  asked: CardItem;
  sell: PriceCheckProps;
  /** The quality the finished item has, on a ring or an amulet: what it raises, and its line on the item box. */
  quality?: { readonly raise: Raise; readonly line: string } | undefined;
  /** The craft ends on any of many items ("mods I don't want"): no one trade search or price stands for it. */
  noSale?: boolean;
}) {
  // Once an item is bought (BuyInstead.tsx) the craft costs what the cost card says it does: "Sell it?" went on counting the
  // whole craft, and called a price above the new cost a loss (2026-12-29). How that cost spreads is not known, and the
  // plan a link opens is the one from a white base, so neither is given.
  const got = useBought();
  const sell: PriceCheckProps = got ? { ...whole, cost: boughtWords(got.bought).total, costs: null, onShare: undefined } : whole;
  const targets: readonly TargetInput[] = sell.targets;
  const key = ready ? `${steps.map((s) => idOf(s.markov.routes)).join()}|${level}|${JSON.stringify(targets)}` : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for the plan: its objects are made anew on each draw
  const plan = useMemo<PlanToPlay | null>(() => (key ? { steps, targets, level, mods } : null), [key, mods]);
  const finishes = useFinishes(sell.data, plan);
  // Better than asked often enough to say: priced as a result it really lands, never at the lowest rolls alone.
  const picks = finishes !== null && finishes.better >= WORTH_SAYING;
  const { bound } = sell;
  // `asked` is drawn with the quality on, so what the craft lands is too: a plain roll beside it would read lower.
  const { tag, type, quality: percent } = quality?.raise ?? {};
  const shown = useMemo<ModsById>(() => {
    if (tag === undefined || type === undefined || percent === undefined) return mods;
    const by: Raise = { tag, type, quality: percent };
    return new Map([...mods].map(([id, m]) => {
      const engineMod = sell.data.mods.get(id);
      return [id, engineMod && raisedBy(engineMod, by)
        ? { ...m, tiers: m.tiers.map((x) => ({ ...x, range: raiseRange(x.range, percent), values: x.values.map((v) => raiseRange(v, percent)) })) } : m];
    }));
  }, [mods, sell.data, tag, type, percent]);
  return (
    <>
      {finishes && <LikelyResult finishes={finishes} asked={asked} targets={targets} mods={shown} quality={quality?.line} estimate={steps.some((s) => s.markov.assumedOdds)} />}
      {noSale ? null : picks && bound !== 'lower' ? <SellPicks {...sell} bound={bound} finishes={finishes} mods={shown} /> : <PriceCheck {...sell} />}
    </>
  );
}
