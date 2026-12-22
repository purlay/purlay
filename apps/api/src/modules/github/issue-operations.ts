/**
 * The rules of opening a GitHub issue as a write that can be recovered (D-246 §4), for any module that opens one (D-454 §3):
 * chat for a thread, Projects for an idea's work. Each module keeps the record in its own tables and says how to read and
 * write it through an `IssueOperationStore`; this file names no module's table.
 *
 * - **One request, one issue.** A module claims its operation — keyed by workspace, actor and the client's request id —
 *   before GitHub is asked, so a double click, a retry and a second tab are one. Only the request that claimed it posts
 *   (`post`).
 * - **A lost answer is found, never repeated.** GitHub not answering leaves the operation `unknown`. Asked again, an
 *   operation is answered as it stands (`answered`): a `pending` one claimed two minutes ago or less is still being made;
 *   an older one, or an `unknown` one, is looked for through GitHub's reads — as the installation, which survives the
 *   person — for the issue whose body ends in the marker. After fifteen minutes of reads that never show it, or twenty
 *   looks, it is refused as not created.
 * - **Nothing here sleeps or retries.** A limit is the caller's to wait out, as `Retry-After` says.
 */
import { createHash } from 'node:crypto';
import type { GitHubIssueRefusal } from '@purlay/types';
import { GitHubUnavailable, type IssueOnGitHub } from '../../platform/github-app-api';
import { installationOf, installationTokenOf, translated, type Person } from './access';
import type { GitHubAppDependencies } from './app';

/** An operation claimed and never answered this long ago is taken as not answered. */
const PENDING_STALE_MS = 2 * 60_000;
/** After this long of GitHub's reads never showing an issue, it was not made. */
const RECONCILE_GIVE_UP_MS = 15 * 60_000;
/** Looks at GitHub for one operation, as each module's `attempts` check holds. */
const RECONCILE_ATTEMPTS_MAX = 20;

/** The reasons an operation is refused, as the contract names them. */
const REFUSALS: ReadonlySet<string> = new Set<GitHubIssueRefusal>([
  'no-access',
  'issues-disabled',
  'invalid',
  'not-created',
]);

/** What every module's operation row holds that these rules read. */
export interface IssueOperation {
  readonly id: string;
  readonly workspace_id: string;
  readonly repository_full_name: string;
  readonly marker: string;
  readonly status: string;
  readonly reason: string | null;
  readonly attempts: number;
  readonly created_at: Date;
  readonly updated_at: Date;
}

/** An operation's end short of an issue: not known yet (with its looks so far), or refused. */
export type IssueOperationEnd =
  | { readonly status: 'unknown'; readonly attempts?: number }
  | { readonly status: 'refused'; readonly reason: GitHubIssueRefusal };

/** What became of a request to open an issue, with the module's own `created` answer. */
export type IssueOutcome<Created> =
  | Created
  | { readonly status: 'pending' }
  | { readonly status: 'unknown' }
  | { readonly status: 'refused'; readonly reason: GitHubIssueRefusal };

/** How a module keeps its operations: each method one statement or one transaction on its own tables. */
export interface IssueOperationStore<Operation extends IssueOperation, Created> {
  /** Writes an operation's end, from `endedRow`, in a statement of its own: it stands whatever is answered. */
  readonly settle: (operation: Operation, end: IssueOperationEnd) => Promise<void>;
  /** Gives a claim back: nothing was made, so the same request may be made again. */
  readonly drop: (operation: Operation) => Promise<void>;
  /** The issue exists: the operation `created` and the subject linked, all or none, answered as the module says it. */
  readonly finish: (operation: Operation, issue: IssueOnGitHub) => Promise<Created>;
  /** An operation already `created`, answered from the link it made. */
  readonly created: (operation: Operation) => Promise<Created>;
}

/** The core's dependencies for these rules: the App's connection, over whichever module's database the store writes. */
type IssueOperationDependencies = GitHubAppDependencies;

/** An issue as GitHub answers it, which a store's `finish` links. */
export type { IssueOnGitHub };

/** What was asked, never the words: the SHA-256 of the parts a module says make one request. */
export const contentDigest = (parts: readonly unknown[]): string =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex');

/** The body as sent: the words, then the marker on its own, or the marker alone for no words. */
export const markedBody = (body: string, marker: string): string =>
  body === '' ? marker : `${body}\n\n${marker}`;

/** The columns an operation's end writes, at `now`. */
export const endedRow = (
  end: IssueOperationEnd,
  now: Date,
): {
  readonly status: IssueOperationEnd['status'];
  readonly reason: GitHubIssueRefusal | null;
  readonly attempts?: number;
  readonly updated_at: Date;
} => ({
  status: end.status,
  reason: end.status === 'refused' ? end.reason : null,
  ...(end.status === 'unknown' && end.attempts !== undefined ? { attempts: end.attempts } : {}),
  updated_at: now,
});

