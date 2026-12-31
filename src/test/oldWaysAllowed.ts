// WHERE THE OLD WAYS (oldWays.ts) ARE STILL RIGHT, each with its reason. `oldWays.test.ts` fails on a spot that is not here and on a line here that no
// spot has any more. A new spot is moved over to the new way; it goes here only where the words are truly all there is to go by.
import type { Way } from './oldWays.ts';

/** The one place for each: every spot of that kind in it is right. */
export const OWNERS: readonly { readonly way: Way; readonly file: string; readonly why: string }[] = [
  { way: 'words', file: 'src/lib/itemMoves.ts', why: 'the one place that says which mod is which: its words are for plans saved before their mods had ids, and for an Essence\'s copy' },
  { way: 'views', file: 'src/lib/itemMoves.ts', why: 'which mods a move took off and landed' },
  { way: 'views', file: 'src/lib/policyPath.ts', why: 'what an outcome did is worked out here' },
  { way: 'views', file: 'src/lib/stateWords.ts', why: 'said here' },
  { way: 'views', file: 'src/simple/words.ts', why: 'the walk every card is made from' },
  { way: 'parts', file: 'src/simple/handOver.ts', why: 'the one place that reads how a part ends' },
  { way: 'parts', file: 'src/simple/carry.ts', why: 'the costs of what `handOver` read, walked on through the next part' },
  { way: 'views', file: 'src/simple/planView.ts', why: 'the one plan every place reads' },
  { way: 'views', file: 'src/simple/cardResults.ts', why: 'the card, worked out for `planView`' },
  { way: 'views', file: 'src/simple/cardHead.ts', why: 'its heading, for `planView`' },
];

