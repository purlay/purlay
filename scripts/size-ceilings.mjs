/**
 * How large a source file or function may be, how often a test file may wait on the clock, how often the API does in one place
 * what belongs in another, and what is over that today, frozen (D-475, D-498, D-538).
 *
 * `size-ceilings.json` holds the limits and, for each file over one, a ceiling for each of its sizes: the size rounded up
 * to its step, so that a small fix fits. The lint rules made here hold every file to that: over a limit with no ceiling, or
 * over its ceiling, is refused. What needs the base commit is `size-ratchet.ts`'s: that no ceiling was raised, and that a
 * file the change made a step smaller has its ceiling lowered.
 *
 * ESLint's own four rules do the counting of sizes. They run inside this one, given the limits, and their reports are read as
 * measurements: a second counter would drift from the one everybody knows. What waits on the clock is `clock-waits.mjs`'s,
 * and what the API's places are counted for `api-counts.mjs`'s.
 */
import { readFileSync } from 'node:fs';
import { relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { builtinRules } from 'eslint/use-at-your-own-risk';
import {
  doorPublishes,
  doorQueries,
  doorTransactions,
  leftOutRoutes,
  roleChecks,
} from './api-counts.mjs';
import { clockWaits, timeBounds } from './clock-waits.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** The list's path, as messages and git name it. */
export const LIST = 'scripts/size-ceilings.json';

const readJson = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));

/** The files that measure the browser: `playwright.config.ts` runs them apart, and waiting and timing is what they are for. */
const measuringFiles = readJson('apps/web/e2e/measuring-files.json');

/** Tests, and what only tests use. */
export const TESTS = {
  files: [
    '**/*.test.{ts,tsx}',
    '**/*.testing.{ts,tsx}',
    '**/testing/**/*.{ts,tsx}',
    '**/testing.{ts,tsx}',
    'apps/web/e2e/**/*.ts',
  ],
  ignores: [...Object.values(measuringFiles.shards).flat(), ...measuringFiles.helpers].map((glob) =>
    glob.replace('**/', 'apps/web/e2e/**/'),
  ),
};

/** The files each kind of measure is taken of. `source` is what a source text is measured as; lint names the folders. */
export const PLACES = {
  source: { files: ['**/*.ts', '**/*.tsx'], ignores: TESTS.files },
  tests: TESTS,
  // The one place that may name a role to compare: what a role may do is declared and answered there.
  roles: {
    files: ['apps/api/src/**/*.ts'],
    ignores: [...TESTS.files, 'apps/api/src/platform/module-kit/permissions.ts'],
  },
  doors: {
    files: [
      'apps/api/src/ingress/**/*.ts',
      'apps/api/src/realtime/**/*.ts',
      'apps/api/src/features/*/http/**/*.ts',
    ],
    ignores: TESTS.files,
  },
  contracts: { files: ['apps/api/src/testing/endpoints-left-out.ts'], ignores: [] },
};

