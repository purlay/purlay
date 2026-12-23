/** The labels on GitHub are those of `issue-labels.ts` (D-474). */
import { describe, expect, test } from 'bun:test';
import { labelRepairs } from './labels-sync-run';

const looked = (
  existing: readonly string[],
  used: readonly string[] = [],
): { readonly what: string[]; readonly inUse: readonly string[]; readonly calls: string[] } => {
  const calls: string[] = [];
  const { repairs, inUse } = labelRepairs(existing, ['api', 'web'], {
    isUsed: (label) => used.includes(label),
    create: (label) => calls.push(`create ${label}`),
    remove: (label) => calls.push(`remove ${label}`),
  });
  for (const { run } of repairs) run();
  return { what: repairs.map(({ what }) => what), inUse, calls };
};

describe('labelRepairs', () => {
  test('the set as it should be needs nothing', () => {
    expect(looked(['web', 'api'])).toEqual({ what: [], inUse: [], calls: [] });
  });
  test('a missing label is made', () => {
    expect(looked(['web']).calls).toEqual(['create api']);
  });
  test('one outside the set goes only when nothing carries it, and is named otherwise', () => {
    const { calls, inUse, what } = looked(
      ['api', 'web', 'wontfix', 'large-change'],
      ['large-change'],
    );
    expect(calls).toEqual(['remove wontfix']);
    expect(what).toEqual(['label `wontfix` is deleted: no issue and no pull request carries it']);
    expect(inUse).toEqual(['large-change']);
  });
  test('GitHub tells no capitals apart, so `API` is there and is not made again', () => {
    expect(looked(['API', 'web']).calls).toEqual([]);
  });
  test('an empty answer is no repository without labels: nothing is made of it', () => {
    expect(() => looked([])).toThrow('no label could be read');
  });
});
