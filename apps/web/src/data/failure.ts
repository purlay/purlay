/**
 * What went wrong, in words a person can act on — one mapping for every place a request
 * can fail on a screen.
 *
 * Each call site used to have its own `catch` and its own sentence, and most had one
 * sentence for everything: "it failed". That says the same to someone who is offline, to
 * someone whose channel was removed and to someone whose session ended, and only the
 * first can fix it by trying again. The codes the API speaks are a closed set (D-47), so
 * the mapping is a table the compiler checks, not a habit.
 *
 * Two of the causes are the client's own and have no server code: a send that got no
 * answer in time (`TIMEOUT`) and a failure nobody described (`UNKNOWN`). The server's own
 * `message` is deliberately not shown: it is English, it is written for a log, and
 * `VALIDATION_FAILED`'s fields — the one place it names what the person typed — are read
 * by the form that sent them.
 */
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import type { BlockingLeadRequiredDetails } from '@purlay/types';
import { useI18n } from '../i18n/i18n-provider';
import { isApiError, type ApiErrorCode } from './errors';
import { keys } from './keys';
import { workspaceAccessRequired } from './access-change';

export type FailureCode = ApiErrorCode | 'TIMEOUT' | 'UNKNOWN';

/** The sentences, none of which has a placeholder — so a key is enough to say one. */
export type FailureKey =
  | 'failure.workspaceSuspended'
  | 'failure.network'
  | 'failure.session'
  | 'failure.reauthenticate'
  | 'failure.twoFactor'
  | 'failure.notAMember'
  | 'failure.gone'
  | 'failure.slow'
  | 'failure.tooLarge'
  | 'failure.refused'
  | 'failure.deletionStarted'
  | 'failure.workItemsLimit'
  | 'failure.projectsLimit'
  | 'failure.projectItemsLimit'
  | 'failure.trashLimit'
  | 'failure.projectShapeLimit'
  | 'failure.typeInUse'
  | 'failure.statusInUse'
  | 'failure.stageHasOpenItems'
  | 'failure.containerDone'
  | 'failure.projectArchived'
  | 'failure.blockingReopen'
  | 'failure.blockingReopenNoLead'
  | 'failure.blockingMove'
  | 'failure.blockingMoveNoLead'
  | 'failure.blockingDelete'
  | 'failure.blockingDeleteNoLead'
  | 'failure.blockingUnlink'
  | 'failure.blockingUnlinkNoLead'
  | 'failure.depthLimit'
  | 'failure.wipLimit'
  | 'failure.workItemChanged'
  | 'failure.referencedItemBusy'
  | 'failure.commentsLimit'
  | 'failure.followersLimit'
  | 'failure.savedLimit'
  | 'failure.pinsLimit'
  | 'failure.bookmarksLimit'
  | 'failure.githubFeedsLimit'
  | 'failure.githubFeedExists'
  | 'failure.incomingWebhooksLimit'
  | 'failure.incomingWebhookMade'
  | 'failure.webhookIdConflict'
  | 'failure.outgoingWebhooksLimit'
  | 'failure.githubUnavailable'
  | 'failure.githubNotConnected'
  | 'failure.githubAuthorization'
  | 'failure.incidentOpen'
  | 'failure.incidentResolved'
  | 'failure.incidentRespondersLimit'
  | 'failure.incidentPostmortemChanged'
  | 'failure.onlyAdminsPost'
  | 'failure.personBlocked'
  | 'failure.conversationUnavailable'
  | 'failure.channelGroupName'
  | 'failure.channelGroupLimit'
  | 'failure.forbiddenWord'
  | 'failure.forbiddenWordsLimit'
  | 'failure.passwordNotOffered'
  | 'failure.workspaceAccess'
  | 'failure.workspaceSecurityChanged'
  | 'failure.workspaceSecurityNotReady'
  | 'failure.workspaceProvisioningChanged'
  | 'failure.workspaceProvisioningNotReady'
  | 'failure.workspaceMembershipManaged'
  | 'failure.workspaceMfaMissing'
  | 'failure.workspaceMfaInvalid'
  | 'failure.workspaceMfaLocked'
  | 'failure.reportsLimit'
  | 'failure.reportDecided'
  | 'failure.reportActionNotDone'
  | 'failure.generic';
