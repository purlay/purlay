/**
 * The error contract.
 *
 * `API.md` §1 enumerated HTTP statuses and left the machine-readable `code` as
 * free text. A free string cannot be handled exhaustively, and adding one breaks
 * nothing — which is how a client silently stops handling a case that now exists.
 * The set is closed here instead. (D-47)
 *
 * A code is added when the endpoint that raises it is built, not before.
 */

import { Type, type Static } from '@sinclair/typebox';
import { Uuid } from './models';

/** Statuses this API is allowed to return. (`API.md` §1) */
export type HttpStatus =
  400 | 401 | 403 | 404 | 409 | 411 | 413 | 415 | 426 | 429 | 500 | 503 | 504;

/**
 * Every failure this API can express.
 *
 * **404, never 403, across a tenant or channel boundary.** A 403 confirms the
 * resource exists, which is itself a disclosure — so a request for something in
 * another workspace, or in a channel the caller cannot see, resolves to the
 * `*_NOT_FOUND` code for that resource. (D-21, D-34)
 */
export const ErrorCode = Type.Union([
  // Validation
  Type.Literal('VALIDATION_FAILED'),
  Type.Literal('INVALID_MESSAGE_ID'),
  /**
   * What was written holds a word the workspace does not allow (D-480): a message sent, edited or scheduled, or a channel's
   * name or topic. `details` says in which field and which word of the list it is. Nothing was written; the same request
   * without the word is accepted. For a scheduled message whose time came, this is its `failureCode`.
   */
  Type.Literal('FORBIDDEN_WORD'),
  /** A request body that is not `application/json`. Refused before it is read. (D-80) */
  Type.Literal('UNSUPPORTED_MEDIA_TYPE'),
  /**
   * An installed client whose contract or version is below what this server still serves, refused at
   * the edge before anything else is looked at (`API.md` §1 `426`, D-186). The body says what to get.
   */
  Type.Literal('CLIENT_TOO_OLD'),
  // Authentication
  /**
   * Every reason a session does not resolve — absent, expired, revoked, or owned
   * by a deleted account — is this one code. There is deliberately no
   * `SESSION_EXPIRED`: telling them apart hands an unauthenticated caller an
   * oracle about accounts it does not own (D-60).
   */
  Type.Literal('UNAUTHENTICATED'),
  /** A webhook delivery whose signature is missing, malformed, or not the feed's secret's (D-134 §4). */
  Type.Literal('WEBHOOK_SIGNATURE_INVALID'),
  // Authorization — only ever for a resource the caller can already see
  Type.Literal('FORBIDDEN'),
  /** The one irreversible act needs a sign-in from the last minutes, not an old session (D-139 §5). */
  Type.Literal('REAUTHENTICATION_REQUIRED'),
  /**
   * The server requires two-step verification of an account that signs in with a password, and the caller's
   * has not turned it on (D-239): nothing but what turning it on needs answers until it has. Not a sign-out —
   * the session stands, and the same session goes on once it is on.
   */
  Type.Literal('TWO_FACTOR_REQUIRED'),
  Type.Literal('WORKSPACE_ACCESS_REQUIRED'),
  Type.Literal('WORKSPACE_SECURITY_CHANGED'),
  Type.Literal('WORKSPACE_SECURITY_NOT_READY'),
  Type.Literal('WORKSPACE_PROVISIONING_CHANGED'),
  Type.Literal('WORKSPACE_PROVISIONING_NOT_READY'),
  Type.Literal('WORKSPACE_MEMBERSHIP_MANAGED'),
  Type.Literal('WORKSPACE_ACCESS_SOURCE_NOT_FOUND'),
  Type.Literal('WORKSPACE_ACCESS_ROLE_NOT_FOUND'),
  Type.Literal('WORKSPACE_ACCESS_GROUP_NOT_FOUND'),
  Type.Literal('WORKSPACE_ACCESS_GRANT_NOT_FOUND'),
  Type.Literal('WORKSPACE_DIRECTORY_NOT_FOUND'),
  Type.Literal('WORKSPACE_DIRECTORY_CHANGED'),
  Type.Literal('WORKSPACE_DIRECTORY_NOT_READY'),
  Type.Literal('WORKSPACE_MFA_NOT_FOUND'),
  Type.Literal('WORKSPACE_MFA_INVALID'),
  Type.Literal('WORKSPACE_MFA_LOCKED'),
  /**
   * Writing in a channel the caller can see and is not in: a public channel they have not joined.
   * Joining it is the way on (D-156). Never for a channel they cannot see — that is its `404`.
   */
  Type.Literal('NOT_A_CHANNEL_MEMBER'),
  /** Writing to somebody the caller blocks: their own act, and lifting it is the way on (D-478). */
  Type.Literal('PERSON_BLOCKED'),
  /**
   * A direct message whose other person cannot read it, whatever the reason: suspended, erased, no longer in the
   * workspace, or not taking messages from the caller. One answer for all of them, and it says no more (D-478).
   */
  Type.Literal('CONVERSATION_UNAVAILABLE'),
  /**
   * A new message in an announcement channel's feed from somebody whose workspace role is `member`: only
   * its owners and admins post there (D-243). A reply in one of its threads is still theirs to write.
   */
  Type.Literal('ONLY_ADMINS_POST'),
  // Absence, and everything a boundary turns into absence
  /** No such route. Distinct from a resource that does not exist, or is not yours. */
  Type.Literal('ROUTE_NOT_FOUND'),
  Type.Literal('WORKSPACE_NOT_FOUND'),
  /**
   * The server's administrator has suspended the workspace (D-569): closed to everybody in it, and told only to them, with
   * the reason (`WorkspaceSuspendedDetails`). A stranger hears `WORKSPACE_NOT_FOUND`, as of any other.
   */
  Type.Literal('WORKSPACE_SUSPENDED'),
  Type.Literal('COMPANY_IDENTITY_NOT_FOUND'),
  Type.Literal('COMPANY_IDENTITY_CHANGED'),
  Type.Literal('COMPANY_IDENTITY_NOT_READY'),
  Type.Literal('COMPANY_IDENTITY_LIMIT'),
  Type.Literal('CHANNEL_NOT_FOUND'),
  /**
   * A message that does not exist, or is in a channel the caller cannot see. One
   * code for both, as the channel's is (D-34): which of the two it was is exactly
   * what the caller must not be able to learn.
   */
  Type.Literal('MESSAGE_NOT_FOUND'),
  Type.Literal('SCHEDULED_MESSAGE_NOT_FOUND'),
  /** No such report, or none the caller may decide on: one about themselves is answered as nothing (D-479). */
  Type.Literal('REPORT_NOT_FOUND'),
  /** Somebody decided on it first, and otherwise. */
  Type.Literal('REPORT_DECIDED'),
  /** The outcome says something was done that is not: the member is still in, or the account not suspended. */
  Type.Literal('REPORT_ACTION_NOT_DONE'),
  Type.Literal('REPORTS_LIMIT'),
  Type.Literal('SCHEDULED_MESSAGE_SENT'),
  Type.Literal('SCHEDULED_MESSAGE_LIMIT'),
  /** The workspace's list of forbidden words would hold more than `FORBIDDEN_WORDS_MAX` (D-480); nothing was changed. */
  Type.Literal('FORBIDDEN_WORDS_LIMIT'),
  /** A bookmark that is not there, or in a channel the caller cannot see (D-218, D-34). */
  Type.Literal('BOOKMARK_NOT_FOUND'),
  /** An earlier version of a message that is not there, or not this message's (D-135). */
  Type.Literal('MESSAGE_VERSION_NOT_FOUND'),
  /** An incident that is not there, or not this channel's (D-137). */
  Type.Literal('INCIDENT_NOT_FOUND'),
  /** A work item that is not there, or not this workspace's (D-364, D-21). */
  Type.Literal('WORK_ITEM_NOT_FOUND'),
  /** A project that is not there, or not this workspace's (D-364, D-21). */
  Type.Literal('PROJECT_NOT_FOUND'),
  /** A template a project is made from that is not there: no shipped one has the key, and the workspace has none by it. */
  Type.Literal('TEMPLATE_NOT_FOUND'),
  /** A module granted to a workspace that is not granted one it requires (D-289): grant that one first. */
  Type.Literal('MODULE_REQUIRES'),
  /** A restriction of a workspace's modules while a node of the cluster does not yet read them (D-292): finish the rollout first. */
  Type.Literal('PEERS_BEHIND'),
  /** A person who is not in the workspace — a direct message to a stranger, or to an erased account. */
  Type.Literal('USER_NOT_FOUND'),
  // Conflict
  /** A workspace slug is an identifier in a URL, so it is unique across the instance. */
  Type.Literal('WORKSPACE_SLUG_TAKEN'),
  Type.Literal('CHANNEL_NAME_TAKEN'),
  Type.Literal('CHANNEL_GROUP_NOT_FOUND'),
  Type.Literal('CHANNEL_GROUP_NAME_TAKEN'),
  Type.Literal('CHANNEL_GROUP_LIMIT'),
  Type.Literal('MESSAGE_ID_CONFLICT'),
  Type.Literal('KNOWLEDGE_CONFLICT'),
  Type.Literal('SAVED_SEARCH_NOT_FOUND'),
  Type.Literal('SAVED_SEARCH_LIMIT'),
  /** A workspace already holds as many work items as it may (D-364). */
  Type.Literal('WORK_ITEMS_LIMIT'),
  /** A workspace already holds as many projects as it may, archived ones counted (D-364). */
  Type.Literal('PROJECTS_LIMIT'),
  /** A project already holds as many items as a board and a gate's count are bounded to (D-364). */
  Type.Literal('PROJECT_ITEMS_LIMIT'),
  /** The trash of a project, or of the items in none, has no room for what a delete would put there (D-508). */
  Type.Literal('TRASH_LIMIT'),
  /** A project would hold more types, or more statuses, than a board has columns for (D-364). */
  Type.Literal('PROJECT_SHAPE_LIMIT'),
  /** A type an item has cannot be removed, nor can whether it contains others change (D-364). */
  Type.Literal('TYPE_IN_USE'),
  /** A status an item has cannot be removed, nor can its category change (D-364). */
  Type.Literal('STATUS_IN_USE'),
  /** A container closed while some of its items are still open: a gate is passed once they are done (D-364). */
  Type.Literal('STAGE_HAS_OPEN_ITEMS'),
  /** An item put in, or reopened in, a container that is done: the container is reopened first (D-364). */
  Type.Literal('CONTAINER_DONE'),
  /** A make or a move that would put an item deeper than three levels (D-366): the height of the branch is said. */
  Type.Literal('DEPTH_LIMIT'),
  /** A change of an item made against an older reading of it (`expectedUpdatedAt`): somebody changed it since (design §6.25). */
  Type.Literal('WORK_ITEM_CHANGED'),
  /**
   * A text that refers to an item someone is changing, moving or deleting at this moment (D-391): the reference does not wait
   * on it, so the text is sent again. Not `WORK_ITEM_CHANGED`: the writer's own item is not stale.
   */
  Type.Literal('REFERENCED_ITEM_BUSY'),
  /**
   * A write of an archived project — of its items, their comments, who follows them, or of the project itself other than its
   * restore — refused before its body is read (D-371): the project is restored first.
   */
  Type.Literal('PROJECT_ARCHIVED'),
  /**
   * A make, a change of status or state, or a move from another project that would put one card more into a status at its hard
   * work-in-progress limit (D-396): the status, its limit and the cards it holds are said.
   */
  Type.Literal('WIP_LIMIT_REACHED'),
  /** A comment of an item that is not there, or not in this workspace (D-366). */
  Type.Literal('COMMENT_NOT_FOUND'),
  /** A saved view that is not there, not this project's, or somebody else's personal view, which nobody else reads (D-377). */
  Type.Literal('SAVED_VIEW_NOT_FOUND'),
  /** A project already has as many shared views, or the person as many personal views on it, as it may (D-377). */
  Type.Literal('SAVED_VIEWS_LIMIT'),
  /** Another view of the same part (the project's shared views, or the person's own) is already called that (D-377). */
  Type.Literal('SAVED_VIEW_NAME_TAKEN'),
  /** A view changed against an older reading of it (`expectedUpdatedAt`), or an order that is not the part as it stands (D-377). */
  Type.Literal('SAVED_VIEW_CHANGED'),
  /** A label that is not there, or not of this project (D-439). */
  Type.Literal('LABEL_NOT_FOUND'),
  /** A project already holds `LABELS_PER_PROJECT_MAX` labels (D-439). */
  Type.Literal('LABELS_LIMIT'),
  /** Another label of the project is already called that, compared by the one folding of a project's names (D-439). */
  Type.Literal('LABEL_NAME_TAKEN'),
  /** An order of the project's labels that is not every one of them as they stand: one was made or deleted since (D-439). */
  Type.Literal('LABELS_CHANGED'),
  /** A field that is not there, or not of this project (D-457). */
  Type.Literal('FIELD_NOT_FOUND'),
  /** An option that is not there, or not of this field (D-457). */
  Type.Literal('FIELD_OPTION_NOT_FOUND'),
  /** A project already holds `FIELDS_PER_PROJECT_MAX` fields (D-457). */
  Type.Literal('FIELDS_LIMIT'),
  /** A field already holds `FIELD_OPTIONS_MAX` options (D-457). */
  Type.Literal('FIELD_OPTIONS_LIMIT'),
  /** Another field of the project is already called that, compared by the one folding of a project's names (D-457). */
  Type.Literal('FIELD_NAME_TAKEN'),
  /** Another option of the field is already called that, compared by the same folding (D-457). */
  Type.Literal('FIELD_OPTION_NAME_TAKEN'),
  /** An order of the project's fields that is not every one of them as they stand: one was made or deleted since (D-457). */
  Type.Literal('FIELDS_CHANGED'),
  /** An order of a field's options that is not every one of them as they stand (D-457). */
  Type.Literal('FIELD_OPTIONS_CHANGED'),
  /** An item template that is not there, or not of this project (D-516). */
  Type.Literal('ITEM_TEMPLATE_NOT_FOUND'),
  /** A project already keeps `ITEM_TEMPLATES_PER_PROJECT_MAX` item templates (D-516). */
  Type.Literal('ITEM_TEMPLATES_LIMIT'),
  /** Another item template of the project is already called that, compared by the one folding of a project's names (D-516). */
  Type.Literal('ITEM_TEMPLATE_NAME_TAKEN'),
  /** An item template, or the project's order of them, is not as the request read it: somebody changed it since (D-516). */
  Type.Literal('ITEM_TEMPLATE_CHANGED'),
  /** A stored item template a later release wrote, which this one cannot read after a rollback (D-516). */
  Type.Literal('ITEM_TEMPLATE_UNREADABLE'),
  /** An item that repeats which is not there, or not of this project (D-521). */
  Type.Literal('ITEM_REPEAT_NOT_FOUND'),
  /** A project already has `ITEM_REPEATS_PER_PROJECT_MAX` items that repeat, or its workspace `ITEM_REPEATS_PER_WORKSPACE_MAX` (D-521). */
  Type.Literal('ITEM_REPEATS_LIMIT'),
  /** An item that repeats is not as the request read it: somebody changed it since (D-521). */
  Type.Literal('ITEM_REPEAT_CHANGED'),
  /** What repeats, or how often, a later release wrote, which this one cannot read after a rollback (D-521). */
  Type.Literal('ITEM_REPEAT_UNREADABLE'),
  /** The item to repeat belongs to a repeat already: an item belongs to one at the most (D-521). */
  Type.Literal('ITEM_HAS_REPEAT'),
  /** A reminder on an item that is not there, not of this item, or somebody else's: the same answer for each (D-522). */
  Type.Literal('ITEM_REMINDER_NOT_FOUND'),
  /** The caller has as many reminders as they may on the item, or in the workspace (D-522). */
  Type.Literal('ITEM_REMINDERS_LIMIT'),
  /** An idea that is not there, not of this workspace, or named by an id or a key that names none (D-450). */
  Type.Literal('IDEA_NOT_FOUND'),
  /**
   * An item made under an id that is already another's: one made by somebody else, in another project or workspace, or in the trash
   * now; the same answer for each (D-516).
   */
  Type.Literal('WORK_ITEM_ID_REUSED'),
  /**
   * A capture or a note under an id that is already taken by other content, another person's, or another workspace's: the same
   * answer for each, so the id tells nothing of what holds it (D-450).
   */
  Type.Literal('IDEA_ID_REUSED'),
  /**
   * Deciding, changing a decision, reconsidering, merging, undoing those and converting are an owner's or an admin's; so are
   * editing and deleting an idea, but its author's while it is new (D-450 §2).
   */
  Type.Literal('IDEA_DECIDERS_ONLY'),
  /**
   * A decision sent over one the client did not see: somebody decided, changed or undid meanwhile (`basedOn` is not the
   * decision's line now). `details.eventId` is that line (D-450 §6).
   */
  Type.Literal('IDEA_DECISION_CHANGED'),
  /**
   * The idea is not where this asks it to be: a merged idea decided or scored, an idea that is not awaiting a decision merged or
   * merged into a merged one, a "reconsider now" of an idea that is not on Sonra (D-450 §6, §7, §10).
   */
  Type.Literal('IDEA_STATE_CONFLICT'),
  /**
   * An undo of a line that cannot be undone now: not the idea's latest line, another person's, past the window, or one no undo
   * belongs to (D-450 §6, §10).
   */
  Type.Literal('IDEA_UNDO_UNAVAILABLE'),
  /**
   * A convert of an idea that already became work, or a delete or a merge of one: an idea is converted once, and what it
   * became keeps it (D-450 §11). The idea's `works` names the items.
   */
  Type.Literal('IDEA_ALREADY_CONVERTED'),
  /** The workspace already holds as many ideas as it may: a capture waits for room, by a delete (D-450 §3). */
  Type.Literal('IDEAS_LIMIT'),
  /**
   * The item is not what reaches GitHub: only an idea's first work item — its single item or its epic — of an idea decided Yap
   * opens or links an issue (D-454 §2).
   */
  Type.Literal('WORK_ITEM_NOT_IDEA_WORK'),
  /**
   * The item already points at a GitHub issue or pull request, or an issue is being opened for it now: an item has one (D-454).
   */
  Type.Literal('WORK_ITEM_GITHUB_LINKED'),
  /** The GitHub issue or pull request is already linked to another work item of this workspace (D-454). */
  Type.Literal('GITHUB_WORK_LINKED_ELSEWHERE'),
  /**
   * A message of a private channel or of a direct message, which the caller reads, asked to become an idea: what was said there
   * stays there, so only a public channel's message becomes one (the owner, 2026-12-22, D-460). Said only to whom the message
   * is already readable; any other caller has the one `404 MESSAGE_NOT_FOUND`.
   */
  Type.Literal('IDEA_SOURCE_NOT_PUBLIC'),
  /** A link between items that is not there, or not in this workspace (plan G2). */
  Type.Literal('LINK_NOT_FOUND'),
  /** The two items are already linked, in either direction and of either kind; `details.link` is that link (plan G2). */
  Type.Literal('LINK_EXISTS'),
  /** The link would close a cycle in the wait graph; `details.path` names the items round it (plan G2, design §6.12). */
  Type.Literal('LINK_CYCLE'),
  /** The wait graph is too large to check a link against; some links are removed first (plan G2, design §6.12). */
  Type.Literal('WAIT_GRAPH_TOO_LARGE'),
  /** An item, or the workspace, already has as many links as it may (plan G2). */
  Type.Literal('LINKS_LIMIT'),
  /** An item finishes while something that blocks it is open; `details.blockers` names them (plan G2, design §6.12). */
  Type.Literal('BLOCKED_BY_OPEN_ITEM'),
  /**
   * A change that would undo what a block holds (D-378, 2026-12-05): reopening an item a done one waits on, moving one that holds
   * open work back out of its project, deleting one that holds open work back, or removing a link that a block's say holds. `details.act` says which, `details.leadless`
   * whether only an owner or an admin can (a project of the say has no lead, or the item is in none).
   */
  Type.Literal('BLOCKING_LEAD_REQUIRED'),
  /** An item already holds as many comments as it may (D-366). */
  Type.Literal('COMMENTS_LIMIT'),
  /** An item already has as many followers as it may (D-366). */
  Type.Literal('FOLLOWERS_LIMIT'),
  /**
   * Resolving a message that cannot be resolved: a reply (only roots resolve), or a
   * root nobody has replied to (a resolved thread has at least one reply, I-8).
   */
  Type.Literal('THREAD_NOT_RESOLVABLE'),
  Type.Literal('ACCOUNT_EMAIL_CONFLICT'),
  /** A GitHub account another Purlay account already signs in with, found by the index on its id: never merged. */
  Type.Literal('GITHUB_ACCOUNT_TAKEN'),
  /** The channel already has a feed from this repository (D-134 §1). */
  Type.Literal('GITHUB_FEED_EXISTS'),
  /** This workspace has no usable GitHub App installation: none connected, or GitHub suspended it (D-246). */
  Type.Literal('GITHUB_NOT_CONNECTED'),
  /** The person has not let Purlay write as them, or GitHub no longer takes their authorization (D-246 §2). */
  Type.Literal('GITHUB_AUTHORIZATION_REQUIRED'),
  /**
   * GitHub did not answer in time or answered what is not an answer — unreachable, failing, or not taking
   * the calls for now; nothing was kept, and the request may be retried (D-246; D-23, amended, #884).
   */
  Type.Literal('GITHUB_UNAVAILABLE'),
  /** A request id already used for other content: a retry of the same request is never this (D-246 §4). */
  Type.Literal('GITHUB_REQUEST_CONFLICT'),
  /** Declaring an incident in a channel that has one open (D-137 §1). */
  Type.Literal('INCIDENT_OPEN'),
  /**
   * An incident id already used for another declaration — another channel's, or this one's at
   * another severity. A retry of the same declaration answers the incident instead (D-137 §5).
   */
  Type.Literal('INCIDENT_ID_CONFLICT'),
  /** A postmortem saved from a version another save has replaced (D-137 §5). */
  Type.Literal('INCIDENT_POSTMORTEM_CHANGED'),
  /** The incident already has as many responders as it may (D-137 §3). */
  Type.Literal('INCIDENT_RESPONDERS_LIMIT'),
  /** Changing an incident that is resolved: resolved is once and for good (D-137 §3). */
  Type.Literal('INCIDENT_RESOLVED'),
  /** A delivery from another repository than the feed's (D-134 §4). */
  Type.Literal('GITHUB_REPOSITORY_MISMATCH'),
  // Volume
  /**
   * A body larger than the route takes, refused at the edge before it is read: 64 KiB for JSON
   * (`JSON_BODY_MAX_BYTES`), `ATTACHMENT_BYTES_MAX` for an upload (D-80, D-109 §4).
   */
  Type.Literal('PAYLOAD_TOO_LARGE'),
  /** A body with no `Content-Length`: its size cannot be judged before it is read (D-109 §4). */
  Type.Literal('LENGTH_REQUIRED'),
  /** An image whose pixels could not be read, though its first bytes said it was one (D-109 §1). */
  Type.Literal('IMAGE_UNREADABLE'),
  /** An image with more pixels, or a longer side, than an attachment may have (D-109 §2). */
  Type.Literal('IMAGE_TOO_LARGE'),
  /** The workspace's storage would pass its quota with this file (D-109 §5). */
  Type.Literal('STORAGE_QUOTA_EXCEEDED'),
  /** The person already holds as many unattached uploads here as they may (D-109 §5). */
  Type.Literal('TOO_MANY_PENDING_UPLOADS'),
  Type.Literal('SAVED_LIMIT'),
  /** The channel already has as many pins as it may (D-130). */
  Type.Literal('PINS_LIMIT'),
  /** The channel already keeps as many bookmarks as it may (D-218). */
  Type.Literal('BOOKMARKS_LIMIT'),
  /** The channel already hears from as many repositories as it may (D-134). */
  Type.Literal('GITHUB_FEEDS_LIMIT'),
  /** The channel already has as many incoming webhooks as it may (D-245). */
  Type.Literal('INCOMING_WEBHOOKS_LIMIT'),
  Type.Literal('OUTGOING_WEBHOOKS_LIMIT'),
  /** The incoming webhook asked for again was made and has been posted to: its address is not given anew (D-245). */
  Type.Literal('INCOMING_WEBHOOK_MADE'),
  /** The id a webhook was asked for under is taken: by whom or for what is never said (D-245, D-312). */
  Type.Literal('WEBHOOK_ID_CONFLICT'),
  Type.Literal('OUTGOING_WEBHOOK_NOT_FOUND'),
  /**
   * An attachment id already used for another upload — somebody else's, another workspace's, or
   * the same person's with other bytes. A retry of the same upload answers the attachment instead.
   */
  Type.Literal('ATTACHMENT_ID_CONFLICT'),
  Type.Literal('ATTACHMENT_NOT_FOUND'),
  /** A session of the caller's that is not there to end: unknown, already ended, or somebody else's — one answer (D-193). */
  Type.Literal('SESSION_NOT_FOUND'),
  /** A link that does not open — unknown, expired, revoked, or its workspace gone: one answer (D-115). */
  Type.Literal('INVITATION_NOT_FOUND'),
  /** An export that is not there to download: unknown, not ready, downloaded already or expired (D-140). */
  Type.Literal('EXPORT_NOT_FOUND'),
  /** An export of the workspace is being made already: one at a time (D-140). */
  Type.Literal('EXPORT_IN_PROGRESS'),
  /** A sign-in link that does not open — unknown, used, expired: one answer (D-138 §4). */
  Type.Literal('SIGN_IN_LINK_NOT_FOUND'),
  /** A password-reset link that does not open — unknown, used, replaced, expired, or its account may not use it: one answer (D-363 §5). */
  Type.Literal('PASSWORD_RESET_NOT_FOUND'),
  /**
   * A server administrator's link to choose a password that does not open — unknown, used, replaced, withdrawn, expired,
   * or what it was made on no longer holds: one answer (D-503).
   */
  Type.Literal('PASSWORD_LINK_NOT_FOUND'),
  /**
   * A native sign-in code that does not open — unknown, spent, expired, burnt, its person erased, or a wrong
   * verifier: one answer for all, so nothing says which (D-191).
   */
  Type.Literal('NATIVE_CODE_NOT_FOUND'),
  /** A repository's feed that does not exist, or is in a channel the caller cannot see (D-134). */
  Type.Literal('GITHUB_FEED_NOT_FOUND'),
  /**
   * An incoming webhook that is not there — unknown, revoked, a wrong secret, its channel archived or its
   * workspace deleted, or in a channel the caller cannot see: one answer for all (D-245).
   */
  Type.Literal('INCOMING_WEBHOOK_NOT_FOUND'),
  /** An external image the proxy will not or cannot show — one answer for every reason (#110). */
  Type.Literal('IMAGE_NOT_AVAILABLE'),
  Type.Literal('LAST_OWNER'),
  /**
   * Leaving a private channel nobody else is in: nobody could bring anyone back into it, so it is
   * refused rather than left unreachable. Bring somebody in first, or ask an admin to archive it (D-123).
   */
  Type.Literal('LAST_CHANNEL_MEMBER'),
  /**
   * A channel's floor shorter than the workspace keeps its history now: a channel keeps longer, never
   * shorter (D-225). Forever, or a floor at least the workspace's window, is accepted.
   */
  Type.Literal('RETENTION_TOO_SHORT'),
  /**
   * Taking back a workspace's deletion once its erasure has begun (D-242): the grace period is over, and
   * what has gone cannot come back.
   */
  Type.Literal('WORKSPACE_DELETION_STARTED'),
  /**
   * Too many frames on one connection. The frame was not processed; sending it
   * again later is safe, because a message id makes a resend idempotent (D-8).
   */
  Type.Literal('RATE_LIMITED'),
  /**
   * No database connection could be had within the wait, or the process has not yet
   * read its settings from the database as it starts (D-179 §6): the server is busy,
   * not broken. The request changed nothing and may be retried. (D-87)
   */
  Type.Literal('DATABASE_UNAVAILABLE'),
  /**
   * A fact a module tried to tell another was refused because this workspace already has the most the consumer may have waiting
   * (D-288 §10): nothing was changed, and the request may be retried after `Retry-After`, when the consumer has caught up.
   */
  Type.Literal('FACT_BACKLOG_FULL'),
  /**
   * The file store could not be reached, or none is configured: nothing was stored, and the request
   * may be retried. Never told as absence (D-109).
   */
  Type.Literal('STORAGE_UNAVAILABLE'),
  /**
   * A module's request or frame ran past its deadline (`MODULES.md` §7, D-270): the server stopped waiting and cancelled what
   * it had asked of the database. Unlike `DATABASE_UNAVAILABLE` it may have changed something before it ran out, so a
   * client reads again before it repeats a write that is not idempotent.
   */
  Type.Literal('REQUEST_TIMEOUT'),
  /** This server has no Web Push keys: push is switched off by its operator (#78). */
  Type.Literal('PUSH_UNAVAILABLE'),
  /** This server cannot send a sign-in link: no `SMTP_URL` and `MAIL_FROM` (D-138 §6). */
  Type.Literal('EMAIL_SIGN_IN_UNAVAILABLE'),
  /** This server cannot send a password-reset link: no `SMTP_URL` and `MAIL_FROM` (D-363 §2). */
  Type.Literal('PASSWORD_RESET_UNAVAILABLE'),
  /** The password chosen for a reset breaks the policy; `details.reason` says which rule (D-363 §6, D-179 §4). */
  Type.Literal('PASSWORD_REJECTED'),
  /** A first password this account may not be given; `details.reason` says why (D-481). */
  Type.Literal('PASSWORD_NOT_OFFERED'),
  /** A link to choose a password a server administrator may not make; `details.reason` says why (D-503). */
  Type.Literal('PASSWORD_LINK_REFUSED'),
  /** The address a server administrator adds a person by has an account already; told to nobody else (D-503). */
  Type.Literal('EMAIL_TAKEN'),
  /** The provider is not linked to the caller's account, or is not any more (D-507). */
  Type.Literal('IDENTITY_NOT_LINKED'),
  /**
   * Removing the provider, or linking a company's identity, would leave the account with nothing of its own that signs in to
   * it (D-507, D-566); nothing was changed.
   */
  Type.Literal('LAST_WAY_IN'),
  /** An organisation signs the caller in, so no passkey does (D-566). */
  Type.Literal('PASSKEY_NOT_OFFERED'),
  /**
   * The device's answer added no passkey: its challenge was answered, expired or another session's, or the answer does not
   * stand (D-566). One answer for all of it.
   */
  Type.Literal('PASSKEY_NOT_ADDED'),
  /** The account has as many passkeys as one may (D-566). */
  Type.Literal('PASSKEYS_LIMIT'),
  /** No such passkey of the caller's own (D-566). */
  Type.Literal('PASSKEY_NOT_FOUND'),
  /**
   * A link that changes an address and does not open — unknown, used, replaced, given up, expired, its session ended, or its
   * address not to be had any more: one answer, and nothing was changed (D-565).
   */
  Type.Literal('EMAIL_CHANGE_NOT_FOUND'),
  /**
   * A link that changes an address, opened where that very account is not signed in: nobody is, or somebody else. One answer,
   * which names nothing; the link is not used (D-565).
   */
  Type.Literal('EMAIL_CHANGE_SESSION_NEEDED'),
  /** The address of this account may not be changed, or not to one of that domain; `details.reason` says why (D-565). */
  Type.Literal('EMAIL_CHANGE_NOT_OFFERED'),
  // The setup in the browser (D-179 §4)
  /**
   * A `/setup` route to anybody but the browser holding the setup's claim: setup finished, never
   * claimed, claimed by another browser, a cookie wrong, idle or taken over — one answer, so nothing
   * tells them apart. Shaped as absence, as a route that does not exist is.
   */
  Type.Literal('SETUP_UNAVAILABLE'),
  /**
   * Five wrong setup codes locked every claim, the right code included, for fifteen minutes (the
   * server's lock, not a client's): `Retry-After` says how long is left; a restart, which writes a new
   * code, ends it.
   */
  Type.Literal('SETUP_LOCKED'),
  /** A step the browser holding the setup may not take now, and why (`SetupStepRefusal`). */
  Type.Literal('SETUP_STEP_REFUSED'),
  /**
   * A change of the server's settings did not complete (D-179 §4.9): at which stage, and whether only
   * a restart puts things right. Never what was in the change.
   */
  Type.Literal('SETTINGS_CHANGE_FAILED'),
  /**
   * A change of the server's settings the administrator may not make now, and why
   * (`ServerChangeRefusedDetails`): Administration → Server (D-179 §4.8).
   */
  Type.Literal('SERVER_CHANGE_REFUSED'),
  /**
   * The administrator's address link does not open — unknown, spent, expired, its account gone or its
   * address changed since: one answer (D-179 §4.3).
   */
  Type.Literal('ADMIN_LINK_NOT_FOUND'),
  /**
   * A missed-mail letter's link that does not open — unknown, or its letter older than the link lasts: one
   * answer (D-240).
   */
  Type.Literal('MAIL_LINK_NOT_FOUND'),
  // Anything we failed to anticipate. Never carries detail to the client.
  Type.Literal('INTERNAL'),
]);
export type ErrorCode = Static<typeof ErrorCode>;

