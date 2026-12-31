/// <reference lib="webworker" />
// A lane of the split solve, nested in the solve worker (splitLanes.ts): it loads its own copy of the data, as
// the solve worker does, and solves the locked pieces it is posted (packages/optimizer/src/markovSplitLanes.ts).

import type { PatchData } from '../../packages/engine/src/types.ts';
import type { LaneMessage } from '../../packages/optimizer/src/markovSplitLanes.ts';
import { pieceHost } from '../../packages/optimizer/src/markovSplitLanes.ts';
import { loadEngine } from './engine.ts';

/** What a lane tells the solve worker before it is handed anything. */
export type LaneHello = { readonly type: 'loaded' } | { readonly type: 'failed' };

const scope = self as unknown as DedicatedWorkerGlobalScope;
let data: PatchData | undefined;
const host = pieceHost(() => data);
scope.onmessage = (e: MessageEvent<LaneMessage>): void => { host(e.data); };
loadEngine().then(
  (eng) => { data = eng.data; scope.postMessage({ type: 'loaded' } satisfies LaneHello); },
  () => { scope.postMessage({ type: 'failed' } satisfies LaneHello); },
);
