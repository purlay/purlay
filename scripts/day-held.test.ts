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
