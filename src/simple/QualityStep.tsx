// The item's quality on the simple page: the "Quality you want" box, with what each amount needs, and the step before
// the mods that raises the base to it (qualityPlan.ts works both out).
import { ItemCard, type CardItem } from './ItemCard.tsx';
import { useI18n } from './I18n.tsx';
import { currencyArtUrl } from './art.ts';
import type { OmenFill, QualityPlan, QualitySource } from '../lib/qualityPlan.ts';
import { INFUSER_PLUS } from '../../packages/engine/src/quality.ts';
import './qualityStep.css';

/** "Quality (Life Modifiers): +20%" or "Quality: +20%", as the game prints it. */
export const qualityLine = (source: Pick<QualitySource, 'catalyst'>, quality: number): string =>
  `Quality${source.catalyst ? ` (${source.catalyst.type} Modifiers)` : ''}: +${quality}%`;

/** What the Essence of the Breach's "+20% to Maximum Quality" mod can do for this craft. */
export interface EssenceWay {
  /** The mod is among the wanted ones. */
  readonly on: boolean;
  /** The finished item's limit with it. */
  readonly limit: number;
  /** A prefix is free for it. */
  readonly room: boolean;
  readonly set: (on: boolean) => void;
}

export function QualityBox({ text, usual, source, limit, plan, essence, money, onText }: {
  /** The box as typed; empty: the usual quality, shown as its hint. */
  text: string; usual: number;
  source: QualitySource;
  /** The finished item's limit as the craft stands. */
  limit: number;
  plan: QualityPlan | undefined;
  /** Absent where the essence's mod can't go on the item, or a held one has it already. */
  essence?: EssenceWay | undefined;
  money: (x: number) => string;
  onText: (x: string) => void;
}) {
  const { t } = useI18n();
  const want = text === '' ? usual : Number(text);
  /** The item's limit with the essence's mod, on or not. */
  const top = Math.max(limit, essence?.limit ?? 0);
  const plain = essence?.on ? essence.limit - 20 : limit;
  const max = top + INFUSER_PLUS;
  const bad = want > max;
  const infuser = source.infuser.name;
  const about = plan && plan.uses > 0 && t('quality.about', { count: Math.max(1, Math.round((plan.first?.uses ?? 0) + (plan.rest?.uses ?? 0))), currency: source.name });
  // The comma leads on to a price: with none it read "on one item, (no price yet…" (2026-12-30).
  const cost = plan && about && (
    <span>{plan.each !== undefined ? about : about.replace(/[,，、]$/, '')}
      {plan.each !== undefined ? ` ${t('quality.aboutEach', { each: money(plan.each) })}` : ` (${t('skill.noPrice')})`}</span>
  );
  const infuserHow = t('quality.infuserHow', { limit: plain, plus: INFUSER_PLUS, quality: want });
  let body;
  if (bad) {
    body = <p role="alert"><b className="qs-bad">{t('quality.tooHigh', { quality: want })}</b> {t('quality.tooHighWhy', { max })}{' '}
      <button type="button" className="sc-link" onClick={() => onText(String(max))}>{t('quality.useMax', { max })}</button></p>;
  } else if (want > plain && want <= plain + INFUSER_PLUS && essence) {
    body = (
      <div role="radiogroup" aria-label={t('quality.twoWays', { limit: plain })}>
        <p><b>{t('quality.twoWays', { limit: plain })}</b></p>
        <label className="qs-way"><input type="radio" name="quality-way" checked={essence.on} disabled={!essence.on && !essence.room} onChange={() => essence.set(true)} />
          <span><b>{t('quality.essence')}</b> {t('quality.essenceHow', { limit: essence.limit })}{!essence.on && !essence.room && <> {t('quality.noRoom')}</>}</span></label>
        <label className="qs-way"><input type="radio" name="quality-way" checked={!essence.on} onChange={() => essence.set(false)} />
          <span><b>{t('quality.infuserName', { name: infuser })}</b> {infuserHow}</span></label>
      </div>
    );
  } else if (want > limit + INFUSER_PLUS && essence) {
    body = (
      <p><b>{t(want > essence.limit ? 'quality.needBoth' : 'quality.needEssence', { quality: want, name: infuser })}</b> {t('quality.essenceHow', { limit: essence.limit })}{' '}
        {essence.room ? <button type="button" className="sc-link" onClick={() => essence.set(true)}>{t('quality.addEssence')}</button> : t('quality.noRoom')}</p>
    );
  } else if (want > limit) {
    body = <p><b>{t('quality.infuserName', { name: infuser })}</b> {t('quality.infuserHow', { limit, plus: INFUSER_PLUS, quality: want })}</p>;
  } else if (want > plain) {
    body = <p><b>{t('quality.essence')}</b> {t('quality.essenceHow', { limit: essence!.limit })}</p>;
  } else {
    body = <p>{want > 0 && <b>{t('quality.only', { currency: source.name })} </b>}{t('quality.limit', { limit })}</p>;
  }
  return (
    <div className="qs-box" data-testid="quality-box">
      <label>{t('quality.box')}
        <span className="qs-in"><input type="text" inputMode="numeric" value={text} placeholder={String(usual)} aria-invalid={bad}
          onChange={(e) => onText(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))} /> %</span>
      </label>
      <div className="s-fine qs-need">{body}{!bad && cost && <p>{cost}</p>}</div>
    </div>
  );
}

function Pic({ name }: { name: string }) {
  const src = currencyArtUrl(name);
  return src ? <img src={src} alt="" title={name} width={54} height={54} loading="lazy" /> : null;
}

