/**
 * What becomes of a version's milestone once the version is out (D-474), over ports so it can be tested without
 * GitHub. `release-milestone.ts` wires the real ones.
 */
import { versionAfter } from './board-rules';
import type { Note, NotePorts } from './issues-check-run';

export interface Milestone {
  readonly number: number;
  readonly title: string;
  readonly openIssues: number;
  readonly closed: boolean;
}

interface Finished {
  readonly close: readonly Milestone[];
  /** Their version is out while work planned for it is still open. */
  readonly unfinished: readonly Milestone[];
}

/**
 * Every milestone named as a release that is out, not only the last one's, and the closed ones too: what a run could
 * not finish, and an issue put in a version or opened again there after its release, is met by the next look, with
 * nobody to remember it.
 */
export const finishedBy = (
  released: readonly string[],
  milestones: readonly Milestone[],
): Finished => {
  const out = milestones.filter(({ title }) => released.includes(title));
  return {
    close: out.filter(({ closed, openIssues }) => !closed && openIssues === 0),
    unfinished: out.filter(({ openIssues }) => openIssues > 0),
  };
};

export interface MilestoneIssue {
  readonly number: number;
  readonly title: string;
  readonly open: boolean;
}

export interface HandoverPorts extends NotePorts {
  /** The milestone's issues, open and closed; no pull request. */
  readonly issuesIn: (milestone: number) => readonly MilestoneIssue[];
  /** Read again right before the move: the milestone an open issue is in now, null for a closed one. */
  readonly milestoneOf: (issue: number) => number | null;
  readonly move: (issue: number, milestone: number) => void;
}

/** What tells the comment from our others. It starts the comment, so a quote of it does not match. */
export const HANDOVER_MARK = '<!-- release:milestone -->';

/** The comment's body: every issue it named before, and the ones that go now. With neither, that none went. */
const handoverNote = (
  before: Note | undefined,
  from: string,
  to: string,
  issues: readonly number[],
): string => {
  const lines = new Map(
    [...(before?.body ?? '').matchAll(/^- #(\d+) → .+$/gm)].map(([line, number]) => [
      Number(number),
      line,
    ]),
  );
  for (const issue of issues) lines.set(issue, `- #${String(issue)} → ${to}`);
  if (lines.size === 0)
    return `${HANDOVER_MARK}\n${from} is out. Issues were still open in it, and none of them went to ${to}: each was moved or closed by hand first.`;
  return [
    HANDOVER_MARK,
    `${from} is out, and these issues were still open in it. Each is planned for a later version now:`,
    '',
    ...lines.values(),
    '',
    'One that belongs in another version can be moved there: a milestone set by hand is left alone.',
  ].join('\n');
};

/**
 * Moves the open issues of a released version to the next one that is no patch, one somebody works on too. All are
 * named first, in one comment on the release's own issue, so none moves unsaid; a run that stops half way is
 * completed by the next. One that did not go after all is taken out of the comment at the end.
 *
 * How many may move is what GitHub itself counts in the milestone, and not a fixed number: a version can leave
 * forty issues behind, and a list that says otherwise was read in part. `to` is undefined when nothing could be done.
 */
export const handOver = (
  from: Milestone,
  later: readonly Milestone[],
  ports: HandoverPorts,
): { readonly to: string | undefined; readonly moved: readonly number[] } => {
  const listed = ports.issuesIn(from.number);
  const open = listed.filter((issue) => issue.open).map(({ number }) => number);
  // A release prepared twice has two; the later one is the one that came out.
  const release = listed
    .filter((issue) => !issue.open && issue.title === `Release ${from.title}`)
    .sort((a, b) => b.number - a.number)
    .at(0);
  const next = versionAfter(
    from.title,
    later.map(({ title }) => title),
  );
  const to = later.find(({ title }) => title === next);
  if (to === undefined || release === undefined) return { to: undefined, moved: [] };
  if (open.length !== from.openIssues) {
    throw new Error(
      `${from.title} has ${String(from.openIssues)} open issue(s) and ${String(open.length)} could be read: nothing is moved`,
    );
  }

  const written = (): Note | undefined =>
    ports.comments(release.number).find((comment) => comment.body.startsWith(HANDOVER_MARK));
  const note = written();
  const body = handoverNote(note, from.title, to.title, open);
  if (note === undefined) ports.add(release.number, body);
  else if (note.body !== body) ports.rewrite(note.id, body);

  // Somebody may have moved or closed one since the list was read; theirs is the later word.
  const moved = open.filter((issue) => {
    if (ports.milestoneOf(issue) !== from.number) return false;
    ports.move(issue, to.number);
    return true;
  });
  // Looked up again, because a comment just added is known by its id only now.
  const said = moved.length === open.length ? undefined : written();
  if (said !== undefined) ports.rewrite(said.id, handoverNote(note, from.title, to.title, moved));
  return { to: to.title, moved };
};