/**
 * The status each code is returned with.
 *
 * `Record` makes this total: adding a code without deciding its status is a
 * compile error, so ingress never invents one at the call site.
 */
export const ERROR_STATUS: Record<ErrorCode, HttpStatus> = {
  VALIDATION_FAILED: 400,
  INVALID_MESSAGE_ID: 400,
  FORBIDDEN_WORD: 400,

  UNAUTHENTICATED: 401,
  WEBHOOK_SIGNATURE_INVALID: 401,

  FORBIDDEN: 403,
  REAUTHENTICATION_REQUIRED: 403,
  TWO_FACTOR_REQUIRED: 403,
  NOT_A_CHANNEL_MEMBER: 403,
  PERSON_BLOCKED: 403,
  CONVERSATION_UNAVAILABLE: 403,
  ONLY_ADMINS_POST: 403,

  ROUTE_NOT_FOUND: 404,
  WORKSPACE_NOT_FOUND: 404,
  COMPANY_IDENTITY_NOT_FOUND: 404,
  COMPANY_IDENTITY_CHANGED: 409,
  COMPANY_IDENTITY_NOT_READY: 409,
  COMPANY_IDENTITY_LIMIT: 409,
  WORKSPACE_ACCESS_REQUIRED: 403,
  WORKSPACE_SUSPENDED: 403,
  WORKSPACE_SECURITY_CHANGED: 409,
  WORKSPACE_SECURITY_NOT_READY: 409,
  WORKSPACE_PROVISIONING_CHANGED: 409,
  WORKSPACE_PROVISIONING_NOT_READY: 409,
  WORKSPACE_MEMBERSHIP_MANAGED: 409,
  WORKSPACE_ACCESS_SOURCE_NOT_FOUND: 404,
  WORKSPACE_ACCESS_ROLE_NOT_FOUND: 404,
  WORKSPACE_ACCESS_GROUP_NOT_FOUND: 404,
  WORKSPACE_ACCESS_GRANT_NOT_FOUND: 404,
  WORKSPACE_DIRECTORY_NOT_FOUND: 404,
  WORKSPACE_DIRECTORY_CHANGED: 409,
  WORKSPACE_DIRECTORY_NOT_READY: 409,
  WORKSPACE_MFA_NOT_FOUND: 404,
  WORKSPACE_MFA_INVALID: 400,
  WORKSPACE_MFA_LOCKED: 429,
  CHANNEL_NOT_FOUND: 404,
  MESSAGE_NOT_FOUND: 404,
  SCHEDULED_MESSAGE_NOT_FOUND: 404,
  REPORT_NOT_FOUND: 404,
  REPORT_DECIDED: 409,
  REPORT_ACTION_NOT_DONE: 409,
  REPORTS_LIMIT: 409,
  SCHEDULED_MESSAGE_SENT: 409,
  SCHEDULED_MESSAGE_LIMIT: 409,
  FORBIDDEN_WORDS_LIMIT: 409,
  BOOKMARK_NOT_FOUND: 404,
  MESSAGE_VERSION_NOT_FOUND: 404,
  INCIDENT_NOT_FOUND: 404,
  WORK_ITEM_NOT_FOUND: 404,
  PROJECT_NOT_FOUND: 404,
  TEMPLATE_NOT_FOUND: 404,
  MODULE_REQUIRES: 409,
  PEERS_BEHIND: 409,
  USER_NOT_FOUND: 404,

  WORKSPACE_SLUG_TAKEN: 409,
  CHANNEL_NAME_TAKEN: 409,
  CHANNEL_GROUP_NOT_FOUND: 404,
  CHANNEL_GROUP_NAME_TAKEN: 409,
  CHANNEL_GROUP_LIMIT: 409,
  MESSAGE_ID_CONFLICT: 409,
  KNOWLEDGE_CONFLICT: 409,
  SAVED_SEARCH_NOT_FOUND: 404,
  SAVED_SEARCH_LIMIT: 409,
  WORK_ITEMS_LIMIT: 409,
  PROJECTS_LIMIT: 409,
  PROJECT_ITEMS_LIMIT: 409,
  TRASH_LIMIT: 409,
  PROJECT_SHAPE_LIMIT: 409,
  TYPE_IN_USE: 409,
  STATUS_IN_USE: 409,
  STAGE_HAS_OPEN_ITEMS: 409,
  CONTAINER_DONE: 409,
  DEPTH_LIMIT: 409,
  WORK_ITEM_CHANGED: 409,
  REFERENCED_ITEM_BUSY: 409,
  PROJECT_ARCHIVED: 409,
  WIP_LIMIT_REACHED: 409,
  COMMENT_NOT_FOUND: 404,
  SAVED_VIEW_NOT_FOUND: 404,
  SAVED_VIEWS_LIMIT: 409,
  SAVED_VIEW_NAME_TAKEN: 409,
  SAVED_VIEW_CHANGED: 409,
  LABEL_NOT_FOUND: 404,
  LABELS_LIMIT: 409,
  LABEL_NAME_TAKEN: 409,
  LABELS_CHANGED: 409,
  FIELD_NOT_FOUND: 404,
  FIELD_OPTION_NOT_FOUND: 404,
  FIELDS_LIMIT: 409,
  FIELD_OPTIONS_LIMIT: 409,
  FIELD_NAME_TAKEN: 409,
  FIELD_OPTION_NAME_TAKEN: 409,
  FIELDS_CHANGED: 409,
  FIELD_OPTIONS_CHANGED: 409,
  ITEM_TEMPLATE_NOT_FOUND: 404,
  ITEM_TEMPLATES_LIMIT: 409,
  ITEM_TEMPLATE_NAME_TAKEN: 409,
  ITEM_TEMPLATE_CHANGED: 409,
  ITEM_TEMPLATE_UNREADABLE: 409,
  ITEM_REPEAT_NOT_FOUND: 404,
  ITEM_REPEATS_LIMIT: 409,
  ITEM_REPEAT_CHANGED: 409,
  ITEM_REPEAT_UNREADABLE: 409,
  ITEM_HAS_REPEAT: 409,
  ITEM_REMINDER_NOT_FOUND: 404,
  ITEM_REMINDERS_LIMIT: 409,
  IDEA_NOT_FOUND: 404,
  WORK_ITEM_ID_REUSED: 409,
  IDEA_ID_REUSED: 409,
  IDEA_DECIDERS_ONLY: 403,
  IDEA_DECISION_CHANGED: 409,
  IDEA_STATE_CONFLICT: 409,
  IDEA_UNDO_UNAVAILABLE: 409,
  IDEA_ALREADY_CONVERTED: 409,
  IDEAS_LIMIT: 409,
  WORK_ITEM_NOT_IDEA_WORK: 409,
  WORK_ITEM_GITHUB_LINKED: 409,
  GITHUB_WORK_LINKED_ELSEWHERE: 409,
  IDEA_SOURCE_NOT_PUBLIC: 403,
  LINK_NOT_FOUND: 404,
  LINK_EXISTS: 409,
  LINK_CYCLE: 409,
  WAIT_GRAPH_TOO_LARGE: 409,
  LINKS_LIMIT: 409,
  BLOCKED_BY_OPEN_ITEM: 409,
  BLOCKING_LEAD_REQUIRED: 403,
  COMMENTS_LIMIT: 409,
  FOLLOWERS_LIMIT: 409,
  THREAD_NOT_RESOLVABLE: 409,
  ACCOUNT_EMAIL_CONFLICT: 409,
  GITHUB_ACCOUNT_TAKEN: 409,

  UNSUPPORTED_MEDIA_TYPE: 415,
  CLIENT_TOO_OLD: 426,

  PAYLOAD_TOO_LARGE: 413,
  LENGTH_REQUIRED: 411,
  IMAGE_UNREADABLE: 400,
  IMAGE_TOO_LARGE: 413,
  STORAGE_QUOTA_EXCEEDED: 413,
  TOO_MANY_PENDING_UPLOADS: 409,
  SAVED_LIMIT: 409,
  PINS_LIMIT: 409,
  BOOKMARKS_LIMIT: 409,
  GITHUB_FEEDS_LIMIT: 409,
  INCOMING_WEBHOOKS_LIMIT: 409,
  OUTGOING_WEBHOOKS_LIMIT: 409,
  INCOMING_WEBHOOK_MADE: 409,
  WEBHOOK_ID_CONFLICT: 409,
  OUTGOING_WEBHOOK_NOT_FOUND: 404,
  GITHUB_NOT_CONNECTED: 409,
  GITHUB_AUTHORIZATION_REQUIRED: 409,
  GITHUB_REQUEST_CONFLICT: 409,
  GITHUB_UNAVAILABLE: 503,
  GITHUB_FEED_EXISTS: 409,
  INCIDENT_OPEN: 409,
  INCIDENT_ID_CONFLICT: 409,
  INCIDENT_RESOLVED: 409,
  INCIDENT_RESPONDERS_LIMIT: 409,
  INCIDENT_POSTMORTEM_CHANGED: 409,
  GITHUB_REPOSITORY_MISMATCH: 409,
  ATTACHMENT_ID_CONFLICT: 409,
  ATTACHMENT_NOT_FOUND: 404,
  SESSION_NOT_FOUND: 404,
  INVITATION_NOT_FOUND: 404,
  EXPORT_NOT_FOUND: 404,
  EXPORT_IN_PROGRESS: 409,
  SIGN_IN_LINK_NOT_FOUND: 404,
  PASSWORD_RESET_NOT_FOUND: 404,
  PASSWORD_LINK_NOT_FOUND: 404,
  NATIVE_CODE_NOT_FOUND: 404,
  GITHUB_FEED_NOT_FOUND: 404,
  INCOMING_WEBHOOK_NOT_FOUND: 404,
  IMAGE_NOT_AVAILABLE: 404,
  LAST_OWNER: 409,
  LAST_CHANNEL_MEMBER: 409,
  RETENTION_TOO_SHORT: 409,
  WORKSPACE_DELETION_STARTED: 409,
  RATE_LIMITED: 429,
  SETUP_UNAVAILABLE: 404,
  SETUP_LOCKED: 429,
  SETUP_STEP_REFUSED: 409,
  SETTINGS_CHANGE_FAILED: 500,
  SERVER_CHANGE_REFUSED: 409,
  ADMIN_LINK_NOT_FOUND: 404,
  MAIL_LINK_NOT_FOUND: 404,

  INTERNAL: 500,
  STORAGE_UNAVAILABLE: 503,
  PUSH_UNAVAILABLE: 503,
  EMAIL_SIGN_IN_UNAVAILABLE: 503,
  PASSWORD_RESET_UNAVAILABLE: 503,
  PASSWORD_REJECTED: 400,
  PASSWORD_NOT_OFFERED: 409,
  PASSWORD_LINK_REFUSED: 409,
  EMAIL_TAKEN: 409,
  IDENTITY_NOT_LINKED: 404,
  LAST_WAY_IN: 409,
  PASSKEY_NOT_OFFERED: 403,
  PASSKEY_NOT_ADDED: 400,
  PASSKEYS_LIMIT: 409,
  PASSKEY_NOT_FOUND: 404,
  EMAIL_CHANGE_NOT_FOUND: 404,
  EMAIL_CHANGE_SESSION_NEEDED: 403,
  EMAIL_CHANGE_NOT_OFFERED: 409,
  DATABASE_UNAVAILABLE: 503,
  FACT_BACKLOG_FULL: 503,
  REQUEST_TIMEOUT: 504,
};

