/** Whether two plain values hold the same, their keys in the same order: a form's field and what is saved, or two whole states. */
export const same = (one: unknown, other: unknown): boolean =>
  JSON.stringify(one) === JSON.stringify(other);
