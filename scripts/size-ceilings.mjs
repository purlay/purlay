/**
 * How large a source file or function may be, and what is over it today, frozen (D-475).
 *
 * `size-ceilings.json` holds the limits and, for each file over one, a ceiling for each of its sizes: the size rounded up
 * to its step, so that a small fix fits. The lint rule made here holds every file to that: over a limit with no ceiling, or
 * over its ceiling, is refused, and so is a ceiling a step or more above what the file has become. That a ceiling was not
 * raised is judged against the base commit, by `size-ratchet.ts`.
 *
 * ESLint's own four rules do the counting. They run inside this one, given the limits, and their reports are read as
 * measurements: a second counter would drift from the one everybody knows.
 */
import { readFileSync } from 'node:fs';
import { relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { builtinRules } from 'eslint/use-at-your-own-risk';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** The list's path, as messages and git name it. */
export const LIST = 'scripts/size-ceilings.json';

const MEASURES = {
  lines: {
    rule: 'max-lines',
    options: { skipBlankLines: true, skipComments: true },
    read: ({ actual }) => ({ value: actual, what: 'This file' }),
    unit: 'lines of code',
    remedy: 'Move one of its responsibilities to a file of its own',
  },
  functions: {
    rule: 'max-lines-per-function',
    options: { skipBlankLines: true, skipComments: true, IIFEs: true },
    read: ({ lineCount, name }) => ({ value: lineCount, what: name }),
    unit: 'lines of code in a function',
    remedy: 'Extract a hook, a component or a helper that has a name of its own',
  },
  complexity: {
    rule: 'complexity',
    options: { variant: 'modified' },
    read: ({ complexity, name }) => ({ value: complexity, what: name }),
    unit: 'branches in a function',
    remedy: 'Extract a decision into a function, or turn a chain of cases into a table',
  },
  depth: {
    rule: 'max-depth',
    options: {},
    read: ({ depth }) => ({ value: depth, what: 'This block' }),
    unit: 'levels of nesting',
    remedy: 'Return early, or extract the inner block',
  },
};

/** The measures' names, in the order the list writes them. */
export const MEASURE_NAMES = Object.keys(MEASURES);

/** The steps a count of lines is rounded up to: the largest that is at most a twentieth of it. Each divides the next. */
const STEPS = [100, 50, 25, 10, 5];

/** The ceiling of a size over its limit. A complexity and a nesting have no room: one more of either is a decision more. */
export const ceilingOf = (name, size) => {
  if (name !== 'lines' && name !== 'functions') return size;
  const step = STEPS.find((each) => each * 20 <= size) ?? 1;
  return Math.ceil(size / step) * step;
};

export const readList = () =>
  JSON.parse(readFileSync(new URL(`../${LIST}`, import.meta.url), 'utf8'));

/** What a file may have over each limit, largest first; a file whose length is exempt may have any. */
export const allowanceOf = (list, path) => ({
  ...list.ceilings[path],
  ...(Object.hasOwn(list.exemptFromLines, path) ? { lines: [Infinity] } : {}),
});

/** Whether every size, largest against largest, is within its ceiling: no more of them, and none larger. */
export const fits = (sizes = [], ceilings = []) =>
  sizes.every((size, at) => size <= (ceilings[at] ?? 0));

/** A rule that reports nothing itself: it hands what is over the limits, largest first, to `done`. */
export const measuring = (limits, done) => ({
  meta: { type: 'problem', schema: [] },
  create(context) {
    const found = {};
    const handlers = {};
    const listen = (listeners) => {
      for (const [event, listener] of Object.entries(listeners))
        (handlers[event] ??= []).push(listener);
    };
    for (const [name, { rule, options, read }] of Object.entries(MEASURES)) {
      const over = (found[name] = []);
      const report = ({ node, loc, data }) => over.push({ ...read(data), loc: loc ?? node.loc });
      listen(
        builtinRules.get(rule).create(
          Object.create(context, {
            options: { value: [{ ...options, max: limits[name] }] },
            report: { value: report },
          }),
        ),
      );
    }
    listen({
      'Program:exit': () => {
        for (const over of Object.values(found)) over.sort((a, b) => b.value - a.value);
        done(context, found);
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

/** What is wrong with one measure of a file: each site over the limit, the one that grew, or a ceiling left too high. */
const judge = (name, limit, ceilings, over) => {
  const { unit, remedy } = MEASURES[name];
  const sizes = over.map(({ value }) => value);
  if (ceilings.length === 0)
    return over.map(({ value, what, loc }) => ({
      loc,
      message: `${what} has ${value} ${unit}; the limit is ${limit}. ${remedy}. ${LIST} takes no new entry; a file that moved brings its own, under its new path. (D-475)`,
    }));
  if (!fits(sizes, ceilings)) {
    const grown = over.find(({ value }, at) => value > (ceilings[at] ?? 0));
    return [
      {
        loc: grown.loc,
        message: `${grown.what} has ${grown.value} ${unit}, and this file is at its ceiling: over the limit of ${limit} it may have ${ceilings.join(', ')} and has ${sizes.join(', ')}. ${remedy}, at least as much as this change adds past the ceiling, which is never raised. (D-475)`,
      },
    ];
  }
  const least = sizes.map((size) => ceilingOf(name, size));
  if (ceilings[0] === Infinity ? sizes.length > 0 : fits(ceilings, least)) return [];
  return [
    {
      loc: { line: 1, column: 0 },
      message: `This file has shrunk past a step of ${LIST} (${unit}: ${sizes.join(', ') || 'none over the limit'}; ceiling: ${ceilings[0] === Infinity ? 'exempt' : ceilings.join(', ')}). Run \`bun run size:lower\` and commit the list, so that it cannot grow back. (D-475)`,
    },
  ];
};

/** The lint rule: a file is within the ceilings the list gives it, and less than a step under each. */
export const sizeCeiling = (list, root = ROOT) =>
  measuring(list.limits, (context, found) => {
    const path = relative(root, context.filename).split(sep).join('/');
    const allowance = allowanceOf(list, path);
    for (const name of MEASURE_NAMES)
      for (const problem of judge(name, list.limits[name], allowance[name] ?? [], found[name]))
        context.report(problem);
  });