// A personal heading's name and cap can be corrected in its form.

/**
 * Why a send can fail without the server ever having it: no answer at all from the HTTP door — the
 * network, or a proxy's 502/503/504 while the API is down. Such a send is still pending in truth, and
 * a reconnect sends it again (`ARCHITECTURE.md` §5.3). What the server refused, and a send without an
 * answer yet — already asked again over HTTP — stay failed for the person: §5.3's "Retry" is theirs. The
 * engine resends these, and a failed row says so in place of asking the person to (#685): one set, so
 * the two cannot disagree.
 */
export const UNREACHED: ReadonlySet<FailureCode> = new Set<FailureCode>(['NETWORK']);

/** The code of whatever was thrown; anything that is not an `ApiError` is a failure nobody described. */
export const codeOf = (error: unknown): FailureCode => (isApiError(error) ? error.code : 'UNKNOWN');

/**
 * What a project refuses of its own parts: its labels (D-439), its fields (D-457), its item templates (D-516), its items that repeat
 * (D-521) and a person's reminders on its items (D-522). The screens that change them say each in words of its own; anywhere else it is one refusal.
 */
const PROJECT_PART_REFUSALS = [
  'LABELS_LIMIT',
  'LABEL_NAME_TAKEN',
  'LABELS_CHANGED',
  'FIELDS_LIMIT',
  'FIELD_OPTIONS_LIMIT',
  'FIELD_NAME_TAKEN',
  'FIELD_OPTION_NAME_TAKEN',
  'FIELDS_CHANGED',
  'FIELD_OPTIONS_CHANGED',
  'ITEM_TEMPLATES_LIMIT',
  'ITEM_TEMPLATE_NAME_TAKEN',
  'ITEM_TEMPLATE_CHANGED',
  'ITEM_TEMPLATE_UNREADABLE',
  'ITEM_REPEATS_LIMIT',
  'ITEM_REPEAT_CHANGED',
  'ITEM_REPEAT_UNREADABLE',
  'ITEM_HAS_REPEAT',
  'ITEM_REMINDERS_LIMIT',
] as const satisfies readonly FailureCode[];
type ProjectPartRefusal = (typeof PROJECT_PART_REFUSALS)[number];

export const isProjectPartRefusal = (code: FailureCode): code is ProjectPartRefusal =>
  (PROJECT_PART_REFUSALS as readonly FailureCode[]).includes(code);

/** What a channel refuses of making a webhook (D-245, D-312), and the sentence of each; nothing else is refused so. */
const WEBHOOK_REFUSALS = {
  INCOMING_WEBHOOKS_LIMIT: 'failure.incomingWebhooksLimit',
  OUTGOING_WEBHOOKS_LIMIT: 'failure.outgoingWebhooksLimit',
  INCOMING_WEBHOOK_MADE: 'failure.incomingWebhookMade',
  WEBHOOK_ID_CONFLICT: 'failure.webhookIdConflict',
} as const satisfies Partial<Record<FailureCode, FailureKey>>;
type WebhookRefusal = keyof typeof WEBHOOK_REFUSALS;

export const isWebhookRefusal = (code: FailureCode): code is WebhookRefusal =>
  Object.hasOwn(WEBHOOK_REFUSALS, code);

/** What is refused of a change of one's own address (D-565), and the sentence of each where its own screen has no better one. */
const EMAIL_CHANGE_REFUSALS = {
  EMAIL_CHANGE_NOT_FOUND: 'failure.gone',
  EMAIL_CHANGE_SESSION_NEEDED: 'failure.refused',
  EMAIL_CHANGE_NOT_OFFERED: 'failure.refused',
} as const satisfies Partial<Record<FailureCode, FailureKey>>;
type EmailChangeRefusal = keyof typeof EMAIL_CHANGE_REFUSALS;

export const isEmailChangeRefusal = (code: FailureCode): code is EmailChangeRefusal =>
  Object.hasOwn(EMAIL_CHANGE_REFUSALS, code);

/** What is refused of a passkey (D-566), and the sentence of each where its own screen has no better one. */
const PASSKEY_REFUSALS = {
  PASSKEY_NOT_FOUND: 'failure.gone',
  PASSKEY_NOT_OFFERED: 'failure.refused',
  PASSKEY_NOT_ADDED: 'failure.refused',
  PASSKEYS_LIMIT: 'failure.refused',
} as const satisfies Partial<Record<FailureCode, FailureKey>>;
type PasskeyRefusal = keyof typeof PASSKEY_REFUSALS;

