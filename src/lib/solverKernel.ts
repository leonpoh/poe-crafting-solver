// Which linear solves the page's solves run (packages/optimizer/src/linearKernel.ts): the Rust port by default, or
// the TypeScript original, for comparing the two (the maintainer's call, 2026-12-14). Both give the same answers;
// `?solver=ts` or `?solver=rust` in the address picks one, and the pick is kept in this browser until changed.

import { DEFAULT_KERNEL, kernelNamed, type KernelName } from '../../packages/optimizer/src/linearKernel.ts';

const KEY = 'poe-solver:kernel';

/** The kernel this page's solves ask for: the address's `?solver=`, else this browser's last pick, else the default. */
export function pageKernel(search = typeof location === 'undefined' ? '' : location.search): KernelName {
  const asked = kernelNamed(new URLSearchParams(search).get('solver'));
  try {
    if (asked !== undefined) { localStorage.setItem(KEY, asked); return asked; }
    return kernelNamed(localStorage.getItem(KEY)) ?? DEFAULT_KERNEL;
  } catch {
    return asked ?? DEFAULT_KERNEL;
  }
}
