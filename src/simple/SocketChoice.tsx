// "Sockets on the base" (the maintainer's design, 2027-01-02: "Our searches are not really accurate, because it doesn't take
// into account sockets"): the usual base, or the rarer one with a socket more (sockets.ts). Every trade search of the craft asks
// for the one picked. No plan or cost changes with it but through the price of a base.
import { useI18n } from './I18n.tsx';

/** What the usual base is said to lack: an Artificer's Orb adds a socket to weapons, wands, staves and armour, as its own words
 *  have it. They don't name sceptres, so a sceptre's line doesn't either. */
const fewerKey = (usual: number, orb: boolean): string => (!orb ? 'sockets.noneFine' : usual > 1 ? 'sockets.fewer' : 'sockets.none');

export function SocketChoice({ usual, orb, extra, onPick }: {
  usual: number; orb: boolean;
  /** The base with one socket more is picked. */
  extra: boolean;
  onPick: (extra: boolean) => void;
}) {
  const { t, tp } = useI18n();
  return (
    <div className="s-slots s-sockets">
      <span className="s-muted" id="base-sockets">{t('sockets.label')}</span>
      <div className="s-tabs s-tabs-even" role="radiogroup" aria-labelledby="base-sockets">
        <button type="button" role="radio" aria-checked={!extra} className={extra ? '' : 'on'} onClick={() => { if (extra) onPick(false); }}>{tp('sockets.usual', usual)}</button>
        <button type="button" role="radio" aria-checked={extra} className={extra ? 'on' : ''} onClick={() => { if (!extra) onPick(true); }}>{tp('sockets.extra', usual + 1)}</button>
      </div>
      <p className="s-fine">{extra ? tp('sockets.extraNote', usual + 1) : t(fewerKey(usual, orb))}</p>
    </div>
  );
}

/** Under the base's price when it was typed or filled for the other kind of base: kept, and said to be old. */
export function OldBasePrice({ usual, extra }: { usual: number; extra: boolean }) {
  const { t, tp } = useI18n();
  return <p className="fp-bad s-oldprice" role="status">{extra ? `${tp('sockets.oldUsual', usual)} ${t('sockets.again', { count: usual + 1 })}` : tp('sockets.oldExtra', usual + 1)}</p>;
}
