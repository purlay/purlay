/**
 * What becomes of each thing that runs by itself, and of each frame a client sends, while a workspace is suspended (D-569). The
 * jobs, the workers, the repeating timers and the frames are read from the source (`suspension-doors.test.ts`), so a new one is
 * not served before it is decided here: it stands still or refuses, and a test by that name shows it, or it goes on and says why.
 *
 * `owed` is what a later part of #2518 still brings. `bun run release` refuses while one is left: a workspace could be suspended
 * and its reminders deleted meanwhile.
 */
export type Door =
  | { readonly test: string; readonly in: string }
  | { readonly goesOn: string }
  | { readonly owed: 'piece 4' | 'piece 5' | 'piece 6'; readonly what: string };

const MISSED_MAIL = 'apps/api/src/features/chat/notifications/missed-mail.integration.test.ts';
const EXPORTS = 'apps/api/src/ingress/http/exports.integration.test.ts';
const SOCKETS = 'apps/api/src/ingress/ws/workspace-suspension.integration.test.ts';

/** `modules/jobs/schedule.ts`. */
export const JOBS: Readonly<Record<string, Door>> = {
  'mail:missed': {
    test: 'missed mail of a suspended workspace waits, and the letters of the person’s other workspaces go on',
    in: MISSED_MAIL,
  },
  'deliver:webhooks': {
    test: 'nothing is sent out of a suspended workspace, another’s goes in the same pass, and what waited goes after the lift',
    in: 'apps/api/src/features/chat/integrations/outgoing-webhooks.integration.test.ts',
  },
  'purge:trash': {
    test: 'is kept whole however long it is suspended, and for a week after the lift, while another’s goes in the same run',
    in: 'apps/api/src/features/projects/http/trash-purge-job.integration.test.ts',
  },
  'purge:retention': {
    test: 'a suspension that comes while a night’s purge goes on ends it at the next batch, and the trail says what had gone',
    in: 'apps/api/src/features/chat/messages/retention-purge.integration.test.ts',
  },
  'mail:reports': {
    test: 'a report of a suspended workspace is mailed to the server’s administrator alone, and to its own people after the lift',
    in: 'apps/api/src/features/chat/reports/reports.integration.test.ts',
  },
  'sweep:guest-expiry': {
    test: 'nothing of an ended guest’s is deleted while the workspace is suspended, nor for a week after the lift, while another’s is',
    in: 'apps/api/src/features/chat/channels/guest-expiry.integration.test.ts',
  },
  'sweep:inbox': {
    test: 'no notice of a suspended workspace is deleted by age, nor for a week after the lift, while another’s go in the same run',
    in: 'apps/api/src/modules/inbox/sweep.integration.test.ts',
  },
  'sweep:reports': {
    test: 'no report of a suspended workspace is deleted by age, nor for a week after the lift, while another’s go',
    in: 'apps/api/src/features/chat/reports/reports.integration.test.ts',
  },
  'sweep:webhook-deliveries': {
    goesOn: 'a log of calls, whose payloads are kept for a short time on purpose',
  },
  'sweep:exports': { goesOn: 'an archive’s end was promised, and one can be asked for again' },
  'sweep:link-previews': { goesOn: 'a cache of no workspace' },
  'sweep:github-deliveries': { goesOn: 'ids against a second delivery, older than GitHub repeats' },
  'sweep:email-sign-ins': { goesOn: 'about persons' },
  'sweep:sessions': { goesOn: 'about persons' },
  'mail:waiting': { goesOn: 'about accounts that wait for approval' },
  'sweep:deletions': { goesOn: 'the rows are gone already; it asks the store again' },
  'sweep:outbox': { goesOn: 'facts expire by their own age' },
  'sweep:orphans': { goesOn: 'an unsent upload belongs to no message' },
  'reconcile:storage': { goesOn: 'it only counts' },
  'purge:workspaces': { goesOn: 'it takes only what was asked to be deleted' },
};

