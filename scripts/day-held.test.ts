/**
 * A test whose world is dated from today holds that day on the clock the page reads it from (#1817, #1818). The screens
 * turn their day at midnight (`useToday`); a test that takes today from the machine's clock and lets the page read its own
 * fails whenever a run crosses midnight between the two, which on a busy pipeline is a matter of time, not luck.
 *
 * - A component test whose fixtures take today from the real clock holds it with `holdDay` (`apps/web/src/testing/hold-day.ts`).
 * - A browser test that dates its world from the wall clock's day pins the page's clock (`pinToday` in
 *   `apps/web/e2e/projects-world.ts`, or `page.clock` itself).
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const filesOf = (pattern: string, under: string): readonly string[] =>
  [...new Bun.Glob(pattern).scanSync({ cwd: under })].map((name) => `${under}/${name}`).sort();

const read = (path: string): string => readFileSync(path, 'utf8');

describe('a test dated from today holds the day the page reads', () => {
  test('a component test that takes today from the real clock holds it', () => {
    const unheld = filesOf('**/*.test.{ts,tsx}', 'apps/web/src').filter((path) => {
      const text = read(path);
      return text.includes('new Date().toISOString().slice(0, 10)') && !text.includes('holdDay(');
    });
    expect(unheld).toEqual([]);
  });

  test('a browser test that dates its world from the wall clock’s day pins the page’s clock', () => {
    const unpinned = filesOf('*.ts', 'apps/web/e2e').filter((path) => {
      const text = read(path);
      return (
        text.includes('wallClock().toISOString().slice(0, 10)') &&
        !/pinToday\(|\.clock\.(install|setFixedTime)\(/.test(text)
      );
    });
    expect(unpinned).toEqual([]);
  });
});

/** An end written into a row: the column, then a day spelled out, as a value, a `new Date` or SQL. */
const WRITTEN_END =
  /\b\w*(?:expires_at|_until)['"]?\s*(?::|=)\s*(?:new Date\(\s*)?['"`](\d{4}-\d{2}-\d{2})/g;

/** The rows of a test that end on a day not yet come. A day gone by is how an ended row is said, and stays allowed. */
const endsToCome = (text: string, today: string): readonly string[] =>
  [...text.matchAll(WRITTEN_END)].filter(([, day = '']) => day > today).map(([end]) => end);

/**
 * The database, the sign-in and `tenancy.ts` read the real clock, so a row that ends on a day written out passes until that day
 * and then fails every pull request (#3145). Count the end from now (`aDayFromNow`, `apps/api/src/testing/doubles.ts`).
 */
describe('a row a test writes does not end on a day written out', () => {
  test('the day to come is seen in a value, in a Date and in SQL, and a day gone by is not', () => {
    const seen = endsToCome(
      [
        "guest_expires_at: new Date('2031-01-01T00:00:00Z'),",
        "update sessions set expires_at = '2031-01-02'",
        "deep_work_until: '2031-01-03',",
        "expires_at: new Date('2020-01-01'),",
        'expires_at: aDayFromNow(),',
      ].join('\n'),
      '2030-01-01',
    );
    expect(seen).toHaveLength(3);
  });

  test('no test of the server or of a package writes one', () => {
    const today = new Date().toISOString().slice(0, 10);
    const written = [
      ...filesOf('**/{*.test,*.testing}.ts', 'apps/api/src'),
      ...filesOf('testing/**/*.ts', 'apps/api/src'),
      ...filesOf('*/src/**/*.test.ts', 'packages'),
    ].flatMap((path) => endsToCome(read(path), today).map((end) => `${path}: ${end}`));
    expect(written).toEqual([]);
  });
});
