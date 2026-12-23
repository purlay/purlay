/**
 * Taking an issue, and giving it back, over ports so the rules can be tested
 * without GitHub. `claim.ts` wires the real ones.
 *
 * GitHub has no compare-and-set on assignees, so two people claiming in the same
 * second can both be assigned. The claim therefore reads the issue again after
 * assigning and backs off if anyone else is there; both may back off, and then
 * one claims again. It never reports a claim it cannot see.
 */
import { claimRefusal, sameAreaInProgress, type BoardIssue } from './board-rules';
import { AREA_LABELS } from './issue-labels';

export interface ClaimPorts {
  readonly me: string;
  readonly all: () => ReadonlyMap<number, BoardIssue>;
  /** A fresh read of one issue. */
  readonly one: (number: number) => BoardIssue;
  readonly assign: (number: number, user: string) => void;
  readonly unassign: (number: number, user: string) => void;
}

export type ClaimResult =
  | { readonly ok: true; readonly notices: string[] }
  | { readonly ok: false; readonly reason: string };

const SLUG_MAX = 40;

const fail = (reason: string): ClaimResult => ({ ok: false, reason });

export const claim = (number: number, ports: ClaimPorts): ClaimResult => {
  const world = ports.all();
  // Read after the list, so what it waits on and who holds it are as of now.
  const issue = ports.one(number);
  const refusal = claimRefusal(issue, world, ports.me);
  if (refusal) return fail(refusal.reason);

  const notices = sameAreaInProgress(issue, world).map(
    (other) =>
      `#${String(other.number)} is under way in the same area (${other.assignees.map((a) => `@${a}`).join(' ')})`,
  );
  if (issue.assignees.includes(ports.me)) return { ok: true, notices };

  ports.assign(number, ports.me);
  // GitHub lists assignees in no order we can rely on, so nobody "wins" by being first:
  // if anyone but me is there, I step back, and the other may do the same. Claiming again is cheap.
  const { assignees } = ports.one(number);
  const others = assignees.filter((login) => login !== ports.me);
  if (others.length > 0) {
    ports.unassign(number, ports.me);
    return fail(
      `#${String(number)} was taken at the same moment by ${others.map((o) => `@${o}`).join(' ')}`,
    );
  }
  if (!assignees.includes(ports.me))
    return fail(`the assignment of #${String(number)} did not take`);
  return { ok: true, notices };
};

export const release = (number: number, ports: ClaimPorts): ClaimResult => {
  const { assignees } = ports.one(number);
  if (assignees.includes(ports.me)) {
    ports.unassign(number, ports.me);
    return { ok: true, notices: [] };
  }
  if (assignees.length === 0) return fail(`#${String(number)} is not held by anyone`);
  return fail(
    `#${String(number)} is held by ${assignees.map((a) => `@${a}`).join(' ')}, not by you`,
  );
};

const slugOf = (title: string): string =>
  title
    .replace(/#\d+/g, '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, SLUG_MAX)
    .replace(/-+$/, '');

const branchPrefix = (issue: BoardIssue): string => {
  if (issue.type === 'Bug') return 'fix';
  if (issue.type === 'Feature') return 'feat';
  if (issue.labels.some((label) => AREA_LABELS.includes(label))) return 'feat';
  if (issue.labels.includes('docs')) return 'docs';
  if (issue.labels.some((label) => ['infra', 'ci'].includes(label))) return 'chore';
  return 'feat';
};

/** `feat/…`, `fix/…`, `docs/…` or `chore/…`, in the vocabulary of `check:branch` (no issue number). */
export const branchHint = (issue: BoardIssue): string =>
  `${branchPrefix(issue)}/${slugOf(issue.title)}`;
