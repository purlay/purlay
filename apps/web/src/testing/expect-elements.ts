/**
 * Exactly these elements, in this order: the same nodes, not ones that look like them. `toEqual` would compare what an element
 * holds, which is the whole page, and print it when it fails: over 8 GB for one line. Lint refuses it (`purlay/element-by-value`).
 */
import { expect } from 'bun:test';
import { elementWords } from './element-words';

const named = (elements: readonly Element[]): string =>
  elements.length === 0 ? 'none' : elements.map(elementWords).join(', ');

export const expectElements = (given: readonly Element[], wanted: readonly Element[]): void => {
  const same = given.length === wanted.length && given.every((each, at) => each === wanted[at]);
  expect(same ? 'those elements' : `${named(given)}; wanted ${named(wanted)}`).toBe(
    'those elements',
  );
};
