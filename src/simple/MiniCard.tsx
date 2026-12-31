// The small item card the step cards draw: the item you hold, and each result's item. Split from LevelLadder.tsx
// (2026-12-09) when the cards gained tiers, the slots line and the struck-through mod a roll took off.

import { useContext } from 'react';
import type { EnginePolicyNode } from '../lib/engineTypes.ts';
import type { GameTier } from '../lib/gameTier.ts';
import { implicitLinesOf } from './ItemCard.tsx';
import { magicLimits } from '../../packages/engine/src/item.ts';
import type { Caps } from './StateStrip.tsx';
import { baseSize, currencyArtUrl, EMPTY_SOCKET_URL, socketCells, socketFillUrl } from './art.ts';
import { asDrawn, lineWords } from './lowRoll.ts';
import { UnwantedWords, saysUnwanted, unwantedLine } from './unwantedWords.ts';
import { runeEffectLine, type CardSocket } from './sockets.ts';

export type MiniLine = {
  /** Which mod this is, apart from the words it is drawn in (cardResults.ts `linesReader`): what is NEW and what came off is told by it. */
  readonly id?: string | undefined;
  /** An essence's mod the solver keeps under another mod's words: those words (realFinish.ts `essences`). */
  readonly stands?: string;
  readonly t: string; readonly k: 'want' | 'low' | 'junk'; readonly side?: 'prefix' | 'suffix' | undefined;
  readonly fractured?: boolean; readonly crafted?: boolean; readonly desecrated?: boolean;
  /** A wanted mod's tier as asked (1 = best): the mod is at that tier or better. Drawn in its tag, "P2". */
  readonly tier?: GameTier | undefined;
  /** The mod is on the player's own item, read off it: its tier is the one it has, not "or better". */
  readonly own?: boolean;
  /** Another step of the craft works on this side: what lands here now is not junk to the player, it is not aimed for yet. */
  readonly later?: boolean;
  /** The start item's own fractured mod, one the step does not aim for (`ItemLook.locked`): named, and matched by its words. */
  readonly locked?: boolean;
  /** On a result's item: the mod the roll took off, drawn struck through. */
  readonly removed?: boolean;
  /** On a result's item: the mod this roll added, drawn with a NEW mark. */
  readonly added?: boolean;
  /** A low roll in the way of a mod you asked for that is still missing: said after its words (lowRoll.ts). */
  readonly blocks?: boolean;
  /** The junk second copy of a mod asked for once (lowRoll.ts `isSpare`): that mod's words. */
  readonly spare?: string;
  /** Junk the plan tells apart from any other: a mod that isn't yours and takes the place of one that is (lowRoll.ts `inWayLine`). */
  readonly inWay?: boolean;
  /** A resistance past the one that counts (`PolicyMod.extra`): matched as the wanted mods are, drawn as junk (lowRoll.ts `asDrawn`). */
  readonly extra?: boolean;
  /** Where Whittling puts a low roll of a wanted mod (junkLevels.ts): drawn after its words, which lines are matched by. */
  readonly note?: string | undefined;
};

/** The tag before a mod: its side, with the tier you asked for on a wanted mod ("P2", "S1"). */
function tagOf(l: MiniLine): { text: string; title: string } {
  const side = l.side === 'prefix' ? 'Prefix' : 'Suffix';
  const letter = l.side === 'prefix' ? 'P' : 'S';
  if (l.k !== 'want' || l.tier === undefined) return { text: letter, title: side };
  if (l.tier === 'essence') return { text: letter, title: / \(crafted\)$/.test(l.t) ? side : `${side}, from an essence` };
  return { text: `${letter}${l.tier}`, title: l.own ? `${side}, tier ${l.tier}` : `${side}, tier ${l.tier} or better (1 is the best)` };
}

/**
 * What two lines are matched by: a wanted mod by which mod it is (`id`; a line with none by its words), a junk mod by its side. A bone's junk mod is never the plain
 * one it replaced (a bone on a full item takes a junk suffix off and can leave its own), so a desecrated one is its own.
 * `bone`: the move is such a bone, which can also take a wanted mod off and put the same one back. `reforge`: the move
 * makes a new mod, fractured, from the one it marks, so the fractured line is never one the item had. A crafted junk mod
 * (a jewel's "+1 Prefix Modifier allowed") goes by its words: matched by its side it was drawn as kept and removed at once
 * when a Chaos Orb took the plain suffix beside it (2026-12-29). A low roll goes by its name alone: once the other resistance
 * landed it no longer "blocks yours", and every Chaos Orb and bone was drawn swapping it for itself (2026-12-29). The junk copy
 * an Essence made of a mod already there is its own: one landing for a junk suffix changed nothing on the card. So is a mod in the way.
 */
const keyOf = (l: MiniLine, bone: boolean, reforge: boolean): string =>
  `${l.k}|${l.side ?? ''}|${l.k === 'junk' && !l.locked && !l.crafted && !l.inWay ? (l.spare === undefined ? '' : 'copy') : l.id ?? l.t}|${l.desecrated && (bone || l.k === 'junk') ? 'desecrated' : ''}${reforge && l.fractured ? 'fractured' : ''}`;

