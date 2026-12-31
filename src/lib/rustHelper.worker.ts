/// <reference lib="webworker" />
// A helper thread of the threaded Rust solve in the browser (rustThreadsWeb.ts): runs rustHelper.ts on the start it
// is posted, and blocks there for the worker's life.

import type { HelperStart } from '../../packages/optimizer/src/rustThreads.ts';
import { runHelper } from '../../packages/optimizer/src/rustHelper.ts';

self.onmessage = (e: MessageEvent<HelperStart>): void => { runHelper(e.data); };