/** The step before the mods: the base raised to the wanted quality, drawn as the item before and after it. */
export function QualityStepCard({ plan, base, art, level, stats, price, held, then = false, locked, omen, money }: {
  plan: QualityPlan; base: string; art?: string | undefined; level: number;
  /** The base's own numbers (damage, armour) at a quality; undefined where it has none. */
  stats: (quality: number) => CardItem['stats'];
  /** A new base's price as typed (exalts); undefined: none typed. */
  price: number | undefined;
  /** The item the player starts from, when it isn't a white base. */
  held?: CardItem | undefined;
  /** Another step comes before it (ClearBought.tsx), so its title says "Then", not "First". */
  then?: boolean;
  /** Fracture first: the mod locked in before this step. */
  locked?: string | undefined;
  /** The plan's Omen of Catalysing Exaltation needs this quality: how many times likelier it makes the mods of its type, and
   *  what raising every base to it takes (`fill`; absent: not known, or an item bought partway). */
  omen?: { readonly times: number; readonly fill?: OmenFill | undefined } | undefined;
  money: (x: number) => string;
}) {
  const { t } = useI18n();
  const { source, first, each } = plan;
  if (!first) return null;
  const count = Math.max(1, Math.round(first.uses));
  const item = (quality: number): CardItem => {
    const properties = [...(quality > 0 ? [qualityLine(source, quality)] : []), t('card.itemLevel', { level })];
    if (held) { const { stats: _at, ...rest } = held; return { ...rest, properties }; }
    const s = stats(quality);
    return { rarity: 'normal', base, ...(art ? { art } : {}), ...(s ? { stats: s } : {}), properties, lines: [] };
  };
  const again = plan.again * plan.fresh * (each ?? 0);
  // The catalysts of bases thrown away before the omen: said once they come to a whole one.
  const fill = omen?.fill;
  const wasted = fill && fill.each !== undefined && fill.again >= 0.05 && fill.extra >= 1 ? { ...fill, each: fill.each } : undefined;
  return (
    <section className="s-card s-quality" data-testid="quality-first">
      <h2>{t(then ? 'quality.titleThen' : held ? 'quality.titleHeld' : 'quality.title', { quality: first.to })}</h2>
      <p className="s-muted">{source.catalyst && <>{t('quality.whyType', { type: source.catalyst.type, currency: source.name })} </>}
        {locked ? t('quality.whyLocked', { mod: locked }) : !held && t('quality.whyItem')}</p>
      <div className="qs-flow">
        <ItemCard item={item(first.from)} />
        <div className="qs-mid"><Pic name={source.name} />
          <b>{t('quality.count', { count, currency: source.name })}</b>
          <span className="s-muted">{each !== undefined ? t('quality.each', { cost: money(each) }) : t('skill.noPrice')}</span>
          <span className="qs-arrow" aria-hidden="true">→</span>
        </div>
        <ItemCard item={item(first.to)} />
      </div>
      <ol className="qs-how">
        <li><span>{t('quality.how1', { count, currency: source.name })}</span></li>
        <li><span>{t('quality.how2', { currency: source.name, line: qualityLine(source, first.to) })}</span></li>
        <li><span>{t('quality.how3')}{source.catalyst && <> {t('quality.how3Type', { type: source.catalyst.type, quality: first.to })}</>}</span></li>
      </ol>
      <p className="s-fine">{t('quality.estimate', { count, level })}</p>
      {omen && <p className="s-muted" data-testid="quality-omen">{t('quality.startWhy', { type: source.catalyst?.type ?? '', times: omen.times })} {wasted ? t('quality.omenAll', { n: wasted.again.toFixed(1), count: Math.round(wasted.all), cost: money(wasted.all * wasted.each), save: money(wasted.extra * wasted.each) }) : t('quality.startCost')}</p>}
      {!omen && each !== undefined && (
        <dl className="qs-cost">
          {!held && price !== undefined && price > 0 && <div><dt>{t('quality.rowBase', { base })}</dt><dd>{money(price)}</dd></div>}
          <div><dt>{t('quality.rowQuality', { quality: first.to })}</dt><dd>{money(first.uses * each)}</dd></div>
          {plan.again >= 0.05 && <div><dt>{t('quality.rowNew', { base })}</dt><dd>{money((price ?? 0) + plan.fresh * each)}</dd></div>}
        </dl>
      )}
      {each !== undefined && plan.again >= 0.05 && (
        <p className="s-fine">{t('quality.again', { n: plan.again.toFixed(1), cost: money(plan.cost), save: money(again) })}</p>
      )}
    </section>
  );
}

/** A pasted item that has the quality already, on a plan that starts over on new white bases: those have none, and get it before their mods. */
export function NewBaseQuality({ source, quality, uses, each, again, cost, money }: {
  source: QualitySource; quality: number;
  /** What one new base takes, and one currency's price (undefined: the sheet has none). */
  uses: number; each?: number | undefined;
  /** New bases a finished craft starts over on, on average. */
  again: number;
  /** What theirs costs in all; undefined where the moves hold part of it (an omen's plan) or nothing is priced. */
  cost?: number | undefined;
  money: (x: number) => string;
}) {
  const { t } = useI18n();
  return (
    <section className="s-card s-quality" data-testid="quality-new">
      <h2>{t('quality.titleNew', { quality })}</h2>
      <p className="s-muted">{t('quality.newWhy', { n: again.toFixed(1) })}</p>
      <p className="s-quality-use"><Pic name={source.name} />
        <b>{t('quality.count', { count: Math.max(1, Math.round(uses)), currency: source.name })}</b> · {each !== undefined ? t('quality.each', { cost: money(each) }) : t('skill.noPrice')}</p>
      {cost !== undefined && <p className="s-fine">{t('quality.newCost', { cost: money(cost) })}</p>}
    </section>
  );
}
