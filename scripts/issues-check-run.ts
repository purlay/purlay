/**
 * What an open issue still lacks, and the one comment that says so, over ports so the rules can be
 * tested without GitHub. `issues-check.ts` wires the real ones.
 *
 * Whoever opens an issue may not be able to set its milestone or its labels, so the comment is for a
 * maintainer and says that. There is one an issue, rewritten as things change: an edit notifies nobody.
 */
import { ISSUE_TYPES, type BoardIssue } from './board-rules';
import { EXCLUSIVE_LABEL, ISSUE_LABELS } from './issue-labels';

const MOST_LABELS = 3;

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

export const missingFrom = (issue: BoardIssue): string[] => {
  const known = issue.labels.filter((label) => ISSUE_LABELS.includes(label));
  const unknown = issue.labels.filter(
    (label) => label !== EXCLUSIVE_LABEL && !ISSUE_LABELS.includes(label),
  );
  return [
    ...(issue.type !== null && ISSUE_TYPES.includes(issue.type)
      ? []
      : [`a type (${ISSUE_TYPES.slice(0, -1).join(', ')} or ${ISSUE_TYPES.slice(-1).join('')})`]),
    ...(issue.milestone === null ? ['a milestone'] : []),
    ...(known.length === 0 ? ['a label (one to three)'] : []),
    ...(known.length > MOST_LABELS
      ? [`at most three labels (it has ${String(known.length)})`]
      : []),
    ...(unknown.length === 0
      ? []
      : [`no label outside the set (${unknown.map((label) => `\`${label}\``).join(', ')})`]),
  ];
};

const noteFor = (missing: readonly string[]): string =>
  missing.length === 0
    ? `${NOTE_MARK}\nNothing is missing here any more: the issue has its type, its milestone and its labels.`
    : [
        NOTE_MARK,
        'For a maintainer: this issue still needs',
        '',
        ...missing.map((what) => `- ${what}`),
        '',
        `Labels are one word, from: ${ISSUE_LABELS.join(', ')}.`,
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
