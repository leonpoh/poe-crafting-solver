/**
 * The side a later step of the craft works on, when this step aims for one side only: prefixes first leaves the
 * suffixes to step 2, and the other way round. Undefined when this step aims at both sides, or the craft wants
 * nothing on the other side (then a mod there really is junk).
 *
 * `locked`: the fractured mods the step starts with. It keeps them, and no part has to land them: fracture first's part 1
 * makes the other side with the lock on, and called every mod landing beside it junk, also one of part 2's (2026-12-29).
 */
export function laterSide(
  step: readonly string[], craft: readonly string[], sideOf: (id: string) => 'prefix' | 'suffix' | undefined,
  locked: readonly string[] = [],
): 'prefix' | 'suffix' | undefined {
  const here = new Set(step.filter((id) => !locked.includes(id)).map(sideOf));
  if (here.size !== 1) return undefined;
  const other = here.has('prefix') ? 'suffix' : here.has('suffix') ? 'prefix' : undefined;
  return other && craft.some((id) => !locked.includes(id) && sideOf(id) === other) ? other : undefined;
}