/**
 * Which of the item's mods a roll took off: the lines of `before` with no match in `after`, matched by what a
 * player reads (a wanted mod by its words, a junk mod by its side), each line matched once.
 */
export function removedLines(before: readonly MiniLine[], after: readonly MiniLine[], bone = false, reforge = false): MiniLine[] {
  const key = (l: MiniLine): string => keyOf(l, bone, reforge);
  const left = new Map<string, number>();
  for (const l of after) left.set(key(l), (left.get(key(l)) ?? 0) + 1);
  const out: MiniLine[] = [];
  for (const l of before) {
    const n = left.get(key(l)) ?? 0;
    if (n > 0) left.set(key(l), n - 1);
    else if (!l.fractured) out.push({ ...l, removed: true });
  }
  return out;
}

/** `after` with each line that has no match in `before` marked as added, matched the same way as `removedLines`. */
export function markAdded(before: readonly MiniLine[], after: readonly MiniLine[], bone = false, reforge = false): MiniLine[] {
  const key = (l: MiniLine): string => keyOf(l, bone, reforge);
  const left = new Map<string, number>();
  for (const l of before) left.set(key(l), (left.get(key(l)) ?? 0) + 1);
  return after.map((l) => {
    const n = left.get(key(l)) ?? 0;
    if (n > 0) { left.set(key(l), n - 1); return l; }
    return { ...l, added: true };
  });
}

/** "Prefixes 2 of 3 · Suffixes 1 of 3": the slots in use, as the item's rarity allows them. */
function slotsWords(rarity: EnginePolicyNode['rarity'], lines: readonly MiniLine[], caps: Caps): string | undefined {
  if (rarity === 'normal') return undefined;
  // A "+1 allowed" mod the craft put on opens a slot. One the item was held with (`locked`) is in the page's own caps already.
  const opened = (side: 'prefix' | 'suffix') => lines.filter((l) => l.crafted && !l.locked && !l.removed
    && l.t.startsWith(`+1 ${side === 'prefix' ? 'Prefix' : 'Suffix'} Modifier allowed`)).length;
  const cap = (side: 'prefix' | 'suffix') => (rarity === 'magic' ? magicLimits(caps)[`${side}es`] : (side === 'prefix' ? caps.prefixes : caps.suffixes) + opened(side));
  const used = (side: 'prefix' | 'suffix') => lines.filter((l) => l.side === side && !l.removed).length;
  // Never read "4 of 3".
  const of = (side: 'prefix' | 'suffix') => `${used(side)} of ${Math.max(used(side), cap(side))}`;
  return `Prefixes ${of('prefix')} · Suffixes ${of('suffix')}`;
}

/** A small trade-style item: rarity-coloured name, then one line per mod. In one-step view the picture is drawn
 *  big (simple.css, `.lv-one`); a picture that fails to load is hidden and the card falls back to text only. */
export function MiniCard({ rarity, base, lines: given, art, level, caps, sockets = [], fresh }: {
  rarity: EnginePolicyNode['rarity']; base: string; lines: readonly MiniLine[]; art?: string | undefined;
  /** The item level, and the base's prefix and suffix caps: drawn as one line above the mods when given. */
  level?: number | undefined; caps?: Caps | undefined;
  /** The item's sockets, drawn on its picture and listed under it (sockets.ts). */
  sockets?: readonly CardSocket[] | undefined;
  /** A socket this card's move fills: lit up, as a result's new mod would be. */
  fresh?: string | undefined;
}) {
  const lines = given.map(asDrawn);
  // The base's implicit lines above its mods, as the game prints every item ("New white Ruby Ring" is a Ruby Ring).
  const implicits = implicitLinesOf(base.replace(/^New (white )?/, ''));
  const unwanted = useContext(UnwantedWords);
  const slots = caps ? slotsWords(rarity, lines, caps) : undefined;
  // Each fact kept whole on its line, so a narrow card wraps between them, never inside "0 of 1".
  const facts = [level !== undefined ? `Item level ${level}` : undefined, ...(slots ? slots.split(' · ') : [])].filter((x): x is string => !!x);
  return (
    <div className={`mc mc-${rarity}${art ? ' mc-has-art' : ''}`}>
      {art && (sockets.length > 0
        ? <SocketedArt base={base} art={art} sockets={sockets} fresh={fresh} />
        : <img className="mc-art" src={art} alt="" width={34} height={72} loading="lazy" decoding="async"
          onError={(e) => { e.currentTarget.parentElement?.classList.add('mc-art-missing'); }} />)}
      <div className="mc-head">{/^New /.test(base) ? base : `${rarity === 'normal' ? 'White' : rarity === 'magic' ? 'Magic' : 'Rare'} ${base}`}</div>
      <ul className="mc-mods">
        {/* In the mods' own list, so the card keeps its layout (name plate, picture, one list of lines). */}
        {facts.length > 0 && <li className="mc-facts">{facts.map((f, i) => <span key={f}>{i ? ' · ' : ''}<span className="mc-fact">{f}</span></span>)}</li>}
        {sockets.map((k, i) => <SocketLine key={`sock-${i}`} sock={k} fresh={fresh === k.name && k.state === 'in'} />)}
        {sockets.filter((k) => k.state === 'in').map((k, i) => {
          const fx = runeEffectLine(k.name);
          return fx ? <li key={`fx-${i}`} className="mc-rune-effect">{fx}</li> : null;
        })}
        {implicits.map((l) => <li key={`imp-${l.lines[0]}`} className="mc-implicit">{l.lines[0]}</li>)}
        {lines.map((l, i) => {
          const tag = l.side ? tagOf(l) : undefined;
          const text = saysUnwanted(unwanted, l.side) ? unwantedLine(l.t) : lineWords(l);
          const note = l.note && ` (${l.note})`;
          return (
            <li key={i} className={`mc-${l.k}${l.side ? ` mc-${l.side}` : ''}${l.fractured ? ' mc-fractured' : ''}${l.desecrated ? ' mc-desecrated' : ''}${l.later ? ' mc-later' : ''}${l.removed ? ' mc-removed' : ''}${l.added ? ' mc-added' : ''}`}
              {...(l.removed ? { title: 'This roll takes it off' } : l.fractured ? { title: 'Fractured: locked on the item for good' } : l.desecrated ? { title: 'Desecrated: an item holds only one' } : {})}>
              {tag && <span className="mc-tag" title={tag.title}>{tag.text}</span>}
              {l.removed ? <><del>{text}</del><span className="mc-gone">removed</span></> : l.added ? <><span className="mc-t">{text}{note}</span><span className="mc-new" title="This roll adds it">new</span></> : <>{text}{note}</>}
            </li>
          );
        })}
        {lines.length === 0 && <li className="mc-none">No mods</li>}
      </ul>
    </div>
  );
}

