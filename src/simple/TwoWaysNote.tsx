// "One line fits two modifiers": what a pasted item's text leaves open, which of the two was taken, and a button for the other
// (the maintainer's call, 2027-01-01). A helmet printing Life, Mana and "36% increased Energy Shield" has a modifier that
// gives Energy Shield with one of them, and no line says which.
import type { PasteRow, TwoWays } from '../lib/pasteItem.ts';
import { inRow } from '../lib/gameText.ts';
import { useI18n } from './I18n.tsx';

export interface Wanted { readonly modId: string; readonly tierDisplay: number }

/** One open question as the page keeps it: the wanted mods it took, and those it would be instead. */
export interface OpenLine {
  readonly lines: readonly string[];
  readonly took: readonly Wanted[];
  readonly other: readonly Wanted[];
}

const only = <T,>(a: readonly T[], b: readonly T[], id: (x: T) => string | undefined): T[] => a.filter((x) => !b.some((y) => id(y) === id(x)));

/** The printed lines in question: where one modifier stands for one other, those both of them print, else all that were read together. */
function linesOf(w: TwoWays): readonly string[] {
  const id = (r: PasteRow): string | undefined => r.assumed?.modId;
  const [mine, others] = [only(w.took, w.other, id), only(w.other, w.took, id)];
  const both = mine.length === 1 && others.length === 1 ? mine[0]!.lines.filter((l) => others[0]!.lines.includes(l)) : [];
  return both.length > 0 ? both : w.lines;
}

/** A reading's open questions as wanted mods, `asWanted` being how the page turns a row into one. Those that come to the same mods are none. */
export function openLines(ways: readonly TwoWays[], asWanted: (row: PasteRow) => Wanted): OpenLine[] {
  const ids = (list: readonly Wanted[]): string => list.map((w) => w.modId).sort().join();
  return ways.map((w) => ({ lines: linesOf(w), took: w.took.map(asWanted), other: w.other.map(asWanted) })).filter((w) => ids(w.took) !== ids(w.other));
}

interface Listed extends Wanted { readonly slot?: number | undefined }

/** Is what was taken still on the list? A mod the player removed or grouped since leaves nothing to ask. */
export const stillOpen = (w: OpenLine, targets: readonly Listed[]): boolean =>
  w.took.every((x) => targets.some((t) => t.slot === undefined && t.modId === x.modId));

/** The list with the other reading's mods where the taken ones stood. */
export function withOther<T extends Listed>(targets: readonly T[], w: OpenLine): (T | Wanted)[] {
  const gone = (t: T): boolean => t.slot === undefined && w.took.some((x) => x.modId === t.modId);
  const at = targets.findIndex(gone);
  const stays = (t: T): boolean => !gone(t) && !(t.slot === undefined && w.other.some((x) => x.modId === t.modId));
  return [...targets.slice(0, at).filter(stays), ...w.other, ...targets.slice(at).filter(stays)];
}

export const turned = (w: OpenLine): OpenLine => ({ ...w, took: w.other, other: w.took });

export function TwoWaysNote({ sideOf, open, nameOf, onUse }: {
  sideOf: (id: string) => 'prefix' | 'suffix' | undefined; open: OpenLine; nameOf: (id: string) => string; onUse: () => void;
}) {
  const T = useI18n();
  const id = (x: Wanted): string => x.modId;
  const [mine, others] = [only(open.took, open.other, id), only(open.other, open.took, id)];
  const one = mine.length === 1 && others.length === 1;
  const names = (list: readonly Wanted[]): string => inRow(list.map((w) => nameOf(w.modId)), ' + ');
  const [took, other] = one ? [names(mine), names(others)] : [names(open.took), names(open.other)];
  // The same words on both sides of the item: only the side tells them apart.
  const side = one && took === other ? sideOf(others[0]!.modId) : undefined;
  return (
    <div className="s-caveat" role="note" data-testid="two-ways">
      <b>{T.t(open.lines.length === 1 ? 'twoWays.title' : 'twoWays.titleLines')}</b> {open.lines.join(' · ')}.{' '}
      {side ? T.t(`twoWays.or.${side}`) : T.t('twoWays.or', { took, other })}
      <div className="s-row"><button type="button" className="s-secondary" onClick={onUse}>{side ? T.t(`twoWays.use.${side}`) : T.t('twoWays.use', { other })}</button></div>
      <p className="s-fine">{T.t('twoWays.sure')}</p>
    </div>
  );
}
