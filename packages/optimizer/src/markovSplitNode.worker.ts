// A node lane of the split solve (markovSplitNode.ts): solves the pieces it is posted (markovSplitLanes.ts).

import { parentPort, workerData } from 'node:worker_threads';
import type { PatchData } from '../../engine/src/types.ts';
import type { LaneMessage } from './markovSplitLanes.ts';
import { pieceHost } from './markovSplitLanes.ts';

const { data } = workerData as { readonly data: PatchData };
const host = pieceHost(() => data);
parentPort?.on('message', (msg: LaneMessage) => { host(msg); });