const MEASURES = {
  lines: {
    of: 'source',
    rule: builtinRules.get('max-lines'),
    options: { skipBlankLines: true, skipComments: true },
    read: ({ actual }) => ({ value: actual, what: 'This file' }),
    unit: 'lines of code',
    remedy: 'Move one of its responsibilities to a file of its own',
  },
  functions: {
    of: 'source',
    rule: builtinRules.get('max-lines-per-function'),
    options: { skipBlankLines: true, skipComments: true, IIFEs: true },
    read: ({ lineCount, name }) => ({ value: lineCount, what: name }),
    unit: 'lines of code in a function',
    remedy: 'Extract a hook, a component or a helper that has a name of its own',
  },
  complexity: {
    of: 'source',
    rule: builtinRules.get('complexity'),
    options: { variant: 'modified' },
    read: ({ complexity, name }) => ({ value: complexity, what: name }),
    unit: 'branches in a function',
    remedy: 'Extract a decision into a function, or turn a chain of cases into a table',
  },
  depth: {
    of: 'source',
    rule: builtinRules.get('max-depth'),
    options: {},
    read: ({ depth }) => ({ value: depth, what: 'This block' }),
    unit: 'levels of nesting',
    remedy: 'Return early, or extract the inner block',
  },
  // The ones below count sites: a file has one number of each, and no site has a size.
  waits: {
    of: 'tests',
    counted: true,
    decision: 'D-498',
    rule: clockWaits,
    what: 'This waits on the clock',
    remedy:
      'Wait for the event itself: in the browser suite `await expect(locator)…` or `expect.poll`, elsewhere the promise of what is awaited. When time has to pass, move a fake clock (`page.clock`, `jest.useFakeTimers`, `aMovableClock`), or give the code a shorter deadline',
  },
  bounds: {
    of: 'tests',
    counted: true,
    decision: 'D-498',
    rule: timeBounds,
    what: 'This fails when the machine is slow',
    remedy:
      'Assert what happened and in which order, not how long it took: give the code its clock or its deadline, and look at which came first. A time that is itself the subject is measured in a measuring file (`apps/web/e2e/measuring-files.json`) or by a budget command',
  },
  roles: {
    of: 'roles',
    counted: true,
    decision: 'D-538',
    rule: roleChecks,
    what: 'This compares a workspace role by its name',
    remedy:
      'Ask what the person may do: a permission of the core or the module by `holds()` (`platform/module-kit/permissions.ts`), or the function that already answers it. A question nobody answers yet gets its function there',
  },
  transactions: {
    of: 'doors',
    counted: true,
    decision: 'D-538',
    rule: doorTransactions,
    what: 'This opens a transaction in a door',
    remedy:
      'Hand the service the database and let it open the transaction (`atomicallyIn`, `atomicallyAs`), which joins a caller’s. A door validates, calls one service and answers',
  },
  publishes: {
    of: 'doors',
    counted: true,
    decision: 'D-538',
    rule: doorPublishes,
    what: 'This publishes from a door',
    remedy:
      'Hand the service the bus and let it publish after its own commit (`publishAfterCommit`), so that every door that calls it tells the same people',
  },
  queries: {
    of: 'doors',
    counted: true,
    decision: 'D-538',
    rule: doorQueries,
    what: 'This queries the database from a door',
    remedy: 'Move the query to the module that owns the table, and call it from here',
  },
  uncontracted: {
    of: 'contracts',
    counted: true,
    decision: 'D-538',
    rule: leftOutRoutes,
    what: 'This route’s answer is checked against no contract',
    remedy:
      'Give the new route its entry in `ENDPOINTS` (`packages/types/src/endpoints.ts`) and its step in `endpoints.integration.test.ts`, and take it off here',
  },
};

/** The measures' names, in the order the list writes them. */
export const MEASURE_NAMES = Object.keys(MEASURES);

/** The steps a count of lines is rounded up to: the largest that is at most a twentieth of it. Each divides the next. */
const STEPS = [100, 50, 25, 10, 5];

/** The ceiling of a size over its limit. Nothing but lines has room: one more of any other is a decision more. */
export const ceilingOf = (name, size) => {
  if (name !== 'lines' && name !== 'functions') return size;
  const step = STEPS.find((each) => each * 20 <= size) ?? 1;
  return Math.ceil(size / step) * step;
};

export const readList = () => readJson(LIST);

/** What a file may have over each limit, largest first; a file whose length is exempt may have any. */
export const allowanceOf = (list, path) => ({
  ...list.ceilings[path],
  ...(Object.hasOwn(list.exemptFromLines, path) ? { lines: [Infinity] } : {}),
});

/** Whether every size, largest against largest, is within its ceiling: no more of them, and none larger. */
export const fits = (sizes = [], ceilings = []) =>
  sizes.every((size, at) => size <= (ceilings[at] ?? 0));

/** The sites found, with the numbers the list would hold for them: each one's size, largest first, or how many there are. */
const readingOf = (name, limit, over) => {
  if (!MEASURES[name].counted) return { over, sizes: over.map(({ value }) => value) };
  return { over, sizes: over.length > limit ? [over.length] : [] };
};

