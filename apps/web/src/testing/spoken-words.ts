/**
 * The words an element is heard as: its text without what is hidden from a screen reader (a key's cap, a count, a second
 * line). A test reads a list of names from it in one go; one name alone is asked for by role (`getByRole`).
 */
export const spokenWords = (element: Element): string => {
  const copy = element.cloneNode(true) as Element;
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  return copy.textContent.trim();
};
