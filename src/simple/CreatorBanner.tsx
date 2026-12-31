// The welcome a listed creator's link shows (creatorRef.ts): who sent the player, that the craft's cost is at the
// prices shown with it, and that the site is a fan tool. One line, dismissable; the result below is unchanged.
import { useI18n } from './I18n.tsx';
import type { Creator } from './creatorRef.ts';

export function CreatorBanner({ creator, craft, onHide }: { creator: Creator; craft: boolean; onHide: () => void }) {
  const T = useI18n();
  return (
    <section className="s-creator" aria-label={T.t('ref.from', { name: creator.name })}>
      <div className="s-creator-text">
        <b>{T.t('ref.from', { name: creator.name })}</b>
        <span>{T.t(craft ? 'ref.craft' : 'ref.noCraft')}</span>
        <span className="s-fine">{T.t('ref.fan')}</span>
      </div>
      <button className="s-secondary" onClick={onHide}>{T.t('common.dismiss')}</button>
    </section>
  );
}
