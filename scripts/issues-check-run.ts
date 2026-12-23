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
  stillEmpty,
  withDefaults,
  type Defaults,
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
 * Brings the issue's one note in line with what it lacks and with what it was `given`, now or before; writes only when
 * that changed.
 */
export const keepNote = (
  issue: BoardIssue,
  missing: readonly string[],
  ports: NotePorts,
  given: Defaults = {},
): void => {
  if (issue.state === 'CLOSED') return;
  const note = noteOf(issue.number, ports);
  const defaults = givenLines(issue, { ...givenIn(note?.body ?? ''), ...given });
  const body = noteFor(missing, defaults);
  if (note === undefined) {
    if (missing.length > 0 || defaults.length > 0) ports.add(issue.number, body);
  } else if (note.body !== body) {
    ports.rewrite(note.id, body);
  }
};

export interface DefaultPorts extends NotePorts {
  /** Read again right before the write: whoever filled a field meanwhile has the last word. */
  readonly fresh: (issue: number) => BoardIssue;
  readonly give: (issue: number, defaults: Defaults) => void;
  /** What the issue needs when it is as given here. */
  readonly needs: (issue: BoardIssue) => readonly string[];
}

/**
 * The defaults of every issue that has an empty field, each a repair (`repairs.ts`). The note is written before the
 * fields: a run that stops between the two leaves an issue that is asked about, never a guess nobody was told of.
 */
export const defaultRepairs = (
  issues: readonly BoardIssue[],
  plan: Omit<Plan, 'given'>,
  ports: DefaultPorts,
): (Repair & { readonly issue: number })[] =>
  issues.flatMap((issue) => {
    const given = givenIn(noteOf(issue.number, ports)?.body ?? '');
    const defaults = defaultsFor(issue, { ...plan, given });
    if (Object.keys(defaults).length === 0) return [];
    return [
      {
        issue: issue.number,
        what: `#${String(issue.number)} is given defaults: ${inWords(defaults)}`,
        run: (): void => {
          const now = ports.fresh(issue.number);
          const empty = stillEmpty(now, defaults);
          if (now.state === 'CLOSED' || Object.keys(empty).length === 0) return;
          const after = withDefaults(now, empty);
          keepNote(after, ports.needs(after), ports, empty);
          ports.give(issue.number, empty);
        },
      },
    ];
  });
