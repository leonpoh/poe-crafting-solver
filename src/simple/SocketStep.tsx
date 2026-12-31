// The first card of a plan's step 3 that sockets a rune last (runeLast.ts): the item step 2 finished, the rune, and
// what socketing it always does. The rune is not a roll, so the step's solve has no card for it; this one is drawn
// in the step cards' own layout (LevelLadder.tsx) above them.
import type { Caps } from './StateStrip.tsx';
import { MiniCard, type MiniLine } from './MiniCard.tsx';
import { currencyArtUrl } from './art.ts';
import { runeEffectLine } from './sockets.ts';

export function SocketStep({ rune, base, art, level, lines, capsBefore, capsAfter, step }: {
  rune: string; base: string; art?: string | undefined; level?: number | undefined;
  /** The item part 2 finished with: every wanted mod but the one this part aims for, and the junk it left. */
  lines: readonly MiniLine[];
  capsBefore: Caps; capsAfter: Caps; step: number;
}) {
  const icon = currencyArtUrl(rune);
  const fx = runeEffectLine(rune);
  return (
    <div className="lv-one sk-first">
      <ul className="sk-list">
        <li className="fl-step">
          <div className="fl-from">
            <div className="fl-num">{`Your item from part ${step - 1}`}</div>
            <MiniCard rarity="rare" base={base} lines={lines} art={art} level={level} caps={capsBefore} sockets={[{ name: rune, state: 'empty' }]} />
          </div>
          <div className="fl-orb">
            <span className="fl-plus">+</span>
            {icon && <span className="sc-icons"><img src={icon} alt="" width={52} height={52} /></span>}
            <b>{rune}</b>
            <span className="fl-effect">Socket it into the empty socket</span>
            <svg viewBox="0 0 60 14" width="60" height="14" aria-hidden="true"><path d="M2 7 H54 M48 2 L55 7 L48 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </div>
          <ul className="fl-outs">
            <li className="fl-out fl-progress">
              <div className="fl-pct">100%</div>
              <MiniCard rarity="rare" base={base} lines={lines} art={art} level={level} caps={capsAfter} sockets={[{ name: rune, state: 'in' }]} fresh={rune} />
              <div className="fl-next">{`Always: the rune goes in${fx ? `, and the item gets “${fx}”` : ''}. Then the cards below.`}</div>
            </li>
          </ul>
        </li>
      </ul>
      <p className="s-fine sk-note">No empty socket? An Artificer’s Orb adds one. The plan’s cost doesn’t include it.</p>
    </div>
  );
}
