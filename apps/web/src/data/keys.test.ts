/** Two reads under one name would answer each other's screens: every family of the cache has a name of its own. */
import { expect, test } from 'bun:test';
import { keys } from './keys';

type KeyMaker = (...parts: readonly string[]) => unknown;

const named = (key: unknown): string => {
  const made: unknown =
    typeof key === 'function'
      ? (key as KeyMaker)(...Array.from({ length: key.length }, (_, at) => `part-${String(at)}`))
      : key;
  expect(made).toBeArray();
  return JSON.stringify(made);
};

test('no two families share a name', () => {
  const owners = new Map<string, string[]>();
  for (const [family, key] of Object.entries(keys)) {
    const name = named(key);
    owners.set(name, [...(owners.get(name) ?? []), family]);
  }
  expect([...owners.values()].filter((families) => families.length > 1)).toEqual([]);
});