export const isPasskeyRefusal = (code: FailureCode): code is PasskeyRefusal =>
  Object.hasOwn(PASSKEY_REFUSALS, code);

/** Which sentence says it. Exhaustive: a new server code is a compile error until it is placed. */
export const failureKey = (code: FailureCode): FailureKey => {
  if (isProjectPartRefusal(code)) return 'failure.refused';
  if (isWebhookRefusal(code)) return WEBHOOK_REFUSALS[code];
  if (isEmailChangeRefusal(code)) return EMAIL_CHANGE_REFUSALS[code];
  if (isPasskeyRefusal(code)) return PASSKEY_REFUSALS[code];
  switch (code) {
    case 'WORKSPACE_ACCESS_REQUIRED':
      return 'failure.workspaceAccess';
    case 'WORKSPACE_SECURITY_CHANGED':
      return 'failure.workspaceSecurityChanged';
    case 'WORKSPACE_SECURITY_NOT_READY':
      return 'failure.workspaceSecurityNotReady';
    case 'WORKSPACE_PROVISIONING_CHANGED':
    case 'WORKSPACE_DIRECTORY_CHANGED':
      return 'failure.workspaceProvisioningChanged';
    case 'WORKSPACE_PROVISIONING_NOT_READY':
    case 'WORKSPACE_DIRECTORY_NOT_READY':
      return 'failure.workspaceProvisioningNotReady';
    case 'WORKSPACE_MEMBERSHIP_MANAGED':
      return 'failure.workspaceMembershipManaged';
    case 'WORKSPACE_ACCESS_SOURCE_NOT_FOUND':
    case 'WORKSPACE_ACCESS_ROLE_NOT_FOUND':
    case 'WORKSPACE_ACCESS_GROUP_NOT_FOUND':
    case 'WORKSPACE_ACCESS_GRANT_NOT_FOUND':
    case 'WORKSPACE_DIRECTORY_NOT_FOUND':
      return 'failure.gone';
    case 'WORKSPACE_MFA_NOT_FOUND':
      return 'failure.workspaceMfaMissing';
    case 'WORKSPACE_MFA_INVALID':
      return 'failure.workspaceMfaInvalid';
    case 'WORKSPACE_MFA_LOCKED':
      return 'failure.workspaceMfaLocked';

    case 'REPORTS_LIMIT':
      return 'failure.reportsLimit';
    case 'REPORT_DECIDED':
      return 'failure.reportDecided';
    case 'REPORT_ACTION_NOT_DONE':
      return 'failure.reportActionNotDone';

    case 'NETWORK':
    case 'TIMEOUT':
      return 'failure.network';
    case 'UNAUTHENTICATED':
      return 'failure.session';
    // Erasing an account wants a sign-in from the last minutes (D-139 §5).
    case 'REAUTHENTICATION_REQUIRED':
      return 'failure.reauthenticate';
    // The server holds the person back until their second step is on (D-239).
    case 'TWO_FACTOR_REQUIRED':
      return 'failure.twoFactor';
    // Writing in a public channel the person has not joined: the way on is Join (D-156).
    case 'NOT_A_CHANNEL_MEMBER':
      return 'failure.notAMember';
    // A new message in an announcement channel from a member: the way on is a thread (D-243).
    case 'ONLY_ADMINS_POST':
      return 'failure.onlyAdminsPost';
    case 'PERSON_BLOCKED':
      return 'failure.personBlocked';
    case 'CONVERSATION_UNAVAILABLE':
      return 'failure.conversationUnavailable';
    case 'WORKSPACE_SUSPENDED':
      return 'failure.workspaceSuspended';
    case 'FORBIDDEN':
    case 'ROUTE_NOT_FOUND':
    case 'WORKSPACE_NOT_FOUND':
    case 'CHANNEL_NOT_FOUND':
    case 'REPORT_NOT_FOUND':
    case 'SCHEDULED_MESSAGE_NOT_FOUND':
    case 'MESSAGE_NOT_FOUND':
    case 'BOOKMARK_NOT_FOUND':
    case 'MESSAGE_VERSION_NOT_FOUND':
    case 'WORK_ITEM_NOT_FOUND':
    case 'COMMENT_NOT_FOUND':
    case 'SAVED_VIEW_NOT_FOUND':
    case 'LINK_NOT_FOUND':
    case 'LABEL_NOT_FOUND':
    case 'FIELD_NOT_FOUND':
    case 'FIELD_OPTION_NOT_FOUND':
    case 'ITEM_TEMPLATE_NOT_FOUND':
    case 'ITEM_REPEAT_NOT_FOUND':
    case 'ITEM_REMINDER_NOT_FOUND':
    case 'IDEA_NOT_FOUND':
    case 'PROJECT_NOT_FOUND':
    case 'TEMPLATE_NOT_FOUND':
    case 'USER_NOT_FOUND':
    case 'ATTACHMENT_NOT_FOUND':
    case 'SESSION_NOT_FOUND':
    case 'IDENTITY_NOT_LINKED':
    case 'INVITATION_NOT_FOUND':
    case 'EXPORT_NOT_FOUND':
    case 'SIGN_IN_LINK_NOT_FOUND':
    case 'PASSWORD_RESET_NOT_FOUND':
    case 'PASSWORD_LINK_NOT_FOUND':
    case 'NATIVE_CODE_NOT_FOUND':
    case 'GITHUB_FEED_NOT_FOUND':
    case 'INCOMING_WEBHOOK_NOT_FOUND':
    case 'OUTGOING_WEBHOOK_NOT_FOUND':
    case 'INCIDENT_NOT_FOUND':
    case 'IMAGE_NOT_AVAILABLE':
      return 'failure.gone';
    case 'RATE_LIMITED':
      return 'failure.slow';
    case 'PAYLOAD_TOO_LARGE':
    case 'LENGTH_REQUIRED':
    case 'STORAGE_QUOTA_EXCEEDED':
    case 'IMAGE_TOO_LARGE':
      return 'failure.tooLarge';
    case 'IMAGE_UNREADABLE':
      return 'failure.refused';
    case 'SAVED_LIMIT':
      return 'failure.savedLimit';
    case 'WORK_ITEMS_LIMIT':
      return 'failure.workItemsLimit';
    case 'PROJECTS_LIMIT':
      return 'failure.projectsLimit';
    case 'PROJECT_ITEMS_LIMIT':
      return 'failure.projectItemsLimit';
    case 'TRASH_LIMIT':
      return 'failure.trashLimit';
    case 'PROJECT_SHAPE_LIMIT':
      return 'failure.projectShapeLimit';
    case 'TYPE_IN_USE':
      return 'failure.typeInUse';
    case 'STATUS_IN_USE':
      return 'failure.statusInUse';
    case 'STAGE_HAS_OPEN_ITEMS':
      return 'failure.stageHasOpenItems';
    case 'CONTAINER_DONE':
      return 'failure.containerDone';
    case 'DEPTH_LIMIT':
      return 'failure.depthLimit';
    case 'WIP_LIMIT_REACHED':
      return 'failure.wipLimit';
    case 'WORK_ITEM_CHANGED':
      return 'failure.workItemChanged';
    case 'REFERENCED_ITEM_BUSY':
      return 'failure.referencedItemBusy';
    // A write in an archived project, refused before its body is read (D-371): the way on is its restore.
    case 'PROJECT_ARCHIVED':
      return 'failure.projectArchived';
    case 'COMMENTS_LIMIT':
      return 'failure.commentsLimit';
    case 'FOLLOWERS_LIMIT':
      return 'failure.followersLimit';
    case 'PINS_LIMIT':
      return 'failure.pinsLimit';
    case 'BOOKMARKS_LIMIT':
      return 'failure.bookmarksLimit';
    case 'GITHUB_FEEDS_LIMIT':
      return 'failure.githubFeedsLimit';
    case 'GITHUB_FEED_EXISTS':
      return 'failure.githubFeedExists';
    case 'GITHUB_UNAVAILABLE':
      return 'failure.githubUnavailable';
    case 'GITHUB_NOT_CONNECTED':
      return 'failure.githubNotConnected';
    case 'GITHUB_AUTHORIZATION_REQUIRED':
      return 'failure.githubAuthorization';
    case 'INCIDENT_OPEN':
      return 'failure.incidentOpen';
    case 'INCIDENT_RESOLVED':
      return 'failure.incidentResolved';
    case 'INCIDENT_RESPONDERS_LIMIT':
      return 'failure.incidentRespondersLimit';
    case 'INCIDENT_POSTMORTEM_CHANGED':
      return 'failure.incidentPostmortemChanged';
    // A workspace's deletion taken back too late: the erasure has begun (D-242).
    case 'WORKSPACE_DELETION_STARTED':
      return 'failure.deletionStarted';
    case 'TOO_MANY_PENDING_UPLOADS':
    case 'ATTACHMENT_ID_CONFLICT':
    case 'LAST_OWNER':
    case 'EXPORT_IN_PROGRESS':
    case 'SCHEDULED_MESSAGE_SENT':
    case 'SCHEDULED_MESSAGE_LIMIT':
    case 'LAST_CHANNEL_MEMBER':
    // Said by the dialog that removes a way to sign in, in words of its own (D-507).
    case 'LAST_WAY_IN':
    // Said in words of its own by the channel's retention form (D-225); anywhere else, refused.
    case 'RETENTION_TOO_SHORT':
    // Saved views (D-377): the bar that says them in words of their own is built with the views' screens.
    case 'SAVED_VIEWS_LIMIT':
    case 'SAVED_VIEW_NAME_TAKEN':
    case 'SAVED_VIEW_CHANGED':
    // Links between items (plan G2): the panel that says them in words of their own is built with G2's screens.
    case 'LINK_EXISTS':
    case 'LINK_CYCLE':
    case 'WAIT_GRAPH_TOO_LARGE':
    case 'LINKS_LIMIT':
    case 'BLOCKED_BY_OPEN_ITEM':
    case 'BLOCKING_LEAD_REQUIRED':
    // Item templates (D-516): the window that uses one says it in words of its own, and sends again under a new id.
    case 'WORK_ITEM_ID_REUSED':
    // Fikirler (D-450): the capture, the decision bar and the toast that say them in words of their own are built with the
    // ideas' screens.
    case 'IDEA_ID_REUSED':
    case 'IDEA_DECIDERS_ONLY':
    case 'IDEA_DECISION_CHANGED':
    case 'IDEA_STATE_CONFLICT':
    case 'IDEA_UNDO_UNAVAILABLE':
    case 'IDEA_ALREADY_CONVERTED':
    case 'IDEAS_LIMIT':
    // GitHub for ideas' work (D-454): the step that says them in words of its own is built with its screens.
    case 'WORK_ITEM_NOT_IDEA_WORK':
    case 'WORK_ITEM_GITHUB_LINKED':
    case 'GITHUB_WORK_LINKED_ELSEWHERE':
    // A private channel's or a direct message's message (D-460): its menu never offers it, so only a stale page meets it.
    case 'IDEA_SOURCE_NOT_PUBLIC':
    case 'VALIDATION_FAILED':
    case 'INVALID_MESSAGE_ID':
    case 'UNSUPPORTED_MEDIA_TYPE':
    case 'THREAD_NOT_RESOLVABLE':
    case 'COMPANY_IDENTITY_NOT_FOUND':
    case 'COMPANY_IDENTITY_CHANGED':
    case 'COMPANY_IDENTITY_NOT_READY':
    case 'COMPANY_IDENTITY_LIMIT':
    case 'WORKSPACE_SLUG_TAKEN':
    // A server administrator's grant (D-289): said by the console in words of its own, refused anywhere else.
    case 'MODULE_REQUIRES':
    case 'PEERS_BEHIND':
    case 'CHANNEL_NAME_TAKEN':
    case 'CHANNEL_GROUP_NOT_FOUND':
    case 'KNOWLEDGE_CONFLICT':
    case 'SAVED_SEARCH_NOT_FOUND':
    case 'SAVED_SEARCH_LIMIT':
    case 'MESSAGE_ID_CONFLICT':
    case 'GITHUB_REQUEST_CONFLICT':
    case 'INCIDENT_ID_CONFLICT':
    case 'ACCOUNT_EMAIL_CONFLICT':
    // The console says these in words of its own, beside the account or the address typed (D-503).
    case 'PASSWORD_LINK_REFUSED':
    case 'EMAIL_TAKEN':
    // A lost race on the GitHub id's index, said by the callback as `failed` (D-179).
    case 'GITHUB_ACCOUNT_TAKEN':
      return 'failure.refused';
    case 'PASSWORD_NOT_OFFERED':
      return 'failure.passwordNotOffered';
    case 'CHANNEL_GROUP_NAME_TAKEN':
      return 'failure.channelGroupName';
    case 'CHANNEL_GROUP_LIMIT':
      return 'failure.channelGroupLimit';
    case 'FORBIDDEN_WORD':
      return 'failure.forbiddenWord';
    case 'FORBIDDEN_WORDS_LIMIT':
      return 'failure.forbiddenWordsLimit';
    case 'DATABASE_UNAVAILABLE':
    case 'FACT_BACKLOG_FULL':
    case 'REQUEST_TIMEOUT':
    case 'STORAGE_UNAVAILABLE':
    case 'PUSH_UNAVAILABLE':
    case 'EMAIL_SIGN_IN_UNAVAILABLE':
    case 'PASSWORD_RESET_UNAVAILABLE':
    case 'PASSWORD_REJECTED':
    // The setup's own: its screens say each in words of their own (`UX.md` §11); anywhere else, generic.
    case 'SETUP_UNAVAILABLE':
    case 'SETUP_LOCKED':
    case 'SETUP_STEP_REFUSED':
    case 'SETTINGS_CHANGE_FAILED':
    case 'SERVER_CHANGE_REFUSED':
    case 'ADMIN_LINK_NOT_FOUND':
    // The stop page says it in words of its own (D-240).
    case 'MAIL_LINK_NOT_FOUND':
    // Said to an installed client by its header, which the web client never sends (D-186).
    case 'CLIENT_TOO_OLD':
    // GitHub's answers, never a person's: no screen calls the webhook (D-134 §4).
    case 'WEBHOOK_SIGNATURE_INVALID':
    case 'GITHUB_REPOSITORY_MISMATCH':
    case 'INTERNAL':
    case 'MALFORMED':
    case 'UNKNOWN':
      return 'failure.generic';
  }
};

