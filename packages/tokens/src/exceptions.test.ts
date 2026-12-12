/**
 * The named exceptions (D-401): the only way past a hard design gate, each one a value, a reason and the decision record
 * that names it. Planted here; the real file is judged by `tokens:check` and the application's provenance test.
 */
import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decisionReader, judgeExceptions, parseExceptions, type HardFinding } from './exceptions';

const entry = (overrides: object = {}): object => ({
  id: 'heat-ramp',
  gate: 'local-raw',
  sites: ['local-raw --heat-0: #222226'],
  value: '#222226',
  reason: 'the dashboard heat ramp is drawn in its own stylesheet',
  decision: 'D-401',
  ...overrides,
});
const file = (...entries: object[]): string => JSON.stringify({ note: 'x', exceptions: entries });

const finding = (site: string, gate: HardFinding['gate'] = 'local-raw'): HardFinding => ({
  gate,
  site,
  where: 'features/x.css:3',
});
const records: Readonly<Record<string, string>> = {
  'D-401': 'The exceptions: `heat-ramp`, `soft-edge`.',
  // Uses the word, never names the id.
  'D-247': 'A control edge is soft; the heat-ramp is a ramp.',
};
const decision = (id: string): string | undefined => records[id];

describe('the exceptions file', () => {
  test('reads each entry with its value, reason and decision', () => {
    const [read] = parseExceptions(file(entry()));
    expect(read).toEqual({
      id: 'heat-ramp',
      gate: 'local-raw',
      sites: ['local-raw --heat-0: #222226'],
      value: '#222226',
      reason: 'the dashboard heat ramp is drawn in its own stylesheet',
      decision: 'D-401',
    });
  });

  test.each([
    ['no reason', { reason: ' ' }, 'reason'],
    ['no value', { value: '' }, 'value'],
    ['a decision that is not a record id', { decision: 'D401' }, 'decision'],
    ['an unknown gate', { gate: 'taste' }, 'gate'],
    ['no sites', { sites: [] }, 'sites'],
    ['an id that is not kebab case', { id: 'Heat Ramp' }, 'id'],
  ])('refuses an entry with %s', (_what, overrides, field) => {
    expect(() => parseExceptions(file(entry(overrides)))).toThrow(field);
  });

  test('refuses a duplicate id and a site named twice', () => {
    expect(() => parseExceptions(file(entry(), entry()))).toThrow('heat-ramp is named twice');
    expect(() => parseExceptions(file(entry(), entry({ id: 'other' })))).toThrow(
      'local-raw --heat-0: #222226 is excepted twice',
    );
  });

  test('refuses counts: an exception names its sites, it does not count them', () => {
    expect(() => parseExceptions(file(entry({ sites: { 'a.tsx': 3 } })))).toThrow('sites');
  });
});

describe('judging findings against the exceptions', () => {
  test('refuses a hard finding no exception names, with its place', () => {
    const judged = judgeExceptions([finding('local-raw --x: 3px')], [], decision);
    expect(judged.refused.map((one) => one.where)).toEqual(['features/x.css:3']);
    expect(judged.problems).toEqual([]);
  });

  test('passes a finding an exception names, wherever the file now is', () => {
    const exceptions = parseExceptions(file(entry()));
    const moved = { ...finding('local-raw --heat-0: #222226'), where: 'moved/y.css:90' };
    expect(judgeExceptions([moved], exceptions, decision)).toEqual({ refused: [], problems: [] });
  });

  test('an exception covers its gate only', () => {
    const exceptions = parseExceptions(file(entry()));
    const judged = judgeExceptions(
      [finding('local-raw --heat-0: #222226', 'calc-factor')],
      exceptions,
      decision,
    );
    expect(judged.refused).toHaveLength(1);
  });

  test('refuses a stale site: the value it names is gone or changed', () => {
    const exceptions = parseExceptions(file(entry()));
    const judged = judgeExceptions([finding('local-raw --heat-0: #222227')], exceptions, decision);
    expect(judged.refused).toHaveLength(1);
    expect(judged.problems.join('\n')).toContain(
      'heat-ramp: local-raw --heat-0: #222226 matches nothing now',
    );
  });

  test('refuses an exception whose record is missing, or does not name it', () => {
    const missing = parseExceptions(file(entry({ decision: ['D', '999'].join('-') })));
    expect(
      judgeExceptions([finding('local-raw --heat-0: #222226')], missing, decision).problems,
    ).toEqual([['heat-ramp: D', '999 does not exist in docs/decisions'].join('-')]);
    const unnamed = parseExceptions(file(entry({ decision: 'D-247' })));
    expect(
      judgeExceptions([finding('local-raw --heat-0: #222226')], unnamed, decision).problems,
    ).toEqual(['heat-ramp: D-247 does not name it; the record that allows an exception says so']);
  });

  test('judges only the gates it is given, so each gate is judged by the check that sees it', () => {
    const exceptions = parseExceptions(
      file(
        entry(),
        entry({
          id: 'soft-edge',
          gate: 'contrast',
          sites: ['contrast border-strong on surface-000'],
        }),
      ),
    );
    const judged = judgeExceptions([finding('local-raw --heat-0: #222226')], exceptions, decision, [
      'local-raw',
    ]);
    expect(judged).toEqual({ refused: [], problems: [] });
  });
});

describe('reading the decision records', () => {
  test('finds a record by its id in any area folder, and nothing for an id with no record', () => {
    const root = mkdtempSync(join(tmpdir(), 'decisions-'));
    try {
      mkdirSync(join(root, 'web-ui'));
      writeFileSync(join(root, 'web-ui', 'D-401-gates-hard-on-provenance.md'), '# D-401 heat-ramp');
      writeFileSync(join(root, 'web-ui', 'D-40-older.md'), '# D-40');
      const read = decisionReader(root);
      expect(read('D-401')).toBe('# D-401 heat-ramp');
      expect(read('D-40')).toBe('# D-40');
      expect(read('D-4')).toBeUndefined();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
