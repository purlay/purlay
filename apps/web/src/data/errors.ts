/**
 * What went wrong with a request, in the closed vocabulary the contract defines.
 *
 * The API's `code` is a discriminated union (D-47), so a screen can handle every
 * case it knows and the compiler says when one is added. Two causes are the
 * client's own and have no server code, which is why they are named here and not
 * invented as strings at call sites:
 *
 * - `NETWORK` — no response at all (offline, refused, aborted by the page);
 * - `MALFORMED` — a response that is not what the contract says. A server frame
 *   or body that fails the schema is never trusted partially (D-82).
 */
import type {
  BlockedByOpenItemDetails,
  BlockingLeadRequiredDetails,
  ErrorCode,
  ItemRemindersLimitDetails,
  LinkCycleDetails,
  LinkExistsDetails,
  WipLimitReachedDetails,
} from '@purlay/types';

export type ApiErrorCode = ErrorCode | 'NETWORK' | 'MALFORMED';

export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  /** The field messages of a `VALIDATION_FAILED`, keyed by field; empty for every other code. */
  readonly fields: Readonly<Record<string, string>>;
  /** The workspaces a refused erasure names, to hand over first (`LAST_OWNER`, D-139 §6); else none. */
  readonly workspaceIds: readonly string[];
  /** The room a workspace still has when a file did not fit (`STORAGE_QUOTA_EXCEEDED`, D-159); else null. */
  readonly remainingBytes: number | null;
  /** Canonical member workspace named by a policy refusal; absent for unscoped errors. */
  readonly workspaceId: string | null;
  /**
   * What `PASSWORD_REJECTED` says is wrong with a chosen password (`PasswordProblem`, D-363 §6), or why a `FORBIDDEN`
   * (`AdministratorRoleDetails`, D-278) or a `VALIDATION_FAILED` (`GitHubLinkRefusal`, D-246) that says it refused; else null.
   */
  readonly reason: string | null;
  /** `Retry-After` in seconds on a refusal that carried one (a `429`); else null. */
  readonly retryAfter: number | null;
  /** How many items under a parent are open when its finish was refused (`STAGE_HAS_OPEN_ITEMS`, D-366); else null. */
  readonly openItems: number | null;
  /**
   * The `x-request-id` the server answered with, which names the request in its log: what a person quotes when they report the
   * failure (design §6.34). Null where no answer carried one (the network's failures).
   */
  readonly requestId: string | null;
  /**
   * Which change a block's say refused and whether only an owner or an admin can make it (`BLOCKING_LEAD_REQUIRED`, D-378); else
   * null.
   */
  readonly blockingLead: BlockingLeadRequiredDetails | null;
  /** What holds a refused finish back and whether the caller may finish it anyway (`BLOCKED_BY_OPEN_ITEM`, D-378); else null. */
  readonly blocked: BlockedByOpenItemDetails | null;
  /** The loop a refused link would close, from its target round to its source (`LINK_CYCLE`); else null. */
  readonly cycle: LinkCycleDetails['path'] | null;
  /** The link two items already have (`LINK_EXISTS`); else null. */
  readonly existingLink: LinkExistsDetails['link'] | null;
  /** The status a refused write would have filled past its hard limit, the limit and its count (`WIP_LIMIT_REACHED`, D-396); else null. */
  readonly wipLimit: WipLimitReachedDetails | null;
  /** The word of the workspace's list that a refused write held (`FORBIDDEN_WORD`, D-480); else null. */
  readonly forbiddenWord: string | null;
  /** Which limit on the person's own reminders is reached (`ITEM_REMINDERS_LIMIT`, D-522); else null. */
  readonly reminderLimit: ItemRemindersLimitDetails['scope'] | null;

  constructor(
    status: number,
    code: ApiErrorCode,
    message: string,
    fields: Readonly<Record<string, string>> = {},
    cause?: unknown,
    workspaceIds: readonly string[] = [],
    remainingBytes: number | null = null,
    workspaceId: string | null = null,
    reason: string | null = null,
    retryAfter: number | null = null,
    openItems: number | null = null,
    requestId: string | null = null,
    blockingLead: BlockingLeadRequiredDetails | null = null,
    blocked: BlockedByOpenItemDetails | null = null,
    cycle: LinkCycleDetails['path'] | null = null,
    existingLink: LinkExistsDetails['link'] | null = null,
    wipLimit: WipLimitReachedDetails | null = null,
    forbiddenWord: string | null = null,
    reminderLimit: ItemRemindersLimitDetails['scope'] | null = null,
  ) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.workspaceIds = workspaceIds;
    this.remainingBytes = remainingBytes;
    this.workspaceId = workspaceId;
    this.reason = reason;
    this.retryAfter = retryAfter;
    this.requestId = requestId;
    this.openItems = openItems;
    this.blockingLead = blockingLead;
    this.blocked = blocked;
    this.cycle = cycle;
    this.existingLink = existingLink;
    this.wipLimit = wipLimit;
    this.forbiddenWord = forbiddenWord;
    this.reminderLimit = reminderLimit;
  }
}

/** Narrowing for a caught value: a `catch` clause is `unknown`. */
export const isApiError = (value: unknown): value is ApiError => value instanceof ApiError;

/** This producer's account lifetime changed before enqueue; no request was made. */
export const accountChanged = (): ApiError =>
  new ApiError(401, 'UNAUTHENTICATED', 'The account changed before this action could be queued.');

/** These failures do not establish whether a mutation committed; a fresh read must reconcile it. */
export const isUnconfirmedMutation = (failure: unknown): boolean =>
  !isApiError(failure) ||
  ['NETWORK', 'MALFORMED', 'INTERNAL', 'DATABASE_UNAVAILABLE', 'REQUEST_TIMEOUT'].includes(
    failure.code,
  );

/** True for a failure the person can do nothing about and a retry may fix. */
export const isTransient = (error: unknown): boolean =>
  isApiError(error) &&
  (error.code === 'NETWORK' ||
    error.code === 'DATABASE_UNAVAILABLE' ||
    error.code === 'RATE_LIMITED' ||
    error.code === 'INTERNAL');

/**
 * A refusal in the shape of the sign-in library's own routes (`{ code, message, reason? }`, no
 * `error` envelope), which the password sign-in and change-password answer with (`API.md`). Its `code`
 * is the library's, read by the two screens that call those routes and by nothing else; `retryAfter`
 * is the wait in seconds on a 429, `Retry-After` or the library's own `X-Retry-After`.
 */
export class LibraryFailure extends Error {
  readonly status: number;
  /** The library's code, or `NETWORK` / `MALFORMED` where there was no readable answer. */
  readonly code: string;
  /** What `PASSWORD_TOO_WEAK` says is wrong with a password (`PasswordProblem`); else null. */
  readonly reason: string | null;
  readonly retryAfter: number | null;

  constructor(
    status: number,
    code: string,
    reason: string | null = null,
    retryAfter: number | null = null,
  ) {
    super(`${String(status)} ${code}`);
    this.name = 'LibraryFailure';
    this.status = status;
    this.code = code;
    this.reason = reason;
    this.retryAfter = retryAfter;
  }
}

export const isLibraryFailure = (value: unknown): value is LibraryFailure =>
  value instanceof LibraryFailure;