/**
 * Why a thread was not pointed at the GitHub address given (`POST /api/messages/:messageId/github-link`, D-246 §3):
 * `unreachable` — no such issue or pull request, or not one the person and the App can both reach, never which;
 * `thread-full` — the thread holds `GITHUB_WORK_PER_THREAD_MAX` already.
 */
export const GitHubLinkRefusal = Type.Union([
  Type.Literal('unreachable'),
  Type.Literal('thread-full'),
]);
export type GitHubLinkRefusal = Static<typeof GitHubLinkRefusal>;

/**
 * Which field failed, and why, in language a person can act on. `reason` is the same in a word, for a client that says it
 * in its own language: only a refused GitHub link carries one.
 */
export const ValidationDetails = Type.Object({
  fields: Type.Record(Type.String(), Type.String()),
  reason: Type.Optional(GitHubLinkRefusal),
});
export type ValidationDetails = Static<typeof ValidationDetails>;

/**
 * The error body, discriminated on `code`.
 *
 * Only `VALIDATION_FAILED` carries details today, because it is the only code
 * `API.md` specifies details for. Others gain a member here when a real endpoint
 * needs one — a speculative payload is a shape nobody validates.
 */
/**
 * The workspaces a refused erasure names: those the caller is the last live owner of, with somebody
 * else in them, to hand over first (D-139 §6). A role change refused for the same rule names none —
 * the workspace is the one in the path.
 */
