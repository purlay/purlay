/**
 * The one comment that says what an open issue still lacks (`board-rules.ts` decides what), over ports so it
 * can be tested without GitHub. `issues-check.ts` wires the real ones.
 *
 * Whoever opens an issue may not be able to set its fields or its labels, so the comment is for a
 * maintainer and says that. There is one an issue, rewritten as things change: an edit notifies nobody.
 */
import type { BoardIssue } from './board-rules';
import {
  defaultsFor,
  givenIn,
  givenLines,
  inWords,
  withDefaults,
  type Defaults,
  type Field,
  type Plan,
} from './issue-defaults';
import { ISSUE_LABELS } from './issue-labels';
import type { Repair } from './repairs';

export interface Note {
  readonly id: string;
  readonly body: string;
}

export interface NotePorts {
  /** The issue's comments that the workflow wrote, never a person's: anybody can write the mark. */
  readonly comments: (issue: number) => readonly Note[];
  readonly add: (issue: number, body: string) => void;
  readonly rewrite: (id: string, body: string) => void;
}

/** What tells the note from our other comments. It starts the comment, so a quote of it does not match. */
export const NOTE_MARK = '<!-- issues:check -->';

const noteFor = (missing: readonly string[], defaults: readonly string[]): string =>
  missing.length === 0
    ? [
        NOTE_MARK,
        'Nothing is missing here any more: the issue has its type, its priority, its effort, its milestone and its labels.',
        ...defaults,
      ].join('\n')
    : [
        NOTE_MARK,
        'For a maintainer: this issue still needs',
        '',
        ...missing.map((what) => `- ${what}`),
        '',
        `Labels are one word, from: ${ISSUE_LABELS.join(', ')}.`,
        'How much work each effort is: CONTRIBUTING.md §7.',
        '',
        'Whoever opened the issue has nothing to do. This comment is kept up to date.',
        ...defaults,
      ].join('\n');

const noteOf = (issue: number, ports: Pick<NotePorts, 'comments'>): Note | undefined =>
  ports.comments(issue).find(({ body }) => body.startsWith(NOTE_MARK));

/**
 * What would bring the issue's one note in line with what it lacks and with what it was `given`, now or before: undefined
 * when it is already.
 */
const noteChange = (
  issue: BoardIssue,
  missing: readonly string[],
  ports: NotePorts,
  given: Defaults = {},
): (() => void) | undefined => {
  if (issue.state === 'CLOSED') return undefined;
  const note = noteOf(issue.number, ports);
  const defaults = givenLines(issue, { ...givenIn(note?.body ?? ''), ...given });
  const body = noteFor(missing, defaults);
  if (note === undefined) {
    return missing.length > 0 || defaults.length > 0
      ? (): void => {
          ports.add(issue.number, body);
        }
      : undefined;
  }
  return note.body === body
    ? undefined
    : (): void => {
        ports.rewrite(note.id, body);
      };
};

/** The note of every issue whose note is out of date, each a repair (`repairs.ts`). */
export const noteRepairs = (
  issues: readonly BoardIssue[],
  ports: NotePorts & Pick<DefaultPorts, 'needs'>,
): Repair[] =>
  issues.flatMap((issue) => {
    const write = noteChange(issue, ports.needs(issue), ports);
    return write === undefined
      ? []
      : [
          {
            what: `#${String(issue.number)}: its note says what it lacks now`,
            run: (): boolean => {
              write();
              return true;
            },
          },
        ];
  });

export interface DefaultPorts extends NotePorts {
  /** Read again right before the write: whoever filled a field meanwhile has the last word. */
  readonly fresh: (issue: number) => BoardIssue;
  /** The fields that have or had a value, by GitHub's history of the issue. */
  readonly everSet: (issue: number) => readonly Field[];
  readonly give: (issue: number, defaults: Defaults) => void;
  /** What the issue needs when it is as given here. */
  readonly needs: (issue: BoardIssue) => readonly string[];
}

/**
 * The defaults of every issue with a field that never had a value, each a repair (`repairs.ts`). The note is written before
 * the fields: a run that stops between the two leaves a note that calls nothing a default that is none, and the next run
 * gives what is still to be given.
 */
export const defaultRepairs = (
  issues: readonly BoardIssue[],
  plan: Omit<Plan, 'everSet'>,
  ports: DefaultPorts,
): (Repair & { readonly issue: number })[] => {
  const wanted = (issue: BoardIssue): Defaults => {
    // The history is a request of its own: asked only of an issue that would be given something.
    const guessed = defaultsFor(issue, { ...plan, everSet: [] });
    return Object.keys(guessed).length === 0
      ? guessed
      : defaultsFor(issue, { ...plan, everSet: ports.everSet(issue.number) });
  };
  return issues.flatMap((issue) => {
    const defaults = wanted(issue);
    if (Object.keys(defaults).length === 0) return [];
    return [
      {
        issue: issue.number,
        what: `#${String(issue.number)} is given defaults: ${inWords(defaults)}`,
        run: (): boolean => {
          const now = ports.fresh(issue.number);
          const still = now.state === 'CLOSED' ? {} : wanted(now);
          if (Object.keys(still).length === 0) return false;
          const after = withDefaults(now, still);
          noteChange(after, ports.needs(after), ports, still)?.();
          ports.give(issue.number, still);
          return true;
        },
      },
    ];
  });
};
