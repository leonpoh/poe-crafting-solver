// What the page says where it used to show nothing at all: under a modifier search with no result, and under a pasted
// item it could not read (the maintainer's call, 2026-12-25). Once the typing has stopped, so a half-typed word is not
// told it is wrong.
import { useEffect, useMemo, useState } from 'react';
import { RUNE_BY_ID } from '../../packages/engine/src/runes.ts';
import { TABLET_CATEGORY, type PatchData } from '../../packages/engine/src/types.ts';
import { currentText } from '../lib/gameText.ts';
import { useI18n } from './I18n.tsx';
import { usePasteLanguages } from './pasteLang.ts';
import { runeFor, whereMods } from './whereMods.ts';

const WAIT_MS = 500;
const MAX_KINDS = 6;
const MAX_SEARCH = 40;

/** True once `words` has stood unchanged for a moment. */
function useSettled(words: string): boolean {
  const [settled, setSettled] = useState<string>();
  useEffect(() => {
    const t = setTimeout(() => setSettled(words), WAIT_MS);
    return () => clearTimeout(t);
  }, [words]);
  return settled === words;
}

/** "OneHand_Maces" as the page says it, in its language. */
const kindName = (category: string): string => currentText().say(category.replace(/_/g, ' ')).replace(/([a-z])([A-Z])/g, '$1 $2');

/** Under a modifier search that found nothing on this base. `canChangeBase`: step 1 is a base to pick, not a pasted item. */
export function NoModFound({ data, search, baseId, canChangeBase }: { data: PatchData; search: string; baseId: string; canChangeBase: boolean }) {
  const T = useI18n();
  const settled = useSettled(search);
  const base = data.bases.get(baseId);
  // A search in another language is read again once that language's words are in.
  const arrived = usePasteLanguages(search);
  const note = useMemo(() => {
    if (!settled) return null;
    const said = { search: search.length > MAX_SEARCH ? `${search.slice(0, MAX_SEARCH)}…` : search };
    const where = whereMods(data, search, (t) => currentText().mod(t));
    if (!where || !base) return { title: T.t('none.title', said), body: T.t('none.body', { browse: T.t('browse.open') }) };
    const rune = runeFor(base, data, where.text);
    if (rune) {
      const name = currentText().say(RUNE_BY_ID.get(rune)?.name ?? rune);
      return { title: T.t('none.runeTitle', { rune: name }), body: T.t('none.runeBody', { runes: T.t('s2.runes').replace(/\s*[:：]\s*$/, '') }) };
    }
    if (where.kinds.includes(base.category)) {
      return { title: T.t('none.baseTitle'), body: T.t('none.otherBase', { kind: kindName(base.category) }) };
    }
    const names = where.kinds.map(kindName);
    const kinds = names.length > MAX_KINDS ? `${names.slice(0, MAX_KINDS).join(', ')}…` : names.join(', ');
    const change = canChangeBase && where.kinds.some((k) => k !== TABLET_CATEGORY);
    return {
      title: T.t('none.kindTitle', { kind: kindName(base.category) }),
      body: `${T.t('none.goesOn', { ...said, kinds })}${change ? ` ${T.t('none.changeBase')}` : ''}`,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `arrived`: whereMods reads the languages loaded so far
  }, [settled, search, data, base, canChangeBase, T, arrived]);
  return note && <div className="s-caveat" role="status"><b>{note.title}</b> {note.body}</div>;
}

/** Under a pasted item nothing could be read from. */
export function ItemUnread({ text }: { text: string }) {
  const T = useI18n();
  return useSettled(text) ? <div className="s-caveat" role="status"><b>{T.t('none.itemTitle')}</b> {T.t('none.itemBody')}</div> : null;
}