export const LastOwnerDetails = Type.Object({
  workspaceIds: Type.Array(Type.String({ format: 'uuid' })),
});
export type LastOwnerDetails = Static<typeof LastOwnerDetails>;

/** The `details` of `WORKSPACE_SUSPENDED` (D-569): which, since when, and why in the administrator's own words. */
export const WorkspaceSuspendedDetails = Type.Object({
  workspaceId: Uuid,
  suspendedAt: Type.String({ format: 'date-time' }),
  reason: Type.String(),
});
export type WorkspaceSuspendedDetails = Static<typeof WorkspaceSuspendedDetails>;

/**
 * How much room the workspace still has, in bytes, when a file did not fit: what the quota leaves
 * after what is stored and what is waiting to be sent, so the person is told how large a file would
 * still go (D-159). The quota is the workspace's own number, and every member uploads into it.
 */
export const StorageQuotaDetails = Type.Object({
  remainingBytes: Type.Integer({ minimum: 0 }),
});
export type StorageQuotaDetails = Static<typeof StorageQuotaDetails>;

/** Why a setup step was refused (`SetupStepRefusal` in `setup.ts`, the same four). */
export const SetupStepRefusedDetails = Type.Object({
  reason: Type.Union([
    Type.Literal('out-of-order'),
    Type.Literal('no-workspace'),
    Type.Literal('no-channel'),
    Type.Literal('admin-exists'),
  ]),
});
export type SetupStepRefusedDetails = Static<typeof SetupStepRefusedDetails>;