/** Single spots, by their code (its first 120 characters), as often as they are there. */
export const ALLOWED: readonly { readonly way: Way; readonly file: string; readonly why: string; readonly code: readonly string[] }[] = [
  { way: 'joined', file: 'src/lib/streamerGear.ts', why: 'a streamer’s item, no plan', code: [
    's.map(textOf).join(\' or \')',
  ] },
  { way: 'joined', file: 'src/lib/stateWords.ts', why: 'no name of a mod in it but by `phrase` or `inRow`, or a plan saved before ids', code: [
    '[u.prefixes ? some(u.prefixes, \'prefix\') : \'\', u.suffixes ? some(u.suffixes, \'suffix\') : \'\'].filter(Boolean).join(\' and ',
  ] },
  { way: 'words', file: 'src/lib/stateWords.ts', why: 'no name of a mod in it but by `phrase` or `inRow`, or a plan saved before ids', code: [
    'm.text === at',
  ] },
  { way: 'joined', file: 'src/lib/engineMap.ts', why: 'the label that becomes `PolicyMod.text`: it is where the words are made', code: [
    'ids.map((id) => data.mods.get(id)?.text ?? id).join(\' or \')',
  ] },
  { way: 'words', file: 'src/lib/engineMap.ts', why: 'the label that becomes `PolicyMod.text`: it is where the words are made', code: [
    'x.text === label(ids)',
  ] },
  { way: 'joined', file: 'src/lib/engine.ts', why: 'a refusal’s reason, no card', code: [
    'names.join(\' or \')',
  ] },
  { way: 'joined', file: 'src/lib/pasteItem.ts', why: 'a key of its own, never shown', code: [
    'match.ids.join(\' or \')',
  ] },
  { way: 'joined', file: 'src/simple/words.ts', why: 'a mod’s own lines, or the recipe’s orders, which the saved step list holds in words alone; `until` lists the goals by name', code: [
    'text.split(\'\\n\').map((l) => l.replace(/#/g, \'X\').trim()).filter(Boolean).join(\' and \')',
    's.target.split(/\\s{2,}|\\n/).map((t) => t.trim()).filter(Boolean).map((t) => extra(t) ?? (t.startsWith(\'−\') ? off(t.slice',
  ] },
  { way: 'words', file: 'src/simple/words.ts', why: 'a mod’s own lines, or the recipe’s orders, which the saved step list holds in words alone; `until` lists the goals by name', code: [
    'modWords(x.text) === u',
  ] },
  { way: 'words', file: 'src/simple/lowRoll.ts', why: 'the page’s own look-ups (families, what the paste holds) are by words; a low roll and the mod asked for are two mods', code: [
    'x.text === low.text',
    'families?.(modWords(x.text)).some((f) => own.includes(f)) === true',
    'look.fractured?.(modWords(y.text), y.type) === true',
    'look.own?.(modWords(y.text), y.type)?.made === true',
    'modWords(x.text) === w',
  ] },
  { way: 'words', file: 'src/simple/MiniCard.tsx', why: 'a line the page writes itself, no mod', code: [
    'l.t.startsWith(`+1 ${side === \'prefix\' ? \'Prefix\' : \'Suffix\'} Modifier allowed`)',
  ] },
  { way: 'words', file: 'src/simple/lineChanges.ts', why: 'by id; the words for a line that has none', code: [
    'l.t.endsWith(l.mark)',
    '(was.id ?? was.t) === (now.id ?? now.t)',
    'want.t.startsWith(copy.spare)',
    '(x.id ?? x.t) === (l.id ?? l.t)',
  ] },
  { way: 'joined', file: 'src/simple/essenceCarried.ts', why: 'an id, never shown', code: [
    '`made ${m.id ?? m.t}`',
  ] },
  { way: 'words', file: 'src/simple/StateStrip.tsx', why: 'a line the page writes itself, no mod', code: [
    'l.t === allowedWords(l.side)',
  ] },
  { way: 'words', file: 'src/simple/buyInstead.ts', why: 'asks how many, or reads the two ways an Essence prints', code: [
    '(n.fracturedAlso?.length ?? 0) === 0',
    'm.text.split(\' or \')',
  ] },
  { way: 'words', file: 'src/simple/why.ts', why: 'the facts name a change’s mods by their words', code: [
    'x.text === t',
  ] },
  { way: 'words', file: 'src/simple/twinNames.ts', why: 'which name a line is drawn with, not which mod it is', code: [
    'x.t === l.t',
  ] },
  { way: 'words', file: 'src/simple/fullBone.tsx', why: 'the pick list is made of names: an offer is looked up by the name it was listed under, and a level by the words on the line', code: [
    'l.t === t',
    '/\\b(?:under modifier level \\d+|modifier level \\d+\\+)/.exec(`${l.t} ${l.note ?? \'\'}`)',
    'l.t.replace(BLOCKS, \'\') === t',
    'l.t.replace(BLOCKS, \'\')',
    'bare(l.t) === bare(t)',
    'l.t === name',
  ] },
  { way: 'words', file: 'src/simple/cardWords.tsx', why: 'the facts name a change’s mods by their words', code: [
    'off.has(x.text)',
    'lowLine(look, modWords(marked[0]!.text), named, marked[0]!.type).replace(/^Junk: /, \'\')',
  ] },
  { way: 'words', file: 'src/simple/fracture.ts', why: 'the craft’s own mods against the plan’s, before either has the other’s id', code: [
    'textOf(x.modId) === m.text',
    'x.text === o.text',
  ] },
  { way: 'views', file: 'src/simple/useFracture.ts', why: 'picks the states to check; says nothing', code: [
    'walkthrough',
  ] },
  { way: 'words', file: 'src/simple/realFinish.ts', why: 'the tables of twins and Essences are kept by words; an element for plans saved before ids', code: [
    'f?.essences?.get(modWords(x.text))',
    '(twins ??= twinsOf(eng, m)).get(modWords(x.text))',
    'like.includes(modWords(y.text))',
    'x.text.includes(elementIn(id))',
    'y.text === x.text',
    'y.text === text',
  ] },
  { way: 'words', file: 'src/simple/ownKept.ts', why: 'the pasted mod’s words, then its id (`sameMod`)', code: [
    'x.text === text',
    'x.text === text',
    'x.text === t',
    'y.text === t',
  ] },
  { way: 'views', file: 'src/simple/ownKept.ts', why: 'which mods a move took, by id', code: [
    'movedMods',
  ] },
  { way: 'words', file: 'src/simple/resultNotes.tsx', why: 'a goal against an item, for plans with no table of slots', code: [
    'x.text === g.text',
    'g.text === x.text',
  ] },
  { way: 'words', file: 'src/simple/rowWords.ts', why: 'whether a line with that name is still there: the item is drawn beside it', code: [
    'l.t === sided(text)',
  ] },
  { way: 'words', file: 'src/simple/cardResults.ts', why: 'look-ups by name (twins, Essences, the paste), the level on a junk line, or a plan saved with no table (`rolled`)', code: [
    'modWords(y.text) === w',
    'top.what === rest.what',
    'kept.has(m.text)',
    'pastedOn(n, m.text, x.rules).includes(m)',
    'l.t === lowLine(look, m, named)',
    't === l.t',
    'gone.indexOf(lowLine(look, modWords(x.text), named, x.type))',
    'l.t.includes(m.under ? `under modifier level ${m.at}` : `modifier level ${m.at}+`)',
    'old.t.replace(level, \'\')',
    'twins?.get(modWords(x.text))',
    'like.includes(modWords(y.text))',
    'twins?.has(modWords(x.text))',
    'finishOf?.essences?.get(modWords(x.text))',
    'finishOf?.essences?.has(modWords(x.text))',
  ] },
  { way: 'words', file: 'src/simple/partEnter.ts', why: 'one line drawn by the names of the part before: the two parts have ids of their own', code: [
    'lows.includes(l.t)',
    'lows.indexOf(l.t)',
    'as.has(l.t)',
    'as.get(l.t)',
    'c.t === okay',
  ] },
  { way: 'words', file: 'src/simple/cardHead.ts', why: 'the Essence’s table and the craft’s slots are kept by words', code: [
    'modWords(y.text) === forced',
    'look.slotOf?.(modWords(l.text))?.slot === s.slot',
  ] },
  { way: 'words', file: 'src/simple/LevelLadder.tsx', why: 'names against names: two parts, or a list of names a bone’s note was given', code: [
    'lookRef.current.wanted(modWords(y.text), l.side).join(\', \') === l.t',
    'wants.has(l.t)',
    'metLow.has(`${x.type}|${x.text}`)',
  ] },
  { way: 'words', file: 'src/overlay/matchItem.ts', why: 'the game’s copied item, which has words alone', code: [
    'x.text === text',
    'x.text === text',
    'x.text === text',
    '(n.craftedTarget && as(n.craftedTarget.text, n.craftedTarget.type)) !== r.crafted',
    'r.byEssence.get(as(x.text, x.type))',
    'r.lows.get(as(x.text, x.type))',
    'at === as.sided(x.text, x.type)',
    'x.text === textOf(id)',
  ] },
  { way: 'views', file: 'src/simple/TabletPlan.tsx', why: 'tablets have no cards of this kind', code: [
    'levelsOf',
    'walkthrough',
  ] },
  { way: 'words', file: 'src/simple/heldDone.ts', why: 'the pasted item against the craft, before any plan', code: [
    'x.text === textOf(id)',
  ] },
  { way: 'parts', file: 'src/simple/SimpleApp.tsx', why: 'how the last part ends, for its cost', code: [
    'knownEndings',
  ] },
  { way: 'views', file: 'src/simple/SimpleApp.tsx', why: 'makes the one plan the cards and the map are given', code: [
    'finishReader',
    'levelsOf',
    'walkthrough',
    'walkOf',
  ] },
  { way: 'words', file: 'src/simple/SimpleApp.tsx', why: 'one fixed word', code: [
    'st.hope === \'Finished\'',
  ] },
];
