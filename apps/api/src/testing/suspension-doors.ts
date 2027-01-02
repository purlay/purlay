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
  | { readonly owed: 'piece 3' | 'piece 4' | 'piece 5' | 'piece 6'; readonly what: string };

const MISSED_MAIL = 'apps/api/src/features/chat/notifications/missed-mail.integration.test.ts';
const EXPORTS = 'apps/api/src/ingress/http/exports.integration.test.ts';
const SOCKETS = 'apps/api/src/ingress/ws/workspace-suspension.integration.test.ts';
const byItsCondition = (what: string): Door => ({
  owed: 'piece 3',
  what: `${what}; its condition is there, the test is not`,
});

/** `modules/jobs/schedule.ts`. */
export const JOBS: Readonly<Record<string, Door>> = {
  'mail:missed': {
    test: 'missed mail of a suspended workspace waits, and the letters of the person’s other workspaces go on',
    in: MISSED_MAIL,
  },
  'deliver:webhooks': byItsCondition('nothing is sent out'),
  'purge:trash': byItsCondition('the trash is kept, and for a week after the lift'),
  'purge:retention': {
    owed: 'piece 3',
    what: 'each batch asks again, not the list alone: one that has begun goes on deleting',
  },
  'mail:reports': {
    owed: 'piece 3',
    what: 'the letter goes to the server’s administrator alone (`waitingFor` and the choice of people)',
  },
  'sweep:guest-expiry': {
    owed: 'piece 3',
    what: 'nothing of an ended guest’s is deleted while nobody can extend them',
  },
  'sweep:inbox': {
    test: 'no notice of a suspended workspace is deleted by age, nor for a week after the lift, while another’s go in the same run',
    in: 'apps/api/src/modules/inbox/sweep.integration.test.ts',
  },
  'sweep:reports': { owed: 'piece 3', what: 'no report is deleted by age' },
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
    owed: 'piece 3',
    what: 'a scheduled message waits instead of failing, and a failed one is not removed after 30 days',
  },
  'deliver:reminders': {
    owed: 'piece 3',
    what: 'a message’s reminder waits instead of being deleted',
  },
  'deliver:urgent-repeats': byItsCondition('an urgent message is not repeated'),
  'make:repeats': byItsCondition('no item is made'),
  'deliver:item-reminders': {
    owed: 'piece 3',
    what: '`tellBatch` asks again: a suspension after the listing uses the reminder up',
  },
  'check:dates': { owed: 'piece 3', what: '`inWorkspace` asks again, after the listing' },
  'return:later': { owed: 'piece 3', what: '`inWorkspace` asks again, after the listing' },
  'sweep:github-operations': {
    owed: 'piece 3',
    what: '`inWorkspace` asks again, after the listing',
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
    owed: 'piece 3',
    what: '503, reads too, so that the directory asks again; it asks nothing of the suspension today',
  },
  'the GitHub App’s webhook': {
    owed: 'piece 3',
    what: 'it asks nothing of the suspension today: what GitHub tells of an item or of the connection is decided and tested',
  },
  'a scheduled message whose time passed meanwhile': {
    owed: 'piece 3',
    what: 'it is not sent at the lift: it fails with WORKSPACE_SUSPENDED, and its author may send it then',
  },
  'incoming webhooks and GitHub feeds': byItsCondition('404, as of a deleted one'),
  'the company sign-in’s page': {
    owed: 'piece 3',
    what: 'the callback’s refusal in words; no session is made already',
  },
  'notices marked read by their id': {
    owed: 'piece 3',
    what: '`notifications.ts` marks them without asking the workspace',
  },
  'the reason on a failed scheduled message': { owed: 'piece 3', what: '`scheduled-list.tsx`' },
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