/**
 * A 401 on an action is the session ending, not a reason to keep pressing the button: the
 * identity is asked for again, so the session gate takes over and the person is taken to
 * sign in. A `TWO_FACTOR_REQUIRED` is the same move: the identity read again says the person must
 * turn on two-step verification, and the gate shows them only that (D-239).
 */
const refreshSession = (client: QueryClient): void => {
  void client.invalidateQueries({ queryKey: keys.me });
};

/**
 * What a block's refusal says (`BLOCKING_LEAD_REQUIRED`, D-378): which change only the lead whose work it holds may make, and
 * who that is; with no lead (or in no project), an owner or an admin alone.
 */
const blockingLeadKey = (details: BlockingLeadRequiredDetails): FailureKey => {
  switch (details.act) {
    case 'reopen':
      return details.leadless ? 'failure.blockingReopenNoLead' : 'failure.blockingReopen';
    case 'move':
      return details.leadless ? 'failure.blockingMoveNoLead' : 'failure.blockingMove';
    case 'delete':
      return details.leadless ? 'failure.blockingDeleteNoLead' : 'failure.blockingDelete';
    case 'unlink':
      return details.leadless ? 'failure.blockingUnlinkNoLead' : 'failure.blockingUnlink';
  }
};

/** The sentence for a failure, in the language the person reads, with the 401 consequence applied. */
export const useDescribeFailure = (): ((error: unknown) => string) => {
  const { t } = useI18n();
  const client = useQueryClient();
  return useCallback(
    (error: unknown): string => {
      const code = codeOf(error);
      if (isApiError(error) && code === 'WORKSPACE_ACCESS_REQUIRED' && error.workspaceId !== null)
        workspaceAccessRequired(client, error.workspaceId);
      if (code === 'UNAUTHENTICATED' || code === 'TWO_FACTOR_REQUIRED') refreshSession(client);
      if (isApiError(error) && error.blockingLead !== null)
        return t(blockingLeadKey(error.blockingLead));
      if (isApiError(error) && error.forbiddenWord !== null)
        return t('failure.forbiddenWordNamed', { word: error.forbiddenWord });
      return t(failureKey(code));
    },
    [t, client],
  );
};
