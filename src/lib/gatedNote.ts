/**
 * What the card says when a craft was too big to weigh the Omen of Whittling and the Fracturing Orb in full
 * (`gatedTooBig`, markovGate.ts): searched near the plan without them (`gatedSearch`), or not weighed at all.
 * Shared by TrueCostCard and the simple page so both say the same (copy-audit 118).
 */
export function gatedTooBigNote(search: boolean, planner = 'the planner'): string {
  if (search) {
    return `This craft is too big for ${planner} to weigh the Omen of Whittling and the Fracturing Orb in full, so it searched for cheaper plans close to the one without them. A cheaper plan may exist.`;
  }
  return `This craft is too big for ${planner} to weigh the Omen of Whittling or the Fracturing Orb, so the plan uses neither. A cheaper plan may exist.`;
}

/**
 * What the card says when the craft was too big to weigh the Omen of Whittling before the Fracturing Orb, so
 * the plan whittles only after it (`whittledAfterFracture`, markovFromItem.ts). Both moves are weighed; the
 * Omen is not offered before the fracture (copy-audit 119).
 */
export function whittledAfterFractureNote(planner = 'the planner'): string {
  return `This craft is too big for ${planner} to weigh the Omen of Whittling before a Fracturing Orb, so the plan only uses it after the fracture. A cheaper plan may exist.`;
}

/**
 * What the card says when the plan fractures on a craft with a spare slot: it never carries on from a lock on
 * an unwanted mod (`junkLockRestarts`, markovFromItem.ts `lockedDead`; copy-audit 120).
 */
export function junkLockNote(): string {
  return "If the Fracturing Orb locks a modifier you don't want, the plan starts over rather than finishing around it. A cheaper plan may exist.";
}
