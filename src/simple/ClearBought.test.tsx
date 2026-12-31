import { beforeAll, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { EN } from '../lib/i18n.ts';
import { I18nProvider } from './I18n.tsx';
import { ClearBought, clearCard, withClearing } from './ClearBought.tsx';

const mod = { t: '30% increased Movement Speed', k: 'want' as const, side: 'prefix' as const };
beforeAll(() => { Element.prototype.scrollIntoView = () => undefined; });

describe('a base bought already fractured', () => {
  it('has a card that takes its other mods off, one Annulment each, and keeps the fractured one', () => {
    const c = clearCard(mod, 3);
    expect(c.orbs).toEqual(['Orb of Annulment', 'Orb of Annulment', 'Orb of Annulment']);
    expect(c.from.lines).toHaveLength(4);
    expect(c.outs[0]!.item.lines.filter((l) => !l.removed)).toEqual([{ ...mod, fractured: true }]);
  });
  it('puts those orbs on the shopping list, for every base bought, with the ones the plan uses anyway', () => {
    expect(withClearing([{ name: 'Chaos Orb', count: 4 }], 3)).toEqual([{ name: 'Chaos Orb', count: 4 }, { name: 'Orb of Annulment', count: 3 }]);
    const two = withClearing([{ name: 'Orb of Annulment', count: 0.5 }, { name: 'New white base', count: 1 }], 3);
    expect(two.find((x) => x.name === 'Orb of Annulment')!.count).toBe(6.5);
  });
  it('goes on to whatever the page draws after it', async () => {
    const lit = vi.fn();
    render(<I18nProvider initial="en" catalog={EN}><div>
      <ClearBought mod={mod} n={3} cost="1.1 div" look={{ base: 'Bound Boots', wanted: (t) => [t] }} caps={{ prefixes: 3, suffixes: 3 }} icons={() => null} />
      <div /><section ref={(el) => { if (el) el.scrollIntoView = lit; }}>quality</section>
    </div></I18nProvider>);
    // Which side its other mods sit on is not known, so the item as bought counts none.
    expect(document.querySelector('.fl-from')!.textContent).not.toMatch(/Prefixes/);
    fireEvent.click(screen.getByRole('button', { name: 'Go on to the next step' }));
    await vi.waitFor(() => expect(lit).toHaveBeenCalled());
  });
});
