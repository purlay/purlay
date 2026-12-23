/**
 * The one comment that says what an open issue still lacks (`board-rules.ts` decides what), over ports so it
 * can be tested without GitHub. `issues-check.ts` wires the real ones.
 *
 * Whoever opens an issue may not be able to set its fields or its labels, so the comment is for a
 * maintainer and says that. There is one an issue, rewritten as things change: an edit notifies nobody.
 */
import { missingFrom, type BoardIssue } from './board-rules';
import { ISSUE_LABELS } from './issue-labels';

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

const noteFor = (missing: readonly string[]): string =>
  missing.length === 0
    ? `${NOTE_MARK}\nNothing is missing here any more: the issue has its type, its priority, its effort, its milestone and its labels.`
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
      ].join('\n');

/** Brings the issue's one note in line with what it lacks; writes only when that changed. */
export const keepNote = (issue: BoardIssue, ports: NotePorts): void => {
  if (issue.state === 'CLOSED') return;
  const missing = missingFrom(issue);
  const note = ports.comments(issue.number).find(({ body }) => body.startsWith(NOTE_MARK));
  const body = noteFor(missing);
  if (note === undefined) {
    if (missing.length > 0) ports.add(issue.number, body);
  } else if (note.body !== body) {
    ports.rewrite(note.id, body);
  }
};