/** A rule that reports nothing itself: it hands what a file of its kind has over the limits to `done`. */
export const measuring = (of, limits, done) => ({
  meta: { type: 'problem', schema: [] },
  create(context) {
    const found = {};
    const handlers = {};
    const listen = (listeners) => {
      for (const [event, listener] of Object.entries(listeners))
        (handlers[event] ??= []).push(listener);
    };
    for (const [name, measure] of Object.entries(MEASURES)) {
      if (measure.of !== of) continue;
      const over = (found[name] = []);
      const read = measure.counted ? () => ({ value: 1, what: measure.what }) : measure.read;
      const report = ({ node, loc, data }) => over.push({ ...read(data), loc: loc ?? node.loc });
      listen(
        measure.rule.create(
          Object.create(context, {
            options: { value: [{ ...measure.options, max: limits[name] }] },
            report: { value: report },
          }),
        ),
      );
    }
    listen({
      'Program:exit': () => {
        for (const over of Object.values(found)) over.sort((a, b) => b.value - a.value);
        done(
          context,
          Object.fromEntries(
            Object.entries(found).map(([name, over]) => [
              name,
              readingOf(name, limits[name], over),
            ]),
          ),
        );
      },
    });
    return Object.fromEntries(
      Object.entries(handlers).map(([event, listeners]) => [
        event,
        (...args) => listeners.forEach((listener) => listener(...args)),
      ]),
    );
  },
});

const NO_NEW_ENTRY = `${LIST} takes no new entry; a file that moved brings its own, under its new path.`;

/** How many lines a message names; a file with more says how many there are. */
const LINES_NAMED = 20;

const linesOf = (over) =>
  over.length > LINES_NAMED ? '' : `, on lines ${over.map(({ loc }) => loc.start.line).join(', ')}`;

/** What is wrong with one count of a file: each site when the list does not name it, or all of them when it has one too many. */
const judgeCount = (name, ceilings, { over, sizes }) => {
  const { what, remedy, decision } = MEASURES[name];
  if (fits(sizes, ceilings)) return [];
  if (ceilings.length === 0)
    return over.map(({ loc }) => ({
      loc,
      message: `${what}. ${remedy}. ${NO_NEW_ENTRY} (${decision})`,
    }));
  return [
    {
      loc: over[0].loc,
      message: `${what}, and so do others of this file: it may have ${ceilings[0]} such places and has ${over.length}${linesOf(over)}. ${remedy}. The number is never raised. (${decision})`,
    },
  ];
};

/** What is wrong with one size of a file: each site over the limit, or the one that grew. */
const judgeSize = (name, limit, ceilings, { over, sizes }) => {
  const { unit, remedy } = MEASURES[name];
  if (ceilings.length === 0)
    return over.map(({ value, what, loc }) => ({
      loc,
      message: `${what} has ${value} ${unit}; the limit is ${limit}. ${remedy}. ${NO_NEW_ENTRY} (D-475)`,
    }));
  if (fits(sizes, ceilings)) return [];
  const grown = over.find(({ value }, at) => value > (ceilings[at] ?? 0));
  return [
    {
      loc: grown.loc,
      message: `${grown.what} has ${grown.value} ${unit}, and this file is at its ceiling: over the limit of ${limit} it may have ${ceilings.join(', ')} and has ${sizes.join(', ')}. ${remedy}, at least as much as this change adds past the ceiling, which is never raised. (D-475)`,
    },
  ];
};

const holding = (of, list, root) =>
  measuring(of, list.limits, (context, found) => {
    const allowance = allowanceOf(list, relative(root, context.filename).split(sep).join('/'));
    for (const [name, reading] of Object.entries(found)) {
      const ceilings = allowance[name] ?? [];
      const problems = MEASURES[name].counted
        ? judgeCount(name, ceilings, reading)
        : judgeSize(name, list.limits[name], ceilings, reading);
      for (const problem of problems) context.report(problem);
    }
  });

/** The lint rule on what ships: a file is within the ceilings the list gives its sizes. */
export const sizeCeiling = (list, root = ROOT) => holding('source', list, root);

/** The lint rule on tests: a file waits on the clock, and bounds a time, no more often than the list says. */
export const clockWait = (list, root = ROOT) => holding('tests', list, root);

/** The lint rules on the API's places (D-538): `of` is `roles`, `doors` or `contracts`. */
export const apiCount = (of, list, root = ROOT) => holding(of, list, root);
