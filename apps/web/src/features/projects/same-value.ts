/**
 * Whether two values of an item's field are one (D-439): equal, or two lists holding equal values in the same order. A list
 * field left out is an empty one: an item that wears no labels comes without `labelRefs`. Compared this way wherever a change
 * asks whether a field moved (`optimistic-change.ts`, `conflict.ts`), since two equal lists are never the same list.
 */
export const sameValue = (a: unknown, b: unknown): boolean => {
  const left = a === undefined && Array.isArray(b) ? [] : a;
  const right = b === undefined && Array.isArray(a) ? [] : b;
  if (Array.isArray(left) && Array.isArray(right))
    return left.length === right.length && left.every((value, at) => value === right[at]);
  return left === right;
};