/** Where a change of the settings stopped, and whether only a restart puts it right (D-179 §4.9). */
export const SettingsChangeFailedDetails = Type.Object({
  stage: Type.Union([
    Type.Literal('save'),
    Type.Literal('build'),
    Type.Literal('verify'),
    Type.Literal('commit'),
    Type.Literal('retire'),
  ]),
  restartNeeded: Type.Boolean(),
});
export type SettingsChangeFailedDetails = Static<typeof SettingsChangeFailedDetails>;

/**
 * Why Administration → Server refused a change (`409 SERVER_CHANGE_REFUSED`): `last-channel` — it would
 * leave a password as the only way in, and `confirmLastChannel` was not said;
 * `not-connected` — there is nothing of that kind to disconnect; `setup-unfinished` — the setup in the
 * browser is still open, and its steps are the way to change settings until it is finished;
 * `no-provider` — password sign-in cannot be turned off while neither GitHub nor single sign-on is connected;
 * `passwords-off` — password sign-in is off, and this is the last of GitHub and single sign-on: nobody could
 * sign in, so no confirmation lets it go (D-239).
 */
export const ServerChangeRefusedDetails = Type.Object({
  reason: Type.Union([
    Type.Literal('last-channel'),
    Type.Literal('not-connected'),
    Type.Literal('setup-unfinished'),
    Type.Literal('no-provider'),
    Type.Literal('passwords-off'),
  ]),
});
export type ServerChangeRefusedDetails = Static<typeof ServerChangeRefusedDetails>;