/** What the modules run beside the requests, by the name on each one's slot. */
export const WORKERS: Readonly<Record<string, Door>> = {
  'deliver:scheduled': {
    test: 'a message of a suspended workspace waits untouched however long, a failed one is kept, and another’s is sent',
    in: 'apps/api/src/features/chat/scheduled/scheduled.integration.test.ts',
  },
  'deliver:reminders': {
    test: 'a reminder of a suspended workspace waits instead of being deleted, and is told once after the lift',
    in: 'apps/api/src/features/chat/reminders/reminders.integration.test.ts',
  },
  'deliver:urgent-repeats': {
    test: 'an urgent message of a suspended workspace is not repeated, another workspace’s is',
    in: 'apps/api/src/features/chat/notifications/urgent-repeats.integration.test.ts',
  },
  'make:repeats': {
    test: 'nothing is made in a workspace suspended between the listing and its visit, and after 31 days one item is, not 31',
    in: 'apps/api/src/features/projects/http/item-repeat-worker.integration.test.ts',
  },
  'deliver:item-reminders': {
    test: 'a workspace suspended between the listing and its visit keeps its reminder, another’s is told, and it is once lifted',
    in: 'apps/api/src/features/projects/http/item-reminder-worker.integration.test.ts',
  },
  'check:dates': {
    test: 'a workspace suspended between the listing and its visit gets no health line, another does, and it does once lifted',
    in: 'apps/api/src/features/projects/http/date-check-worker.integration.test.ts',
  },
  'return:later': {
    test: 'an idea of a workspace suspended between the listing and its visit does not come back, another’s does, and it does once lifted',
    in: 'apps/api/src/features/projects/http/idea-return-worker.integration.test.ts',
  },
  'sweep:github-operations': {
    test: 'nothing of a workspace suspended between the listing and its visit is swept, another’s is, and it is once lifted',
    in: 'apps/api/src/features/projects/http/github-operations-sweep-worker.integration.test.ts',
  },
  'index:shared-links': { goesOn: 'an index, which tells nobody' },
  'outbox:consume': { goesOn: 'facts expire, and the other module would stay wrong' },
};

/** The files that start a timer that repeats. */
export const TIMERS: Readonly<Record<string, Door>> = {
  'modules/push/sender.ts': {
    test: 'a device is sent nothing more once its workspace is suspended while its push waited',
    in: 'apps/api/src/modules/push/sender.integration.test.ts',
  },
  'modules/export/requests.ts': {
    test: 'an export under way when its workspace is suspended says so, and the archive goes',
    in: EXPORTS,
  },
  'platform/suspended-modules.ts': { goesOn: 'the modules of the whole server' },
  'platform/tracing.ts': { goesOn: 'it holds nothing of a workspace' },
};

/** What a client may send on its socket (`ClientFrame`). */
export const FRAMES: Readonly<Record<string, Door>> = {
  ACTIVE: { test: 'ACTIVE is refused with the reason', in: SOCKETS },
  SUBSCRIBE: { test: 'SUBSCRIBE finds no channel', in: SOCKETS },
  MESSAGE_SEND: { test: 'MESSAGE_SEND finds no channel, and writes nothing', in: SOCKETS },
  TYPING: { test: 'TYPING is told to nobody', in: SOCKETS },
  UNSUBSCRIBE: { goesOn: 'it only lets go' },
  PING: { goesOn: 'it names no workspace' },
};

/** What no register names: found by reading, and owed by name. */
export const BESIDES: Readonly<Record<string, Door>> = {
  'the directory (SCIM)': {
    test: 'a suspended workspace’s directory is told to come back, reading too, and what it asked is done after the lift',
    in: 'apps/api/src/modules/workspaces/directory/native-auth.integration.test.ts',
  },
  'the GitHub App’s webhook': {
    goesOn:
      'access ends when GitHub says it does, and a card is a row GitHub does not send twice: applied and answered 200 (`github-work.integration.test.ts`)',
  },
  'a scheduled message whose time passed meanwhile': {
    test: 'a scheduled message whose time passed during a suspension is not sent at the lift, and its author may send it',
    in: 'apps/api/src/features/chat/scheduled/scheduled.integration.test.ts',
  },
  'incoming webhooks and GitHub feeds': {
    test: 'a hook of a suspended workspace is not found, as of a deleted one, and posts again once it is lifted',
    in: 'apps/api/src/features/chat/integrations/incoming-webhooks.integration.test.ts',
  },
  'the company sign-in’s page': {
    test: 'a workspace suspended while the provider answers: nobody is signed in, nothing of a first use is kept, and the reason is not said',
    in: 'apps/api/src/modules/workspaces/directory/native-auth.integration.test.ts',
  },
  'notices marked read by their id': {
    test: 'a notice of a suspended workspace is not marked read by its id, another workspace’s in the same request is',
    in: 'apps/api/src/features/chat/notifications/notifications.integration.test.ts',
  },
  // The web's words for it are held by `scheduled-list.test.tsx`: a file of the web is not named here, for the suites that
  // leave the web out would not run again when it changes.
  'the reason on a failed scheduled message': {
    test: 'a scheduled message whose time passed during a suspension is not sent at the lift, and its author may send it',
    in: 'apps/api/src/features/chat/scheduled/scheduled.integration.test.ts',
  },
  'the administrator’s deletion': {
    owed: 'piece 4',
    what: 'asked for and taken back from the console; the purge empties the reason too',
  },
  'the console’s page': { owed: 'piece 5', what: 'the act, its question and the filter' },
  'the member’s page': {
    owed: 'piece 6',
    what: 'why it is closed, another workspace to open, and the last owner told whom to ask',
  },
};
