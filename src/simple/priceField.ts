// The form's two price boxes, a new base and the budget: a number and its currency, as the price boxes in the results
// have. The boxes took divine only until 2026-12-29, and "20 ex", or anything else they couldn't read, was dropped
// without a word.
//
// Links, saved crafts and the server read these prices in divine (share.ts `baseDiv`), so each keeps that beside what
// was typed: `div`, worked out once, when the player types. What the page counts is always the typed number at the
// rates on screen (`readPrice`), so 20 ex stays 20 ex when a divine is worth more tomorrow, and the craft's code stays
// the same code.
import type { PriceUnit, TypedPrice } from './boughtBases.ts';
import { readPrice } from './boughtBases.ts';

export interface PriceField extends TypedPrice {
  /** The price in divine, as links and saved crafts carry it; "" for an empty box or one that isn't a price. */
  readonly div: string;
}

type Per = Readonly<Record<PriceUnit, number | undefined>>;

/** A price typed in divine, or none. */
export const inDivine = (div: string): PriceField => ({ text: div, unit: 'divine', div });

/** The box as a craft kept it. */
export const keptField = (div: string, typed: TypedPrice | undefined): PriceField => (typed ? { ...typed, div } : inDivine(div));

/** The box as just typed. In divine it is kept as written, "0,5" included. */
export function typedField(p: TypedPrice, per: Per): PriceField {
  const ex = readPrice(p, per);
  const div = ex === undefined || ex === null || !per.divine ? '' : p.unit === 'divine' ? p.text.trim() : (ex / per.divine).toFixed(9).replace(/\.?0+$/, '');
  return { ...p, div };
}

const typedPart = (f: PriceField): TypedPrice | undefined => (f.unit === 'divine' || f.div === '' ? undefined : { text: f.text, unit: f.unit });

/** What a craft keeps of the boxes besides their prices in divine: the text and the currency, for one not in divine. */
export function typedParts(base: PriceField, budget: PriceField, item?: PriceField): { baseTyped?: TypedPrice; budgetTyped?: TypedPrice; startTyped?: TypedPrice } {
  const b = typedPart(base), g = typedPart(budget), i = item && typedPart(item);
  return { ...(b ? { baseTyped: b } : {}), ...(g ? { budgetTyped: g } : {}), ...(i ? { startTyped: i } : {}) };
}
