/**
 * The name of the group a menu's choice stands in, as a screen reader says it before the choice (#1873): the words its
 * `aria-labelledby` points at, or `null` for a choice in no named group.
 */
export const groupNameOf = (choice: Element): string | null => {
  const labelId = choice.closest('[role="group"]')?.getAttribute('aria-labelledby') ?? null;
  return labelId === null ? null : (document.getElementById(labelId)?.textContent ?? null);
};
