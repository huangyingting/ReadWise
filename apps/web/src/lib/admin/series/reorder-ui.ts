/**
 * PURE, client-safe helpers for reordering a series' articles in the admin
 * Series UI (issue #1144), WITHOUT any React/DOM/network: the two pure
 * array-reorder helpers the island's local state uses.
 */

/**
 * Returns a NEW array with the item at `index` swapped one slot up or down.
 * Out-of-bounds moves (index 0 + "up", last + "down", or an invalid index)
 * return an unchanged COPY. The input is never mutated. PURE.
 */
export function moveArticleId(
  ids: readonly string[],
  index: number,
  dir: "up" | "down",
): string[] {
  const next = ids.slice();
  const target = dir === "up" ? index - 1 : index + 1;
  if (index < 0 || index >= next.length || target < 0 || target >= next.length) {
    return next;
  }
  const tmp = next[index]!;
  next[index] = next[target]!;
  next[target] = tmp;
  return next;
}

/** Length + element-wise equality of two id orders. PURE. */
export function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}
