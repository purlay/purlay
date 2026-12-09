/**
 * The scale's lists are seen to refuse growth against their base, and to let a shrink through (D-387).
 */
import { describe, expect, test } from 'bun:test';
import { grown, type Lists } from './ratchet';

const allowList = (uses: object, constants: readonly string[] = []): string =>
  JSON.stringify({ note: 'x', constants, uses });
const debt = (tokens: object): string => JSON.stringify({ note: 'x', tokens });

const lists = (
  base: { readonly allow?: string; readonly debt?: string },
  head: { readonly allow: string; readonly debt: string },
): Lists => ({
  allowList: { path: 'apps/web/scale-allowlist.json', base: base.allow, head: head.allow },
  debt: { path: 'packages/tokens/scale-debt.json', base: base.debt, head: head.debt },
});

const before = {
  allow: allowList({ 'a.tsx': { 'off-scale spacing 10px': 2 } }, ['a.tsx GAP']),
  debt: debt({ 'space-2-5': '10px' }),
};

describe('the scale ratchet', () => {
  test('passes lists that held, and lists that shrank', () => {
    expect(grown(lists(before, { allow: before.allow, debt: before.debt }))).toEqual([]);
    expect(
      grown(
        lists(before, {
          allow: allowList({ 'a.tsx': { 'off-scale spacing 10px': 1 } }),
          debt: debt({}),
        }),
      ),
    ).toEqual([]);
  });

  test('refuses a higher count, a new key, a new constant, a new debt and a moved one', () => {
    const head = {
      allow: allowList({ 'a.tsx': { 'off-scale spacing 10px': 3 }, 'b.tsx': { 'nudge 1px': 1 } }, [
        'a.tsx GAP',
        'b.tsx ROW_HEIGHT',
      ]),
      debt: debt({ 'space-2-5': '11px', 'space-1-5': '6px' }),
    };
    expect(grown(lists(before, head))).toEqual([
      'apps/web/scale-allowlist.json: a.tsx  off-scale spacing 10px: 2 → 3',
      'apps/web/scale-allowlist.json: b.tsx  nudge 1px: 0 → 1',
      'apps/web/scale-allowlist.json: a new constant, b.tsx ROW_HEIGHT',
      'packages/tokens/scale-debt.json: space-2-5 moved from 10px to 11px, still off the scale',
      'packages/tokens/scale-debt.json: a new debt, space-1-5 (6px)',
    ]);
  });

  test('lets the change that introduces the lists through: its base has none', () => {
    expect(grown(lists({}, { allow: before.allow, debt: before.debt }))).toEqual([]);
  });
});
