// The item's quality on the simple page: the "Quality you want" box, with what each amount needs (qualityPlan.ts). The step
// that raises the finished item to it is QualityCards.tsx's `FinishCard`.
import { useI18n } from './I18n.tsx';
import type { QualityPlan, QualitySource } from '../lib/qualityPlan.ts';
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
  const about = plan && plan.uses > 0 && t('quality.about', { count: Math.max(1, Math.round(plan.uses)), currency: source.name });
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
