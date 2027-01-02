// The base step of a base that grants a skill (qualityCards.ts), and the finish after the mods. The quality goes on there,
// never before the mods (the maintainer's call, 2027-01-02).
import { ItemCard, type CardItem } from './ItemCard.tsx';
import { useI18n } from './I18n.tsx';
import { currencyArtUrl } from './art.ts';
import type { SkillStart } from './qualityCards.ts';
import type { QualityPlan } from '../lib/qualityPlan.ts';
import { qualityLine } from './QualityStep.tsx';

function Pic({ name }: { name: string }) {
  const src = currencyArtUrl(name);
  return src ? <img className="s-quality-pic" src={src} alt="" title={name} width={28} height={28} loading="lazy" /> : null;
}

/**
 * The base step of a base that grants a skill (an Absent Amulet), before any mods. Its Perfect Flux waits for the finish
 * card: it changes no mod, so a base thrown away on the way doesn't waste one.
 */
export function BaseStepCard({ base, art, level, price, owned, held, skill, money }: {
  base: string; art?: string | undefined; level: number;
  /** A new base's price as typed (exalts); undefined: none typed. */
  price: number | undefined;
  /** The player crafts on an item they hold: nothing to buy. */
  owned: boolean;
  /** The item bought to start from (BuyInstead.tsx), drawn instead of a white base. */
  held?: CardItem | undefined;
  skill: SkillStart;
  money: (x: number) => string;
}) {
  const { t } = useI18n();
  const item: CardItem = held ?? { rarity: 'normal', base, ...(art ? { art } : {}), properties: [t('card.itemLevel', { level })], lines: [] };
  return (
    <section className="s-card s-quality" data-testid="base-step">
      <h2>{t('base.title')}</h2>
      <p className="s-quality-use"><b>{owned ? t('base.owned', { base }) : t('base.buy', { base, level })}</b>
        {!owned && price !== undefined && price > 0 && <> · {money(price)}</>}
      </p>
      <p className="s-muted" data-testid="skill-start">{t('skill.pick', { level: skill.level, skills: skill.skills.join(', ') })}</p>
      <p className="s-fine">{t('base.later')}</p>
      <ItemCard item={item} />
    </section>
  );
}

/** The finish, after the mods: a Perfect Flux, the item's quality, and a Vaal Infuser last of all. */
export function FinishCard({ skill, quality, level, money }: { skill?: SkillStart | undefined; quality?: QualityPlan | undefined; level: number; money: (x: number) => string }) {
  const { t } = useI18n();
  const fill = quality?.fill;
  const count = Math.max(1, Math.round(fill?.uses ?? 0));
  const infuser = quality?.infuser;
  return (
    <section className="s-card s-quality" data-testid="quality-finish">
      <h2>{t('finish.title')}</h2>
      {skill && (
        <p className="s-quality-use" data-testid="skill-flux"><Pic name={skill.flux.name} />
          <b>{t('skill.flux', { flux: skill.flux.name, level: skill.flux.level })}</b>
          {skill.flux.price !== undefined ? <> · {money(skill.flux.price)}</> : <> · {t('skill.noPrice')}</>}
        </p>
      )}
      {quality && fill && (
        <div data-testid="quality-fill">
          <p className="s-quality-use"><Pic name={quality.source.name} />
            <b>{t(fill.why === 'omen' ? 'quality.restOmen' : fill.why === 'essence' ? 'quality.restEssence' : 'quality.end', { from: fill.from, to: fill.to })}</b>{' '}
            {t('quality.count', { count, currency: quality.source.name })}
            {quality.each !== undefined ? <> · {money(fill.uses * quality.each)}</> : <> · {t('skill.noPrice')}</>}
          </p>
          <p className="s-muted">{quality.source.catalyst && <>{t('quality.whyType', { type: quality.source.catalyst.type, currency: quality.source.name })} </>}{t('quality.endWhy')}</p>
          <ol className="qs-how">
            <li><span>{t('quality.how1', { count, currency: quality.source.name })}</span></li>
            <li><span>{t('quality.how2', { currency: quality.source.name, line: qualityLine(quality.source, fill.to) })}</span></li>
          </ol>
          <p className="s-fine">{t('quality.estimate', { count, level })}</p>
        </div>
      )}
      {quality && infuser && (
        <div data-testid="quality-infuser">
          <p className="s-quality-use"><Pic name={infuser.name} /><b>{t('quality.infuserUse', { name: infuser.name })}</b>
            {infuser.price !== undefined ? <> · {money(infuser.price)}</> : <> · {t('skill.noPrice')}</>}</p>
          <p className="s-muted">{t('quality.infuserWarn', { plus: infuser.plus, quality: quality.want })}</p>
        </div>
      )}
      <p className="s-fine">{t('finish.cost')}</p>
    </section>
  );
}

/** The Flux a plan may finish with (flux.ts): only when the wanted resistance landed as one of its siblings. */
export function FluxCard({ flux, wanted, members, now, alone = true, money }: {
  flux: { readonly name: string; readonly price: number; readonly estimate: boolean };
  /** The wanted resistance and the siblings the Flux turns into it, in words. */
  wanted: string; members: readonly string[]; money: (x: number) => string;
  /** The owned item's resistance the Flux turns, where that is the whole craft: said as the step to do, not a maybe. */
  now?: string | undefined;
  /** Nothing else is left to do: no quality to raise, no Perfect Flux. */
  alone?: boolean;
}) {
  const { t, lang, game } = useI18n();
  // Elsewhere than in English, the game's own line: it has no words for a resistance's name alone (2026-12-29).
  const said = (name: string): string => (lang === 'en' ? name : game(`+X% to ${name}`));
  const want = said(wanted);
  return (
    <section className="s-card s-quality" data-testid="flux-finish">
      <h2>{t(now ? 'flux.titleNow' : 'flux.title')}</h2>
      <p className="s-quality-use"><Pic name={flux.name} />
        <b>{now ? t('flux.useNow', { flux: flux.name, held: said(now), wanted: want }) : t('flux.use', { flux: flux.name, members: members.map(said).join(' / '), wanted: want })}</b> · {money(flux.price)}
      </p>
      <p className="s-muted">{t(flux.estimate ? 'flux.whyEstimate' : 'flux.whyVoid', { flux: flux.name, wanted: want })}</p>
      <p className="s-fine">{t(now ? (alone ? 'flux.costNow' : 'flux.costNowMore') : 'flux.cost')}</p>
    </section>
  );
}

