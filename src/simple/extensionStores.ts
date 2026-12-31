// Where players get the price check extension (extension/): only the stores data/simple/price-extension.json lists a
// link for. Empty until a store has published it, and then the page offers no install button.
import stores from '../../data/simple/price-extension.json';

export interface StoreLink { readonly k: 'chrome' | 'firefox'; readonly url: string }

export const STORE_LINKS: readonly StoreLink[] = (['chrome', 'firefox'] as const)
  .map((k) => ({ k, url: typeof stores[k] === 'string' && /^https:\/\//.test(stores[k]) ? stores[k] : '' }))
  .filter((s) => s.url !== '');