/**
 * What a client too old to be served is told (`426 CLIENT_TOO_OLD`): the lowest contract and version the
 * server still serves — `null` for a limit the operator did not set — and where to get a newer one.
 */
export const ClientTooOldDetails = Type.Object({
  minContractVersion: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
  minAppVersion: Type.Union([Type.String(), Type.Null()]),
  downloadUrl: Type.Union([Type.String(), Type.Null()]),
});
export type ClientTooOldDetails = Static<typeof ClientTooOldDetails>;

/** Which rule of the password policy a chosen password breaks (`passwordProblem`, D-179 §4). */
export const PasswordRejectedDetails = Type.Object({
  reason: Type.Union([
    Type.Literal('too-short'),
    Type.Literal('too-long'),
    Type.Literal('invalid-character'),
    Type.Literal('blank'),
    Type.Literal('contains-email'),
    Type.Literal('contains-name'),
    Type.Literal('common'),
    Type.Literal('repetitive'),
  ]),
});
export type PasswordRejectedDetails = Static<typeof PasswordRejectedDetails>;

/**
 * Why an account may not be given a first password (`409 PASSWORD_NOT_OFFERED`, D-481): `already-set` — it has one, and
 * `POST /auth/change-password` changes it; `passwords-off` — password sign-in is off on this server; `no-mail` — the
 * server cannot send the letter that tells the person, nor the link that resets it; `address-unverified`;
 * `other-sign-in` — single sign-on, a company's provider or its directory signs the person in; `letter-needed` — GitHub or
 * Google made the account, and no open letter to its address was shown (D-540).
 */
export const PasswordNotOfferedDetails = Type.Object({
  reason: Type.Union([
    Type.Literal('already-set'),
    Type.Literal('passwords-off'),
    Type.Literal('no-mail'),
    Type.Literal('address-unverified'),
    Type.Literal('other-sign-in'),
    Type.Literal('letter-needed'),
  ]),
});
export type PasswordNotOfferedDetails = Static<typeof PasswordNotOfferedDetails>;

