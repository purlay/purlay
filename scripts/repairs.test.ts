/** What holds every repair the board's workflow makes by itself (D-474): a limit, one path for a dry run, and a line each. */
import { describe, expect, spyOn, test } from 'bun:test';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyRepairs, mostRepairs, say, TooEarly, type Repair } from './repairs';

const some = (count: number): { readonly repairs: Repair[]; readonly made: number[] } => {
  const made: number[] = [];
  return {
    made,
    repairs: Array.from({ length: count }, (_, index) => ({
      what: `repair ${String(index)}`,
      run: (): boolean => {
        made.push(index);
        return true;
      },
    })),
  };
};

const applied = (
  repairs: readonly Repair[],
  over: { dryRun?: boolean; most?: number; leaveRest?: boolean } = {},
): string[] => {
  const said: string[] = [];
  applyRepairs(repairs, { dryRun: false, most: 20, say: (line) => said.push(line), ...over });
  return said;
};

describe('applyRepairs', () => {
  test('each is made and said, in order', () => {
    const { repairs, made } = some(2);
    expect(applied(repairs)).toEqual(['repair 0', 'repair 1']);
    expect(made).toEqual([0, 1]);
  });

  test('as many as the limit are made; one more and none is, and the error names them', () => {
    const allowed = some(20);
    applied(allowed.repairs);
    expect(allowed.made).toHaveLength(20);
    const { repairs, made } = some(21);
    expect(() => applied(repairs)).toThrow(
      /^21 repairs in one run, and 20 is the most: none is made/,
    );
    expect(() => applied(repairs)).toThrow('repair 20');
    expect(made).toEqual([]);
  });

  test('a dry run says the same and makes none, and meets the same limit', () => {
    const { repairs, made } = some(2);
    expect(applied(repairs, { dryRun: true })).toEqual([
      'would be done: repair 0',
      'would be done: repair 1',
    ]);
    expect(() => applied(repairs, { dryRun: true, most: 1 })).toThrow('none is made');
    expect(made).toEqual([]);
  });

  test('the refusal says how to have them made, more than one run can make too', () => {
    expect(() => applied(some(45).repairs)).toThrow('by hand with most_repairs at 45 or more');
    expect(() => applied(some(250).repairs)).toThrow(
      'by hand with most_repairs at 100, 3 times: each run makes the next 100',
    );
    const { repairs, made } = some(250);
    expect(applied(repairs, { most: 100 }).at(-1)).toBe(
      '150 more are left to the next run: 100 is the most',
    );
    expect(made).toHaveLength(100);
  });

  test('what the next run finds again is made up to the limit, and the rest is left to it', () => {
    const { repairs, made } = some(3);
    expect(applied(repairs, { most: 2, leaveRest: true })).toEqual([
      'repair 0',
      'repair 1',
      '1 more are left to the next run: 2 is the most',
    ]);
    expect(made).toEqual([0, 1]);
  });

  test('one that found nothing left to do is not said to be done', () => {
    expect(applied([{ what: 'late', run: (): boolean => false }, ...some(1).repairs])).toEqual([
      'repair 0',
    ]);
  });

  test('an allowance that is used up stops at once: every further call would be refused', () => {
    const { repairs, made } = some(1);
    const early: Repair = {
      what: 'early',
      run: () => {
        throw new TooEarly('used up');
      },
    };
    expect(() => applied([early, ...repairs])).toThrow(TooEarly);
    expect(made).toEqual([]);
  });

  test('one that fails keeps no other waiting, is not said to be done, and is named at the end', () => {
    const said: string[] = [];
    const { repairs, made } = some(2);
    const failing: Repair = {
      what: 'refused',
      run: () => {
        throw new Error('no');
      },
    };
    expect(() => {
      applyRepairs([...repairs.slice(0, 1), failing, ...repairs.slice(1)], {
        dryRun: false,
        most: 20,
        say: (line) => said.push(line),
      });
    }).toThrow('1 of 3 repairs failed:\n- refused: no');
    expect(said).toEqual(['repair 0', 'repair 1']);
    expect(made).toEqual([0, 1]);
  });
});

describe('mostRepairs', () => {
  test('is 20 unless whoever starts the workflow by hand says another number', () => {
    expect(mostRepairs(undefined)).toBe(20);
    expect(mostRepairs('')).toBe(20);
    expect(mostRepairs('45')).toBe(45);
    expect(mostRepairs('100')).toBe(100);
  });
  test.each(['0', '-1', '1e9', 'all', '2.5', '101', '9999'])('%s is no limit', (said) => {
    expect(() => mostRepairs(said)).toThrow('is not a number of repairs');
  });
});

describe('say', () => {
  test('a line is in the log, and on the run’s page after those before it when there is a page', () => {
    const folder = mkdtempSync(join(tmpdir(), 'repairs-say-'));
    const log = spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      const page = join(folder, 'page');
      say('label x is made', page);
      say('label y is made', page);
      // By hand there is none: an empty name is no file either.
      say('label z is made', '');
      expect(log.mock.calls).toEqual([
        ['label x is made'],
        ['label y is made'],
        ['label z is made'],
      ]);
      expect(readFileSync(page, 'utf8')).toBe('- label x is made\n- label y is made\n');
      expect(readdirSync(folder)).toEqual(['page']);
    } finally {
      log.mockRestore();
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
