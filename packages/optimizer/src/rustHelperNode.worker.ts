// A node helper thread of the threaded Rust solve (rustThreadsNode.ts): runs rustHelper.ts on the start it is posted.

import { parentPort } from 'node:worker_threads';
import type { HelperStart } from './rustHelper.ts';
import { runHelper } from './rustHelper.ts';

parentPort?.once('message', (start: HelperStart) => { runHelper(start); });