/**
 * Why an account's address may not be changed (`409 EMAIL_CHANGE_NOT_OFFERED`, D-565): `organisation` — single sign-on, a
 * company's provider or its directory signs the person in; `no-mail` — the server cannot send the link; `no-way-in` — nothing
 * would sign in to the account afterwards; `domain-not-allowed` — the server takes no account with an address of that domain.
 */
export const EmailChangeNotOfferedDetails = Type.Object({
  reason: Type.Union([
    Type.Literal('organisation'),
    Type.Literal('no-mail'),
    Type.Literal('no-way-in'),
    Type.Literal('domain-not-allowed'),
  ]),
});
export type EmailChangeNotOfferedDetails = Static<typeof EmailChangeNotOfferedDetails>;

/**
 * Why a server administrator may not make a link to choose a password (`409 PASSWORD_LINK_REFUSED`, D-503).
 * `passwords-off` — password sign-in is off on this server. For an account: `administrator` — it runs the server, the
 * caller's own included; `suspended`; `not-approved`; `other-sign-in` — it has no password, and GitHub, Google, single
 * sign-on or a company's directory made it or signs it in; `needs-mail` — the server admits only some domains, or holds
 * the account until its address is proved, and a server that cannot send mail cannot prove one. For a person with no
 * account yet: `passwords-off`, `needs-mail`, and `domain-not-allowed` — the server does not admit the address's domain.
 */
export const PasswordLinkRefusedDetails = Type.Object({
  reason: Type.Union([
    Type.Literal('passwords-off'),
    Type.Literal('administrator'),
    Type.Literal('suspended'),
    Type.Literal('not-approved'),
    Type.Literal('other-sign-in'),
    Type.Literal('needs-mail'),
    Type.Literal('domain-not-allowed'),
  ]),
});
export type PasswordLinkRefusedDetails = Static<typeof PasswordLinkRefusedDetails>;

/**
 * Which of an hour's limits on links to choose a password was reached (`429 RATE_LIMITED`, D-503 §10): the administrator's own,
 * or the address's, by every administrator together. Absent from every other `RATE_LIMITED`, a client's limit on the server's
 * administration included.
 */
export const PasswordLinkLimitDetails = Type.Object({
  reason: Type.Union([Type.Literal('links-by-maker'), Type.Literal('links-for-address')]),
});
export type PasswordLinkLimitDetails = Static<typeof PasswordLinkLimitDetails>;

/**
 * Why a password was not weighed or made: more people sign in at once than the server weighs, and the person made no attempt
 * (D-544, D-551). In the `details` of a `429 RATE_LIMITED`, and as the `reason` of the sign-in library's own routes.
 */
export const MANY_SIGNING_IN = 'many-signing-in';

export const PasswordLineDetails = Type.Object({ reason: Type.Literal(MANY_SIGNING_IN) });
export type PasswordLineDetails = Static<typeof PasswordLineDetails>;

/**
 * Why a server administrator's role was not taken (`403 FORBIDDEN` on `POST /api/server/users/:userId/admin`), nor their account
 * erased (on `POST /api/me/erase`): they are the last active one. Absent from every other `FORBIDDEN`.
 */
export const AdministratorRoleDetails = Type.Object({ reason: Type.Literal('last-administrator') });
/**
 * Why an account was not made a workspace's owner from the console (D-567). `owner-unavailable`: it is suspended, waiting,
 * denied or its address is not proved, and where a workspace is handed over, also that nothing signs in to it.
 * `no-way-in`, where one is made for it: it may sign in, and nothing does. `owner-can-sign-in`: an owner of the workspace
 * can, so there is nothing to hand over. `guest`: it is one there. `oneself`: it is the administrator's own.
 */
export const WorkspaceOwnerDetails = Type.Object({
  reason: Type.Union([
    Type.Literal('owner-unavailable'),
    Type.Literal('no-way-in'),
    Type.Literal('owner-can-sign-in'),
    Type.Literal('guest'),
    Type.Literal('oneself'),
  ]),
});
export type WorkspaceOwnerRefusal = Static<typeof WorkspaceOwnerDetails>['reason'];
/** Why the server's administrator may not take a deletion back (D-570): an owner asked for it. */
export const WorkspaceDeletionDetails = Type.Object({ reason: Type.Literal('owner-asked') });
export type WorkspaceDeletionRefusal = Static<typeof WorkspaceDeletionDetails>['reason'];
export type AdministratorRoleDetails = Static<typeof AdministratorRoleDetails>;

/**
 * How many items under a parent are still open, at both levels below it, when its finish was refused (`409
 * STAGE_HAS_OPEN_ITEMS`), and whether the parent is a container (a stage's words) or a task with sub-items (D-366).
 */
export const StageHasOpenItemsDetails = Type.Object({
  open: Type.Integer({ minimum: 1 }),
  container: Type.Boolean(),
  /**
   * Whether the project has a second done status (a "Not needed"), so its words may advise marking items not needed; absent
   * from an older server.
   */
  notNeeded: Type.Optional(Type.Boolean()),
});
export type StageHasOpenItemsDetails = Static<typeof StageHasOpenItemsDetails>;

/**
 * Where a refused make or move would have put the item, and how many levels its branch is (itself and what it holds), when the
 * two together pass three (`409 DEPTH_LIMIT`): the depth its parent would give it, and the branch's height.
 */
export const DepthLimitDetails = Type.Object({
  depth: Type.Integer({ minimum: 1 }),
  height: Type.Integer({ minimum: 1 }),
});
export type DepthLimitDetails = Static<typeof DepthLimitDetails>;

/**
 * The status a refused write would have put cards into, its hard work-in-progress limit, and the cards it holds now (`409
 * WIP_LIMIT_REACHED`, D-396): at the limit, or past it where the limit was lowered below the count; below it, even none, where a
 * deletion put back has more cards than there is room for (D-508).
 */
export const WipLimitReachedDetails = Type.Object({
  statusId: Uuid,
  limit: Type.Integer({ minimum: 1 }),
  count: Type.Integer({ minimum: 0 }),
});
export type WipLimitReachedDetails = Static<typeof WipLimitReachedDetails>;

/**
 * Which limit on the caller's own reminders is reached, and what it is (`409 ITEM_REMINDERS_LIMIT`, D-522): on the item; on the open
 * items of the workspace; or on all they keep there, those of finished items too, which `GET …/item-reminders?items=finished` lists.
 */
export const ItemRemindersLimitDetails = Type.Object({
  scope: Type.Union([Type.Literal('item'), Type.Literal('open'), Type.Literal('kept')]),
  limit: Type.Integer({ minimum: 1 }),
});
export type ItemRemindersLimitDetails = Static<typeof ItemRemindersLimitDetails>;

/** Whether the done parent an item was put under, or reopened under, is a container or a task (`409 CONTAINER_DONE`, D-366). */
export const ContainerDoneDetails = Type.Object({
  container: Type.Boolean(),
});
export type ContainerDoneDetails = Static<typeof ContainerDoneDetails>;

/** An item a refusal names (plan G2): by its key (`null` in no project) and title. */
const RefusalItem = Type.Object({
  id: Uuid,
  key: Type.Union([Type.String(), Type.Null()]),
  title: Type.String(),
});

/** The link two items already have, in either direction and of either kind (`409 LINK_EXISTS`, plan G2). */
export const LinkExistsDetails = Type.Object({
  link: Type.Object({
    id: Uuid,
    kind: Type.Union([Type.Literal('blocks'), Type.Literal('relates')]),
    sourceId: Uuid,
    targetId: Uuid,
  }),
});
export type LinkExistsDetails = Static<typeof LinkExistsDetails>;

/**
 * The items round the cycle a link would close (`409 LINK_CYCLE`, design §6.12): from the link's target, through what it waits
 * on, to the link's source; at most `LINK_CYCLE_PATH_MAX`.
 */
export const LinkCycleDetails = Type.Object({ path: Type.Array(RefusalItem) });
export type LinkCycleDetails = Static<typeof LinkCycleDetails>;

/**
 * What blocks an item that was to finish (`409 BLOCKED_BY_OPEN_ITEM`, design §6.12): the first `BLOCKERS_NAMED_MAX` open
 * blockers by due date with their project and whether it is archived, how many there are in all, and whether the caller may
 * finish it anyway with a reason (`override`): its project's lead, or whoever holds `projects.override-block`.
 */
export const BlockedByOpenItemDetails = Type.Object({
  blockers: Type.Array(
    Type.Object({
      ...RefusalItem.properties,
      projectId: Type.Union([Uuid, Type.Null()]),
      archived: Type.Boolean(),
    }),
  ),
  count: Type.Integer({ minimum: 1 }),
  mayOverride: Type.Boolean(),
});
export type BlockedByOpenItemDetails = Static<typeof BlockedByOpenItemDetails>;

