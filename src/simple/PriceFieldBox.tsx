// A price box of the craft form: its label, the number, its currency, and what is wrong when it isn't a price.
import { useId } from 'react';
import type { ReadRates } from '../lib/listingPrice.ts';
import { readPrice, type PriceUnit } from './boughtBases.ts';
import { PRICE_UNITS, perUnit } from './PriceBox.tsx';
import { typedField, type PriceField } from './priceField.ts';
import { useI18n } from './I18n.tsx';

export function PriceFieldBox({ label, unitLabel, placeholder, value, rates, onChange }: {
  label: string;
  /** The currency list's name, for a screen reader. */
  unitLabel: string;
  placeholder: string;
  value: PriceField; rates: ReadRates; onChange: (f: PriceField) => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const per = perUnit(rates);
  const bad = readPrice(value, per) === null;
  return (
    <div className="s-pricefield">
      <label htmlFor={id}>{label}</label>
      <span className="bi-in">
        <input id={id} type="text" inputMode="decimal" placeholder={placeholder} value={value.text} aria-invalid={bad} aria-describedby={bad ? `${id}-bad` : undefined}
          onChange={(e) => onChange(typedField({ text: e.target.value, unit: value.unit }, per))} />
        <select aria-label={unitLabel} value={value.unit} onChange={(e) => onChange(typedField({ text: value.text, unit: e.target.value as PriceUnit }, per))}>
          {PRICE_UNITS.filter(([u]) => per[u] || u === value.unit).map(([u, words]) => <option key={u} value={u}>{words}</option>)}
        </select>
      </span>
      {bad && <p className="s-error s-pricefield-bad" id={`${id}-bad`} role="status">{t('buy.bad')}</p>}
    </div>
  );
}