/** A refused operation's answer, from the reason it holds. */
const refusedOutcome = (
  reason: string | null,
): { readonly status: 'refused'; readonly reason: GitHubIssueRefusal } => {
  if (reason === null || !REFUSALS.has(reason)) {
    throw new Error('a refused operation holds a reason the contract does not name');
  }
  return { status: 'refused', reason: reason as GitHubIssueRefusal };
};

/** GitHub's reads, as the installation: the issue that ends in the operation's marker, if there is one. */
const sighted = async (
  dependencies: IssueOperationDependencies,
  operation: IssueOperation,
): Promise<IssueOnGitHub | undefined> => {
  const installation = await installationOf(dependencies.database, operation.workspace_id);
  const token = await installationTokenOf(dependencies, installation.installationId);
  // From a minute before the operation was claimed, a clock's slack, to now.
  const since = new Date(new Date(operation.created_at).getTime() - 60_000);
  const issues = await dependencies.api.issuesSince(token, operation.repository_full_name, since);
  return issues.find((issue) => issue.body.trimEnd().endsWith(operation.marker));
};

/**
 * What became of an undecided operation, found by GitHub's reads and never by posting again: the issue (created), nothing
 * yet (still unknown), or — past fifteen minutes or twenty looks — nothing ever (refused as not created).
 */
const reconcile = async <Operation extends IssueOperation, Created>(
  dependencies: IssueOperationDependencies,
  store: IssueOperationStore<Operation, Created>,
  callerId: string,
  operation: Operation,
): Promise<IssueOutcome<Created>> => {
  let issue: IssueOnGitHub | undefined;
  try {
    issue = await sighted(dependencies, operation);
  } catch (error) {
    // Not heard from GitHub: still not known, and not a look at it.
    if (error instanceof GitHubUnavailable) return { status: 'unknown' };
    throw await translated(dependencies, callerId, error);
  }
  if (issue !== undefined) return await store.finish(operation, issue);
  const attempts = operation.attempts + 1;
  const late =
    dependencies.clock.now().getTime() - new Date(operation.created_at).getTime() >=
    RECONCILE_GIVE_UP_MS;
  if (late || attempts >= RECONCILE_ATTEMPTS_MAX) {
    await store.settle(operation, { status: 'refused', reason: 'not-created' });
    return { status: 'refused', reason: 'not-created' };
  }
  await store.settle(operation, { status: 'unknown', attempts });
  return { status: 'unknown' };
};

/**
 * An operation already claimed, answered as it stands; never asks whether the caller may write to GitHub. Whether the
 * request is the same one (its digest, its subject) is the module's to say first.
 */
export const answered = async <Operation extends IssueOperation, Created>(
  dependencies: IssueOperationDependencies,
  store: IssueOperationStore<Operation, Created>,
  callerId: string,
  operation: Operation,
): Promise<IssueOutcome<Created>> => {
  if (operation.status === 'refused') return refusedOutcome(operation.reason);
  if (operation.status === 'created') return await store.created(operation);
  const stale =
    dependencies.clock.now().getTime() - new Date(operation.updated_at).getTime() >=
    PENDING_STALE_MS;
  if (operation.status === 'pending' && !stale) return { status: 'pending' };
  return await reconcile(dependencies, store, callerId, operation);
};

/**
 * Posts the issue of an operation this request claimed, as the person: made (finished), refused by GitHub (settled),
 * not answered (`unknown`, found later by its marker, never posted again), or anything else (the claim given back, and
 * said as the caller's own error).
 */
export const post = async <Operation extends IssueOperation, Created>(
  dependencies: IssueOperationDependencies,
  store: IssueOperationStore<Operation, Created>,
  callerId: string,
  person: Person,
  operation: Operation,
  issue: { readonly title: string; readonly body: string },
): Promise<IssueOutcome<Created>> => {
  let made: Awaited<ReturnType<IssueOperationDependencies['api']['createIssue']>>;
  try {
    made = await dependencies.api.createIssue(person.token, operation.repository_full_name, issue);
  } catch (error) {
    if (error instanceof GitHubUnavailable) {
      // Whether it was made is not known: never posted again, found by its marker.
      await store.settle(operation, { status: 'unknown', attempts: 0 });
      return { status: 'unknown' };
    }
    // Nothing was made, or the person's access is gone: the claim is given back so a retry may be made.
    await store.drop(operation);
    throw await translated(dependencies, callerId, error);
  }
  if ('refused' in made) {
    await store.settle(operation, { status: 'refused', reason: made.refused });
    return { status: 'refused', reason: made.refused };
  }
  return await store.finish(operation, made);
};