/**
 * Which change a block's say refused (`403 BLOCKING_LEAD_REQUIRED`, D-378): a reopen of an item a done one waits on, a move of
 * one that holds open work back out of its project, or a delete of one (or of a project holding one); and whether nobody but an
 * owner or an admin can make it, because a project whose say it is has no lead, or the item is in none. `unlink` is the
 * removal of a `blocks` link across projects, or of one whose two ends are open.
 */
export const BlockingLeadRequiredDetails = Type.Object({
  act: Type.Union([
    Type.Literal('reopen'),
    Type.Literal('move'),
    Type.Literal('delete'),
    Type.Literal('unlink'),
  ]),
  leadless: Type.Boolean(),
});
export type BlockingLeadRequiredDetails = Static<typeof BlockingLeadRequiredDetails>;

/**
 * A decision sent over one the client never saw (`409 IDEA_DECISION_CHANGED`, D-450 §6): the line of the decision the idea holds
 * now (`null` when it holds none), which a new decision names as `basedOn` once the person has read the idea again. The idea
 * itself is not carried: `ideas.ts` reads this file's neighbours, so a schema of it here would be a cycle.
 */
export const IdeaDecisionChangedDetails = Type.Object({ eventId: Type.Union([Uuid, Type.Null()]) });
export type IdeaDecisionChangedDetails = Static<typeof IdeaDecisionChangedDetails>;

/** The field that holds a word the workspace does not allow, and the word as its list spells it (D-480). */
export const ForbiddenWordDetails = Type.Object({ field: Type.String(), word: Type.String() });
export type ForbiddenWordDetails = Static<typeof ForbiddenWordDetails>;

export const AppErrorBody = Type.Union([
  Type.Object({
    code: Type.Literal('WORKSPACE_ACCESS_REQUIRED'),
    message: Type.String(),
    // An optional canonical-member hint; an absent hint never names an arbitrary workspace.
    details: Type.Optional(Type.Object({ workspaceId: Uuid })),
  }),
  Type.Object({
    code: Type.Literal('WORKSPACE_SUSPENDED'),
    message: Type.String(),
    details: WorkspaceSuspendedDetails,
  }),
  Type.Object({
    code: Type.Literal('VALIDATION_FAILED'),
    message: Type.String(),
    details: ValidationDetails,
  }),
  Type.Object({
    code: Type.Literal('FORBIDDEN_WORD'),
    message: Type.String(),
    details: ForbiddenWordDetails,
  }),
  Type.Object({
    code: Type.Literal('LAST_OWNER'),
    message: Type.String(),
    details: Type.Optional(LastOwnerDetails),
  }),
  Type.Object({
    code: Type.Literal('STORAGE_QUOTA_EXCEEDED'),
    message: Type.String(),
    details: Type.Optional(StorageQuotaDetails),
  }),
  Type.Object({
    code: Type.Literal('SETUP_STEP_REFUSED'),
    message: Type.String(),
    details: SetupStepRefusedDetails,
  }),
  Type.Object({
    code: Type.Literal('SETTINGS_CHANGE_FAILED'),
    message: Type.String(),
    details: SettingsChangeFailedDetails,
  }),
  Type.Object({
    code: Type.Literal('SERVER_CHANGE_REFUSED'),
    message: Type.String(),
    details: ServerChangeRefusedDetails,
  }),
  Type.Object({
    code: Type.Literal('CLIENT_TOO_OLD'),
    message: Type.String(),
    details: ClientTooOldDetails,
  }),
  Type.Object({
    code: Type.Literal('PASSWORD_REJECTED'),
    message: Type.String(),
    details: PasswordRejectedDetails,
  }),
  Type.Object({
    code: Type.Literal('PASSWORD_NOT_OFFERED'),
    message: Type.String(),
    details: PasswordNotOfferedDetails,
  }),
  Type.Object({
    code: Type.Literal('EMAIL_CHANGE_NOT_OFFERED'),
    message: Type.String(),
    details: EmailChangeNotOfferedDetails,
  }),
  Type.Object({
    code: Type.Literal('PASSWORD_LINK_REFUSED'),
    message: Type.String(),
    details: PasswordLinkRefusedDetails,
  }),
  Type.Object({
    code: Type.Literal('RATE_LIMITED'),
    message: Type.String(),
    details: Type.Optional(Type.Union([PasswordLinkLimitDetails, PasswordLineDetails])),
  }),
  Type.Object({
    code: Type.Literal('FORBIDDEN'),
    message: Type.String(),
    details: Type.Optional(
      Type.Union([AdministratorRoleDetails, WorkspaceOwnerDetails, WorkspaceDeletionDetails]),
    ),
  }),
  Type.Object({
    code: Type.Literal('STAGE_HAS_OPEN_ITEMS'),
    message: Type.String(),
    details: StageHasOpenItemsDetails,
  }),
  Type.Object({
    code: Type.Literal('DEPTH_LIMIT'),
    message: Type.String(),
    details: DepthLimitDetails,
  }),
  Type.Object({
    code: Type.Literal('CONTAINER_DONE'),
    message: Type.String(),
    details: ContainerDoneDetails,
  }),
  Type.Object({
    code: Type.Literal('WIP_LIMIT_REACHED'),
    message: Type.String(),
    details: WipLimitReachedDetails,
  }),
  Type.Object({
    code: Type.Literal('ITEM_REMINDERS_LIMIT'),
    message: Type.String(),
    details: ItemRemindersLimitDetails,
  }),
  Type.Object({
    code: Type.Literal('LINK_EXISTS'),
    message: Type.String(),
    details: LinkExistsDetails,
  }),
  Type.Object({
    code: Type.Literal('LINK_CYCLE'),
    message: Type.String(),
    details: LinkCycleDetails,
  }),
  Type.Object({
    code: Type.Literal('BLOCKED_BY_OPEN_ITEM'),
    message: Type.String(),
    details: BlockedByOpenItemDetails,
  }),
  Type.Object({
    code: Type.Literal('BLOCKING_LEAD_REQUIRED'),
    message: Type.String(),
    details: BlockingLeadRequiredDetails,
  }),
  Type.Object({
    code: Type.Literal('IDEA_DECISION_CHANGED'),
    message: Type.String(),
    details: IdeaDecisionChangedDetails,
  }),
  Type.Object({
    // Derived, so the codes are listed once. A new code lands here automatically
    // rather than in a second list somebody has to remember to update.
    code: Type.Exclude(
      ErrorCode,
      Type.Union([
        Type.Literal('VALIDATION_FAILED'),
        Type.Literal('WORKSPACE_SUSPENDED'),
        Type.Literal('WORKSPACE_ACCESS_REQUIRED'),
        Type.Literal('FORBIDDEN_WORD'),
        Type.Literal('LAST_OWNER'),
        Type.Literal('STORAGE_QUOTA_EXCEEDED'),
        Type.Literal('SETUP_STEP_REFUSED'),
        Type.Literal('SETTINGS_CHANGE_FAILED'),
        Type.Literal('SERVER_CHANGE_REFUSED'),
        Type.Literal('CLIENT_TOO_OLD'),
        Type.Literal('PASSWORD_REJECTED'),
        Type.Literal('PASSWORD_NOT_OFFERED'),
        Type.Literal('EMAIL_CHANGE_NOT_OFFERED'),
        Type.Literal('PASSWORD_LINK_REFUSED'),
        Type.Literal('RATE_LIMITED'),
        Type.Literal('FORBIDDEN'),
        Type.Literal('STAGE_HAS_OPEN_ITEMS'),
        Type.Literal('DEPTH_LIMIT'),
        Type.Literal('CONTAINER_DONE'),
        Type.Literal('WIP_LIMIT_REACHED'),
        Type.Literal('ITEM_REMINDERS_LIMIT'),
        Type.Literal('LINK_EXISTS'),
        Type.Literal('LINK_CYCLE'),
        Type.Literal('BLOCKED_BY_OPEN_ITEM'),
        Type.Literal('BLOCKING_LEAD_REQUIRED'),
        Type.Literal('IDEA_DECISION_CHANGED'),
      ]),
    ),
    message: Type.String(),
  }),
]);
export type AppErrorBody = Static<typeof AppErrorBody>;

/** The wire shape. One envelope, always. (`API.md` §1) */
export const ErrorResponse = Type.Object({ error: AppErrorBody });
export type ErrorResponse = Static<typeof ErrorResponse>;

/**
 * `MESSAGE_ID_CONFLICT` deliberately carries no detail: the response must not
 * confirm anything about the row it collided with, or a send becomes an
 * existence oracle. (D-33)
 */
export const statusFor = (code: ErrorCode): HttpStatus => ERROR_STATUS[code];
