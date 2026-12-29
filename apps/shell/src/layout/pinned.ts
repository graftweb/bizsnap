/** The pinned keys with key moved before (or after) target; keys of shortcuts that are gone keep their places. */
export function movePinned(pinned: readonly string[], key: string, target: string, after = false): string[] {
  if (key === target || !pinned.includes(key) || !pinned.includes(target)) return [...pinned];
  const rest = pinned.filter((k) => k !== key);
  const i = rest.indexOf(target) + (after ? 1 : 0);
  return [...rest.slice(0, i), key, ...rest.slice(i)];
}

/** The pinned keys with key one step up or down among the visible ones. */
export function stepPinned(pinned: readonly string[], visible: readonly string[], key: string, step: -1 | 1): string[] {
  const i = visible.indexOf(key);
  const target = visible[i + step];
  if (i < 0 || target === undefined) return [...pinned];
  return movePinned(pinned, key, target, step > 0);
}