/**
 * The picture with its sockets on it, where the game draws them: the item's inventory cells (`baseSize`) as the
 * drawing's units, the picture fitted to them as the game centres it, each socket 0.8 of a cell on its cell
 * (`socketCells`), as the trade site draws them. A filled socket is the game's picture for what is in it
 * (`socketFillUrl`); a socket a later step fills is the empty one, faint, in a dashed ring.
 */
function SocketedArt({ base, art, sockets, fresh }: { base: string; art: string; sockets: readonly CardSocket[]; fresh?: string | undefined }) {
  const name = base.replace(/^New (white )?/, '');
  const [w, h] = baseSize(name) ?? [Math.min(sockets.length, 2), Math.max(2, Math.ceil(sockets.length / 2))];
  const cells = socketCells(sockets.length, w, h);
  const d = 0.8;
  return (
    <svg className="mc-art mc-socketed" viewBox={`0 0 ${w} ${h}`} width={34} height={72} aria-hidden="true">
      <image href={art} x={0} y={0} width={w} height={h} preserveAspectRatio="xMidYMid meet"
        onError={(e) => { e.currentTarget.closest('.mc')?.classList.add('mc-art-missing'); }} />
      {sockets.map((k, i) => {
        const [cx, cy] = cells[i] ?? [0, 0];
        const x = cx + 0.5, y = cy + 0.5;
        return (
          <g key={i} className={`mc-pic-sock mc-pic-${k.state}`} data-socket={k.state}>
            {k.state === 'later' && <circle cx={x} cy={y} r={d / 2 + 0.07} fill="none" stroke="#e9d9a6" strokeWidth={0.045} strokeDasharray="0.12 0.08" />}
            {fresh === k.name && k.state === 'in' && <circle cx={x} cy={y} r={d / 2 + 0.05} fill="none" stroke="#e0b860" strokeWidth={0.06} />}
            <image href={k.state === 'in' ? socketFillUrl(k.name) : EMPTY_SOCKET_URL} x={x - d / 2} y={y - d / 2} width={d} height={d}
              {...(k.state === 'later' ? { opacity: 0.45 } : {})} />
          </g>
        );
      })}
    </svg>
  );
}

/** One socket as a line under the item: what is in it, that it is empty, or which step fills it. */
function SocketLine({ sock, fresh }: { sock: CardSocket; fresh: boolean }) {
  if (sock.state === 'empty') {
    return <li className="mc-sock mc-sock-empty"><img src={EMPTY_SOCKET_URL} alt="" width={16} height={16} />An empty socket</li>;
  }
  if (sock.state === 'later') {
    return (
      <li className="mc-sock mc-sock-later" title="A later step sockets it: until then the item doesn’t have what it allows">
        <span className="mc-sock-ring"><img src={EMPTY_SOCKET_URL} alt="" width={14} height={14} /></span>
        <i>{`${sock.name} goes in at part ${sock.step}`}</i>
      </li>
    );
  }
  const icon = currencyArtUrl(sock.name);
  return (
    <li className={`mc-sock mc-sock-in${fresh ? ' mc-sock-new' : ''}`}>
      <img src={socketFillUrl(sock.name)} alt="" width={16} height={16} />
      {icon && <img src={icon} alt="" width={18} height={18} />}
      <b>{sock.name}</b> socketed
    </li>
  );
}
