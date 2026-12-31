// The unit a stat is printed in (displayUnits.mjs), on the stats that need it and one that does not.

import { describe, it, expect } from 'vitest';
import { shownRange } from './displayUnits.mjs';

describe('shownRange', () => {
  it('prints Life Regeneration per second, not per minute', () => {
    expect(shownRange('base_life_regeneration_rate_per_minute', [1986, 2160])).toEqual([33.1, 36]);
    expect(shownRange('allies_in_presence_life_regeneration_rate_per_minute', [60, 120])).toEqual([1, 2]);
  });

  it('prints flask charges in hundredths: five tiers a belt can be told apart by', () => {
    const id = 'generate_x_charges_for_any_flask_per_minute';
    expect([[18, 21], [22, 25], [26, 29], [30, 33], [34, 37]].map((r) => shownRange(id, r)))
      .toEqual([[0.3, 0.35], [0.37, 0.42], [0.43, 0.48], [0.5, 0.55], [0.57, 0.62]]);
  });

  it('prints a permyriad as a percentage', () => {
    expect(shownRange('base_life_leech_from_physical_attack_damage_permyriad', [600, 690])).toEqual([6, 6.9]);
    expect(shownRange('map_ritual_offered_rewards_from_rerolls_have_permyriad_chance_to_cost_no_tribute', [300, 600])).toEqual([3, 6]);
  });

  it("prints a weapon's own Critical Hit Chance as a percentage", () => {
    expect(shownRange('local_critical_strike_chance', [441, 500])).toEqual([4.41, 5]);
    // The "increased" stat is a plain percentage and is left alone.
    expect(shownRange('critical_strike_chance_+%', [35, 38])).toEqual([35, 38]);
  });

  it('leaves every other stat as the game stores it', () => {
    expect(shownRange('chaos_damage_+%', [25, 34])).toEqual([25, 34]);
    expect(shownRange('damage_taken_goes_to_life_over_4_seconds_%', [10, 12])).toEqual([10, 12]);
  });
});
