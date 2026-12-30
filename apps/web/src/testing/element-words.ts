/**
 * An element in a failure's words. A failed `expect` prints the value it was given to the end, and an element holds its
 * parent, its document and its window: Bun wrote all of happy-dom for one line, 31 s for a `toBeNull()` on a project's
 * List, and then said only that the message was too long. With `sayNodesInWords` it says which element it was, at once.
 *
 * Bun asks a value for its own words (`inspect.custom`) in `toBe`, `toBeNull`, `toBeUndefined`, `toContain` and their like.
 * `toEqual`, `toStrictEqual` and `toMatchObject` do not ask: never hand them an element.
 */
import { inspect } from 'node:util';

const TEXT_MAX = 40;

/** Enough of an element to tell which one it is in a failure message. */
export const elementWords = (element: Element): string => {
  const role = element.getAttribute('role');
  const tag = `<${element.tagName.toLowerCase()}${role === null ? '' : ` role="${role}"`}>`;
  const label =
    element.getAttribute('aria-label') ??
    element.getAttribute('data-testid') ??
    element.textContent.trim().slice(0, TEXT_MAX);
  return label === '' ? tag : `${tag} "${label}"`;
};

const nodeWords = (node: Node): string => {
  if (node instanceof Element) return elementWords(node);
  const text = node.nodeValue?.trim().slice(0, TEXT_MAX) ?? '';
  return text === '' ? node.nodeName : `${node.nodeName} "${text}"`;
};

/** Has every node of the DOM now registered say itself in those words where it is printed. */
export const sayNodesInWords = (): void => {
  Object.defineProperty(Node.prototype, inspect.custom, {
    configurable: true,
    value(this: Node): string {
      return nodeWords(this);
    },
  });
};
