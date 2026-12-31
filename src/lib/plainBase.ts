// The base a family is drawn as when the player named none: an ordinary one (no Runeforged or Runemastered base) that
// the trade site lists, since the searches name the base the card shows. Until 2026-12-30 Gloves (Str + Dex), Sceptres
// and Chaos Wands were drawn as bases nobody can hold, and every search for one found nothing.
import untraded from '../../data/trade/untraded-bases.json';

const UNTRADED: ReadonlySet<string> = new Set(untraded.names);

/** Whether a base is an ordinary one a player can buy. */
export const isPlainBase = (name: string): boolean => !/^Rune(forged|mastered) /.test(name) && !UNTRADED.has(name);

/** The first ordinary base of a family; undefined where it has none. */
export const plainBase = (names: readonly string[]): string | undefined => names.find(isPlainBase);
