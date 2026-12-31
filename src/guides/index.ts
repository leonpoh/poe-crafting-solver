// The crafting guides in the order the list page shows them (public/guides/).
import { basics } from './basics.ts';
import { desecration } from './desecration.ts';
import { essencesGuide } from './essences.ts';
import { fracturing } from './fracturing.ts';
import type { Guide } from './kit.tsx';
import { lock } from './lock.ts';
import { omens } from './omens.ts';
import { solverGuide } from './solver.ts';

export const GUIDES: readonly Guide[] = [basics, essencesGuide, desecration, omens, fracturing, lock, solverGuide];
