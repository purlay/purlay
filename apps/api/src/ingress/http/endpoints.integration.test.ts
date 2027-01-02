/**
 * Every entry of the endpoint table, called against a real server and held to what the table says (D-192).
 *
 * A schema in a table is a claim. A client generated from it is as right as the claim, so the claim is
 * tested the way a client meets it: a real request from a real session against a real database, and the
 * answer — its status and its body — checked against the schema the table names. **A response the table does
 * not describe is a failure.** The same for what a request carries: the body and the query are checked
 * against their schemas *before* they are sent, so a scenario cannot pass with a shape the contract refuses.
 *
 * Every entry has a step here, or is named in `HELD_ELSEWHERE` with the test that holds its answer to the
 * schema — never silently absent: the last test fails on an entry that is neither.
 *
 * @needs-modules chat, projects
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import type { TSchema } from '@sinclair/typebox';
import {
  cloneIntegrationDatabase,
  type ClonedDatabase,
  type Executor,
  type Transaction,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
} from '@purlay/db';
import { ENDPOINTS, messageId, type EndpointSpec } from '@purlay/types';
import { createApp, type HttpApplication } from './app';
import { fixedClock } from '../../platform/clock';
import { aSignedInUser, type SignedInUser } from '../../testing/signed-in';
import { aSoftwareAuthenticator } from '../../testing/software-authenticator';
import { aPasskeyRow } from '../../testing/passkeys';
import { testConfig, testDependencies } from '../../testing/doubles';
import { twoColourPng } from '../../testing/png';
import { aMemoryStore } from '../../testing/storage';
import { aUniqueSlug } from '../../testing/users';
import { atomicallyOn } from '../../platform/transactions';
import { requireWorkspaceMembership } from '../../platform/tenancy';
import { chatWorkspaceChannels } from '../../features/chat/channels/workspace-channels';
import { createGuestInvitation } from '../../modules/workspaces/guest-invitations';
import { acceptInvitation } from '../../modules/workspaces/invitations';
import { withoutRequest } from '../../platform/logging';

const origin = 'https://purlay.test';
const NOW = new Date('2026-10-26T12:00:00.000Z');
const clock = fixedClock(NOW);
let cloned: ClonedDatabase;
let db: Executor;
let app: HttpApplication;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  db = cloned.db;
  app = createApp({
    ...testDependencies({
      database: db,
      clock,
      storage: aMemoryStore(),
      config: testConfig({ APP_URL: origin }),
    }),
    apnsScope: 'sandbox:TESTTEAM00:dev.purlay.ios',
  });
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

/** What this test does not call, and where the answer is held to its schema instead. */
const HELD_ELSEWHERE: Readonly<
  Record<string, { readonly why: string; readonly file: string; readonly schema: string }>
> = {
  previewMessageLink: {
    why: 'requires a bounded public-page origin; the chat preview door injects its own and validates the nullable answer',
    file: 'apps/api/src/features/chat/http/web-previews.integration.test.ts',
    schema: 'WebLinkPreviewResponse',
  },
  channelUnreads: {
    why: 'needs independently waiting threads and pre-join history; the private catch-up door tests own those fixtures',
    file: 'apps/api/src/features/chat/http/catch-up.integration.test.ts',
    schema: 'ChannelCatchUp',
  },
  getServerReports: {
    why: 'the server administrator’s alone, and nobody here is one; the reports’ own test reads it as theirs',
    file: 'apps/api/src/features/chat/http/reports.integration.test.ts',
    schema: 'ReportPage',
  },
  getMyWaitingLetters: {
    why: 'a server administrator’s own, and nobody here is one; the letters’ own test reads it as theirs',
    file: 'apps/api/src/modules/administration/waiting-letters.integration.test.ts',
    schema: 'ServerWaitingLetters',
  },
  setMyWaitingLetters: {
    why: 'a server administrator’s own, and nobody here is one; the letters’ own test changes it as theirs',
    file: 'apps/api/src/modules/administration/waiting-letters.integration.test.ts',
    schema: 'ServerWaitingLetters',
  },
  getServerWorkspace: {
    why: 'the server administrator’s alone, and nobody here is one; the console’s own test reads it as theirs',
    file: 'apps/api/src/ingress/http/server-workspaces.integration.test.ts',
    schema: 'ServerWorkspace',
  },
  createServerWorkspace: {
    why: 'the server administrator’s alone, and nobody here is one; the console’s own test makes one as theirs',
    file: 'apps/api/src/ingress/http/server-workspaces.integration.test.ts',
    schema: 'ServerWorkspace',
  },
  listServerWorkspaceOwnerCandidates: {
    why: 'the server administrator’s alone, and only for a workspace no owner can sign in to; the console’s own test reads it',
    file: 'apps/api/src/ingress/http/server-workspace-handover.integration.test.ts',
    schema: 'ServerWorkspaceCandidatePage',
  },
  handOverServerWorkspace: {
    why: 'the server administrator’s alone, and only for a workspace no owner can sign in to; the console’s own test hands one over',
    file: 'apps/api/src/ingress/http/server-workspace-handover.integration.test.ts',
    schema: 'ServerWorkspace',
  },
  suspendServerWorkspace: {
    why: 'the server administrator’s alone, and nobody here is one; its own test closes one as theirs (D-569)',
    file: 'apps/api/src/ingress/http/workspace-suspension.integration.test.ts',
    schema: 'expect((await suspend(server, world)).status).toBe(204)',
  },
  restoreServerWorkspace: {
    why: 'the server administrator’s alone, and nobody here is one; its own test opens one again as theirs (D-569)',
    file: 'apps/api/src/ingress/http/workspace-suspension.integration.test.ts',
    schema: 'expect((await restore(server, world)).status).toBe(204)',
  },
  requestServerWorkspaceDeletion: {
    why: 'the server administrator’s alone, and nobody here is one; its own test asks for one as theirs (D-570)',
    file: 'apps/api/src/ingress/http/server-workspace-deletion.integration.test.ts',
    schema: 'Value.Check(WorkspaceDeletion, answered)',
  },
  cancelServerWorkspaceDeletion: {
    why: 'the server administrator’s alone, and nobody here is one; its own test takes one back as theirs (D-570)',
    file: 'apps/api/src/ingress/http/server-workspace-deletion.integration.test.ts',
    schema: 'expect((await consoleTakesBack(server, other, world)).status).toBe(204)',
  },
  setMyFirstPassword: {
    why: 'needs a server that can send mail, and ends every other session of the person who asks (D-481)',
    file: 'apps/api/src/ingress/http/first-password.integration.test.ts',
    schema: 'toBe(204)',
  },
  askFirstPasswordLetter: {
    why: 'needs a server that can send mail and an account GitHub or Google made (D-540)',
    file: 'apps/api/src/ingress/http/first-password-letter.integration.test.ts',
    schema: 'toBe(204)',
  },
  removeMyIdentity: {
    why: 'needs a provider linked to the account, and ends every other session of the person who asks (D-507)',
    file: 'apps/api/src/ingress/http/remove-identity.integration.test.ts',
    schema: 'toBe(204)',
  },
  askMyEmailChange: {
    why: 'needs a server that can send mail (D-565)',
    file: 'apps/api/src/ingress/http/email-change.integration.test.ts',
    schema: 'toBe(202)',
  },
  giveUpMyEmailChange: {
    why: 'beside the change it gives up, which needs a server that can send mail (D-565)',
    file: 'apps/api/src/ingress/http/email-change.integration.test.ts',
    schema: 'toBe(204)',
  },
  previewEmailChange: {
    why: 'needs the link of a letter (D-565)',
    file: 'apps/api/src/ingress/http/email-change.integration.test.ts',
    schema: 'Value.Check(EmailChangePreview',
  },
  confirmEmailChange: {
    why: 'needs the link of a letter (D-565)',
    file: 'apps/api/src/ingress/http/email-change.integration.test.ts',
    schema: '(await confirm(server, token, person.cookie)).status).toBe(204)',
  },
  unfurlGitHubLink: {
    why: 'needs a GitHub to answer; the stub and its cases live with the integration',
    file: 'apps/api/src/features/chat/http/integrations.integration.test.ts',
    schema: 'UnfurlResponse',
  },
  downloadMyExport: {
    why: 'needs an export the queue has finished, and is single-use; the personal-export test makes one and downloads it',
    file: 'apps/api/src/ingress/http/personal-exports.integration.test.ts',
    schema: 'content-type',
  },
  claimMyExportDownload: {
    why: 'needs a finished export; the personal-export test claims it using the native method and verifies the shared single-use claim',
    file: 'apps/api/src/ingress/http/personal-exports.integration.test.ts',
    schema: 'content-type',
  },
  fetchExternalImage: {
    why: 'fetches a page from another server, which needs the image proxy’s own stand-in',
    file: 'apps/api/src/ingress/http/images.integration.test.ts',
    schema: 'content-type',
  },
};

interface Context {
  alice: SignedInUser;
  bob: SignedInUser;
  /** A second session of Alice's, so signing out has one to end that the other steps do not need. */
  aliceElsewhere: SignedInUser;
  /** The id of a third session of Alice's, which the device list ends. */
  aliceDeviceId: string;
  /** Somebody in no workspace, freshly signed in, so erasing their account touches nobody the other steps need. */
  leaver: SignedInUser;
  workspaceId: string;
  guestId: string;
  channelId: string;
  extraChannelId: string;
  rootId: string;
  replyId: string;
  reportId: string;
  attachmentId: string;
  throwawayAttachmentId: string;
  nativeCode: string;
  /** A device's answer to the options of an addition, and the key it added. */
  passkey: unknown;
  passkeyId: string;
  bookmarkId: string;
  itemId: string;
  deletionId: string;
  repeatId: string;
  repeatUpdatedAt: string;
  reminderId: string;
  projectId: string;
  groupId: string;
  ideaId: string;
  otherIdeaId: string;
  ideaEventId: string;
  /** The project of the steps that keep their own labels, templates, fields and views, and what they made in it. */
  kept: {
    projectId: string;
    itemId: string;
    labelId: string;
    fieldId: string;
    firstOptionId: string;
    optionId: string;
    templateId: string;
    templateUpdatedAt: string;
    viewId: string;
    workspaceViewId: string;
  };
}

const keptProject = (c: Context): { workspaceId: string; projectId: string } => ({
  workspaceId: c.workspaceId,
  projectId: c.kept.projectId,
});

/** The workspace's own saved view (D-547). */
const ownView = (c: Context): { workspaceId: string; workspaceViewId: string } => ({
  workspaceId: c.workspaceId,
  workspaceViewId: c.kept.workspaceViewId,
});

const ids = new Set<string>();
const verifier = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
const challenge = createHash('sha256').update(verifier).digest('base64url');
const state = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url');
let tick = 0;
const anId = (): string => messageId(new Date(NOW.getTime() - 30_000 + (tick += 1)));

interface Spec {
  readonly params?: Readonly<Record<string, string>>;
  readonly query?: Readonly<Record<string, string | number | boolean>>;
  readonly json?: unknown;
  readonly bytes?: Uint8Array;
}

interface Step {
  readonly id: string;
  /** Who calls; `nobody` is a request with no session. */
  readonly as?: 'alice' | 'bob' | 'aliceElsewhere' | 'leaver' | 'nobody';
  readonly spec: (c: Context) => Spec;
  readonly status: number;
  readonly then?: (c: Context, body: unknown, response: Response) => void;
}

const asRecord = (value: unknown): Record<string, unknown> => value as Record<string, unknown>;

const STEPS: readonly Step[] = [
  // ── Before anybody is signed in
  { id: 'getClientInfo', as: 'nobody', spec: () => ({}), status: 200 },
  { id: 'getInstanceInfo', as: 'nobody', spec: () => ({}), status: 200 },
  { id: 'registerApnsDevice', spec: () => ({ json: { deviceToken: 'aabb0011' } }), status: 204 },
  { id: 'removeApnsDevice', spec: () => ({ json: {} }), status: 204 },
  { id: 'getAuthMethods', as: 'nobody', spec: () => ({}), status: 200 },
  { id: 'getMe', spec: () => ({}), status: 200 },
  { id: 'setAway', spec: () => ({ json: { away: true } }), status: 200 },
  { id: 'setAway', spec: () => ({ json: { away: false } }), status: 200 },
  {
    id: 'updateProfile',
    spec: () => ({
      json: {
        status: 'Öğle yemeğinde',
        statusEmoji: '🍽️',
        statusUntil: new Date(NOW.getTime() + 3_600_000).toISOString(),
      },
    }),
    status: 200,
  },
  // The check is off in this server's configuration, so the answer is the empty one; `releases.integration.test.ts` has the rest.
  { id: 'getLatestRelease', spec: () => ({}), status: 200 },

  // ── Workspaces
  { id: 'listWorkspaces', spec: () => ({}), status: 200 },
  { id: 'getWorkspace', spec: (c) => ({ params: { workspaceId: c.workspaceId } }), status: 200 },
  {
    id: 'changeForbiddenWords',
    spec: (c) => ({ params: { workspaceId: c.workspaceId }, json: { add: ['nothing here'] } }),
    status: 200,
  },
  {
    id: 'getForbiddenWords',
    spec: (c) => ({ params: { workspaceId: c.workspaceId } }),
    status: 200,
  },
  {
    id: 'setUrgentMessages',
    spec: (c) => ({ params: { workspaceId: c.workspaceId }, json: { enabled: false } }),
    status: 200,
  },
  {
    id: 'setWorkspaceTimeZone',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId },
      json: { timeZone: 'Europe/Istanbul' },
    }),
    status: 200,
  },

  {
    id: 'listWorkspaceMembers',
    spec: (c) => ({ params: { workspaceId: c.workspaceId } }),
    status: 200,
  },
  {
    id: 'readGuestInvitationAvailability',
    spec: (c) => ({ params: { workspaceId: c.workspaceId } }),
    status: 200,
  },
  {
    id: 'createWorkspaceGuestInvitation',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId },
      json: {
        email: 'endpoint-guest@example.test',
        channelIds: [c.channelId],
        accessExpiresAt: null,
      },
    }),
    status: 201,
  },
  {
    id: 'listWorkspaceGuests',
    spec: (c) => ({ params: { workspaceId: c.workspaceId }, query: { limit: 1 } }),
    status: 200,
  },
  {
    id: 'updateWorkspaceGuest',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, userId: c.guestId },
      json: { channelIds: [] },
    }),
    status: 200,
  },
  {
    id: 'convertWorkspaceGuest',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, userId: c.guestId },
      json: { confirmFullAccess: true },
    }),
    status: 200,
  },
  { id: 'getPresence', spec: (c) => ({ params: { workspaceId: c.workspaceId } }), status: 200 },
  {
    id: 'setDeepWork',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId },
      json: { active: true, until: new Date(NOW.getTime() + 3_600_000).toISOString() },
    }),
    status: 200,
  },
  {
    id: 'setDeepWork',
    spec: (c) => ({ params: { workspaceId: c.workspaceId }, json: { active: false } }),
    status: 200,
  },
  // The core's inbox: nothing in it, which is still the contract's page and a read that changes nothing (D-286).
  { id: 'listInbox', spec: (c) => ({ params: { workspaceId: c.workspaceId } }), status: 200 },
  {
    id: 'markInboxRead',
    spec: (c) => ({ params: { workspaceId: c.workspaceId }, json: { all: true } }),
    status: 204,
  },

  // ── Projects, a module of its own (D-364, D-273)
  {
    id: 'createWorkItem',
    // Given to its maker, so My work's steps below have work of theirs to place (D-386).
    spec: (c) => ({
      params: { workspaceId: c.workspaceId },
      json: { title: 'A first item', assigneeId: c.alice.userId },
    }),
    status: 201,
    then: (c, body): void => {
      c.itemId = String(asRecord(body)['id']);
    },
  },
  {
    id: 'listWorkItems',
    spec: (c) => ({ params: { workspaceId: c.workspaceId }, query: { project: 'none' } }),
    status: 200,
  },
  {
    id: 'getWorkItem',
    spec: (c) => ({ params: { workspaceId: c.workspaceId, itemId: c.itemId } }),
    status: 200,
  },
  // My work's personal sections (D-386): placed, placed again in bulk, read with its placement, then unplaced.
  {
    id: 'placeMyWorkItem',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, itemId: c.itemId },
      json: { section: 'today' },
    }),
    status: 200,
  },
  {
    id: 'placeMyWorkItems',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId },
      json: { placements: [{ itemId: c.itemId, section: 'later' }] },
    }),
    status: 200,
  },
  {
    id: 'listMyWork',
    spec: (c) => ({ params: { workspaceId: c.workspaceId }, query: { state: 'open' } }),
    status: 200,
  },
  // The items of every project (D-550), newest made first.
  {
    id: 'listAllItems',
    spec: (c) => ({ params: { workspaceId: c.workspaceId }, query: { sort: 'created' } }),
    status: 200,
  },
  // The items the caller made (D-532), open and done.
  {
    id: 'listMyWorkItems',
    spec: (c) => ({ params: { workspaceId: c.workspaceId }, query: { list: 'made' } }),
    status: 200,
  },
  {
    id: 'unplaceMyWorkItem',
    spec: (c) => ({ params: { workspaceId: c.workspaceId, itemId: c.itemId } }),
    status: 204,
  },
  // Fikirler (D-450): captured, listed, counted, read by its key, marked and noted.
  {
    id: 'captureIdea',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId },
      json: { id: anId(), title: 'Koyu tema', detail: { kind: 'idea' }, source: 'web' },
    }),
    status: 201,
    then: (c, body): void => {
      c.ideaId = String(asRecord(body)['id']);
    },
  },
  {
    id: 'listIdeas',
    spec: (c) => ({ params: { workspaceId: c.workspaceId }, query: { view: 'awaiting' } }),
    status: 200,
  },
  { id: 'getIdeaSummary', spec: (c) => ({ params: { workspaceId: c.workspaceId } }), status: 200 },
  {
    id: 'voteIdea',
    spec: (c) => ({ params: { workspaceId: c.workspaceId, ideaId: c.ideaId } }),
    status: 204,
  },
  {
    id: 'followIdea',
    spec: (c) => ({ params: { workspaceId: c.workspaceId, ideaId: c.ideaId } }),
    status: 204,
  },
  {
    id: 'markIdeaSeen',
    spec: (c) => ({ params: { workspaceId: c.workspaceId, ideaId: c.ideaId } }),
    status: 204,
  },
  {
    id: 'addIdeaNote',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, ideaId: c.ideaId },
      json: { id: anId(), body: 'Bence önemli' },
    }),
    status: 201,
  },
  {
    id: 'getIdea',
    spec: (c) => ({ params: { workspaceId: c.workspaceId, ideaId: 'F-1' } }),
    status: 200,
  },
  {
    id: 'unvoteIdea',
    spec: (c) => ({ params: { workspaceId: c.workspaceId, ideaId: c.ideaId } }),
    status: 204,
  },
  {
    id: 'unfollowIdea',
    spec: (c) => ({ params: { workspaceId: c.workspaceId, ideaId: c.ideaId } }),
    status: 204,
  },
  // Fikirler's decisions (D-450, plan PR 4): a second idea merged into the first and the merge undone, then a score, a Sonra and
  // "reconsider now".
  {
    id: 'captureIdea',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId },
      json: { id: anId(), title: 'Gece modu', detail: { kind: 'idea' }, source: 'web' },
    }),
    status: 201,
    then: (c, body): void => {
      c.otherIdeaId = String(asRecord(body)['id']);
    },
  },
  {
    id: 'mergeIdea',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, ideaId: c.otherIdeaId },
      json: { into: c.ideaId },
    }),
    status: 200,
    then: (c, body): void => {
      c.ideaEventId = String(asRecord(body)['eventId']);
    },
  },
  {
    id: 'undoIdea',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, ideaId: c.ideaId },
      json: { eventId: c.ideaEventId },
    }),
    status: 200,
  },
  {
    id: 'scoreIdea',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, ideaId: c.ideaId },
      json: { impact: 3, effort: 1, confidence: 2 },
    }),
    status: 200,
  },
  {
    id: 'decideIdea',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, ideaId: c.ideaId },
      json: { value: 'later', reason: 'Önce ödeme', revisitIn: '1m', basedOn: null },
    }),
    status: 200,
  },
  {
    id: 'reconsiderIdea',
    spec: (c) => ({ params: { workspaceId: c.workspaceId, ideaId: c.ideaId } }),
    status: 200,
  },
  // Plan PR 5: the ideas a title is like (the other one, back from its merge, shares "modu"), an edit, and the other deleted.
  {
    id: 'findSimilarIdeas',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId },
      query: { title: 'Karanlık modu', except: c.ideaId },
    }),
    status: 200,
  },
  {
    id: 'updateIdea',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, ideaId: c.ideaId },
      json: { note: 'Gece çalışanlar için' },
    }),
    status: 200,
  },
  {
    id: 'deleteIdea',
    spec: (c) => ({ params: { workspaceId: c.workspaceId, ideaId: c.otherIdeaId } }),
    status: 204,
  },
  {
    id: 'updateWorkItem',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, itemId: c.itemId },
      json: { state: 'done' },
    }),
    status: 200,
  },
  // The same item in a request of many: changed, deleted, and put back by what the delete answered (D-511).
  {
    id: 'changeWorkItems',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId },
      json: { changes: [{ itemId: c.itemId, set: { priority: 'high' } }] },
    }),
    status: 200,
  },
  {
    id: 'deleteWorkItems',
    spec: (c) => ({ params: { workspaceId: c.workspaceId }, json: { itemIds: [c.itemId] } }),
    status: 200,
    then: (c, body): void => {
      const [gone] = asRecord(body)['results'] as readonly { readonly deletionId: string }[];
      c.deletionId = gone?.deletionId ?? '';
    },
  },
  {
    id: 'restoreWorkItems',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId },
      json: { deletions: [{ itemId: c.itemId, deletionId: c.deletionId }] },
    }),
    status: 200,
  },
  // Into the trash of the items of no project, and back (D-508).
  {
    id: 'deleteWorkItem',
    spec: (c) => ({ params: { workspaceId: c.workspaceId, itemId: c.itemId } }),
    status: 200,
    then: (c, body): void => {
      c.deletionId = String(asRecord(body)['deletionId']);
    },
  },
  { id: 'listTrash', spec: (c) => ({ params: { workspaceId: c.workspaceId } }), status: 200 },
  {
    id: 'findInTrash',
    spec: (c) => ({ params: { workspaceId: c.workspaceId, itemId: c.itemId } }),
    status: 200,
  },
  {
    id: 'restoreFromTrash',
    spec: (c) => ({ params: { workspaceId: c.workspaceId, deletionId: c.deletionId } }),
    status: 200,
  },
  {
    id: 'createProject',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId },
      json: { templateId: 'simple-list', name: 'A first project', startsOn: '2026-12-01' },
    }),
    status: 201,
    then: (c, body): void => {
      c.projectId = String(asRecord(body)['id']);
    },
  },
  // The idea back from Sonra decided Yap, then made a work item of the project (plan PR 5).
  {
    id: 'decideIdea',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, ideaId: c.ideaId },
      json: { value: 'do', basedOn: null },
    }),
    status: 200,
  },
  {
    id: 'convertIdea',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, ideaId: c.ideaId },
      json: { id: anId(), projectId: c.projectId, shape: 'single' },
    }),
    status: 201,
    then: (c, body): void => {
      const [item] = asRecord(body)['items'] as readonly { readonly id: string }[];
      c.itemId = item?.id ?? '';
    },
  },
  // The caller's own reminder on the item, set, read from both sides, changed and removed (D-522).
  {
    id: 'setItemReminder',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, itemId: c.itemId },
      json: { id: anId(), remindAt: new Date(NOW.getTime() + 86_400_000).toISOString() },
    }),
    status: 201,
    then: (c, body): void => {
      c.reminderId = String(asRecord(body)['id']);
    },
  },
  {
    id: 'listItemReminders',
    spec: (c) => ({ params: { workspaceId: c.workspaceId, itemId: c.itemId } }),
    status: 200,
  },
  {
    id: 'listMyItemReminders',
    spec: (c) => ({ params: { workspaceId: c.workspaceId } }),
    status: 200,
  },
  {
    id: 'changeItemReminder',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, itemId: c.itemId, reminderId: c.reminderId },
      json: { remindAt: new Date(NOW.getTime() + 172_800_000).toISOString() },
    }),
    status: 200,
  },
  {
    id: 'removeItemReminder',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, itemId: c.itemId, reminderId: c.reminderId },
    }),
    status: 204,
  },
  // The project's one item set to repeat, read from both sides, changed and stopped (D-521).
  {
    id: 'createItemRepeat',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, projectId: c.projectId },
      json: {
        id: anId(),
        fromItemId: c.itemId,
        rule: { unit: 'week', every: 1, weekdays: [1, 4] },
        endsOn: null,
      },
    }),
    status: 201,
    then: (c, body): void => {
      const repeat = asRecord(body);
      c.repeatId = String(repeat['id']);
      c.repeatUpdatedAt = String(repeat['updatedAt']);
    },
  },
  {
    id: 'getWorkItem',
    spec: (c) => ({ params: { workspaceId: c.workspaceId, itemId: c.itemId } }),
    status: 200,
  },
  {
    id: 'listItemRepeats',
    spec: (c) => ({ params: { workspaceId: c.workspaceId, projectId: c.projectId } }),
    status: 200,
  },
  {
    id: 'getItemRepeat',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, projectId: c.projectId, repeatId: c.repeatId },
    }),
    status: 200,
  },
  {
    id: 'updateItemRepeat',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, projectId: c.projectId, repeatId: c.repeatId },
      json: { expectedUpdatedAt: c.repeatUpdatedAt, paused: true },
    }),
    status: 200,
  },
  {
    id: 'deleteItemRepeat',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, projectId: c.projectId, repeatId: c.repeatId },
    }),
    status: 204,
  },
  // A project of their own for its labels, item templates, fields and saved views: a template's use makes items, and the
  // steps below need the first project empty.
  {
    id: 'createProject',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId },
      json: { templateId: 'simple-list', name: 'A kept project', startsOn: '2026-12-01' },
    }),
    status: 201,
    then: (c, body): void => {
      c.kept.projectId = String(asRecord(body)['id']);
    },
  },
  {
    id: 'createWorkItem',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId },
      json: { title: 'An item a template is made from', projectId: c.kept.projectId },
    }),
    status: 201,
    then: (c, body): void => {
      c.kept.itemId = String(asRecord(body)['id']);
    },
  },
  // Labels (D-439): made, renamed, put in order, deleted.
  {
    id: 'createProjectLabel',
    spec: (c) => ({ params: keptProject(c), json: { id: anId(), name: 'Acil', tone: 'violet' } }),
    status: 201,
    then: (c, body): void => {
      c.kept.labelId = String(asRecord(body)['id']);
    },
  },
  {
    id: 'updateProjectLabel',
    spec: (c) => ({
      params: { ...keptProject(c), labelId: c.kept.labelId },
      json: { name: 'Çok acil' },
    }),
    status: 200,
  },
  {
    id: 'reorderProjectLabels',
    spec: (c) => ({ params: keptProject(c), json: { ids: [c.kept.labelId] } }),
    status: 200,
  },
  {
    id: 'deleteProjectLabel',
    spec: (c) => ({ params: { ...keptProject(c), labelId: c.kept.labelId } }),
    status: 204,
  },
  // A project's own fields and a choice field's options (D-457).
  {
    id: 'createProjectField',
    spec: (c) => ({
      params: keptProject(c),
      json: {
        id: anId(),
        name: 'Ortam',
        kind: 'select',
        options: [{ id: anId(), name: 'Test', tone: 'blue' }],
      },
    }),
    status: 201,
    then: (c, body): void => {
      c.kept.fieldId = String(asRecord(body)['id']);
      const [first] = asRecord(body)['options'] as readonly { readonly id: string }[];
      c.kept.firstOptionId = first?.id ?? '';
    },
  },
  {
    id: 'createFieldOption',
    spec: (c) => ({
      params: { ...keptProject(c), fieldId: c.kept.fieldId },
      json: { id: anId(), name: 'Üretim' },
    }),
    status: 201,
    then: (c, body): void => {
      c.kept.optionId = String(asRecord(body)['id']);
    },
  },
  {
    id: 'updateFieldOption',
    spec: (c) => ({
      params: { ...keptProject(c), fieldId: c.kept.fieldId, optionId: c.kept.optionId },
      json: { tone: 'violet' },
    }),
    status: 200,
  },
  {
    id: 'reorderFieldOptions',
    spec: (c) => ({
      params: { ...keptProject(c), fieldId: c.kept.fieldId },
      json: { ids: [c.kept.optionId, c.kept.firstOptionId] },
    }),
    status: 200,
  },
  {
    id: 'updateProjectField',
    spec: (c) => ({
      params: { ...keptProject(c), fieldId: c.kept.fieldId },
      json: { name: 'Çalışma ortamı' },
    }),
    status: 200,
  },
  {
    id: 'reorderProjectFields',
    spec: (c) => ({ params: keptProject(c), json: { ids: [c.kept.fieldId] } }),
    status: 200,
  },
  { id: 'listProjectFields', spec: (c) => ({ params: keptProject(c) }), status: 200 },
  {
    id: 'deleteFieldOption',
    spec: (c) => ({
      params: { ...keptProject(c), fieldId: c.kept.fieldId, optionId: c.kept.optionId },
    }),
    status: 204,
  },
  {
    id: 'deleteProjectField',
    spec: (c) => ({ params: { ...keptProject(c), fieldId: c.kept.fieldId } }),
    status: 204,
  },
  // Item templates (D-516): made from an item, read, renamed, put in order, used and deleted.
  {
    id: 'createItemTemplate',
    spec: (c) => ({
      params: keptProject(c),
      json: { id: anId(), name: 'Sürüm hazırlığı', fromItemId: c.kept.itemId },
    }),
    status: 201,
    then: (c, body): void => {
      c.kept.templateId = String(asRecord(body)['id']);
      c.kept.templateUpdatedAt = String(asRecord(body)['updatedAt']);
    },
  },
  { id: 'listItemTemplates', spec: (c) => ({ params: keptProject(c) }), status: 200 },
  {
    id: 'getItemTemplate',
    spec: (c) => ({ params: { ...keptProject(c), templateId: c.kept.templateId } }),
    status: 200,
  },
  {
    id: 'updateItemTemplate',
    spec: (c) => ({
      params: { ...keptProject(c), templateId: c.kept.templateId },
      json: { expectedUpdatedAt: c.kept.templateUpdatedAt, name: 'Yayın hazırlığı' },
    }),
    status: 200,
  },
  {
    id: 'reorderItemTemplates',
    spec: (c) => ({ params: keptProject(c), json: { ids: [c.kept.templateId] } }),
    status: 200,
  },
  {
    id: 'useItemTemplate',
    spec: (c) => ({
      params: { ...keptProject(c), templateId: c.kept.templateId },
      json: { id: anId(), title: 'Ekim sürümü' },
    }),
    status: 201,
  },
  {
    id: 'createWorkItems',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId },
      json: { items: [{ id: anId(), title: 'Yapıştırılan satır' }] },
    }),
    status: 201,
  },
  {
    id: 'duplicateWorkItem',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, itemId: c.kept.itemId },
      json: { id: anId(), subItems: true },
    }),
    status: 201,
  },
  {
    id: 'deleteItemTemplate',
    spec: (c) => ({ params: { ...keptProject(c), templateId: c.kept.templateId } }),
    status: 204,
  },
  // Saved views (D-377): made, saved again, shared, ordered, made the default, copied, made personal and deleted.
  {
    id: 'createSavedView',
    spec: (c) => ({
      params: keptProject(c),
      json: {
        id: anId(),
        name: 'Bu hafta',
        kind: 'list',
        visibility: 'personal',
        definition: { v: 1, only: 'mine' },
      },
    }),
    status: 201,
    then: (c, body): void => {
      c.kept.viewId = String(asRecord(body)['id']);
    },
  },
  {
    id: 'updateSavedView',
    spec: (c) => ({
      params: { ...keptProject(c), viewId: c.kept.viewId },
      json: { definition: { v: 1, group: 'status', sorts: [{ key: 'due', dir: 'asc' }] } },
    }),
    status: 200,
  },
  {
    id: 'shareSavedView',
    spec: (c) => ({ params: { ...keptProject(c), viewId: c.kept.viewId } }),
    status: 200,
  },
  {
    id: 'reorderSavedViews',
    spec: (c) => ({
      params: keptProject(c),
      json: { visibility: 'shared', ids: [c.kept.viewId] },
    }),
    status: 200,
  },
  {
    id: 'putViewDefault',
    spec: (c) => ({ params: keptProject(c), json: { scope: 'project', viewId: c.kept.viewId } }),
    status: 200,
  },
  { id: 'listProjectViews', spec: (c) => ({ params: keptProject(c) }), status: 200 },
  {
    id: 'duplicateSavedView',
    spec: (c) => ({
      params: { ...keptProject(c), viewId: c.kept.viewId },
      json: { id: anId(), name: 'Bu hafta, kopya' },
    }),
    status: 201,
  },
  {
    id: 'unshareSavedView',
    spec: (c) => ({ params: { ...keptProject(c), viewId: c.kept.viewId } }),
    status: 200,
  },
  {
    id: 'deleteSavedView',
    spec: (c) => ({ params: { ...keptProject(c), viewId: c.kept.viewId } }),
    status: 204,
  },
  // A workspace's own saved views (D-547): made, saved again, shared, ordered, listed, made personal and deleted.
  {
    id: 'createWorkspaceView',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId },
      json: {
        id: anId(),
        name: 'Bu hafta',
        kind: 'list',
        visibility: 'personal',
        definition: { v: 1, filter: { due: { kind: 'range', range: 'this_week' } } },
      },
    }),
    status: 201,
    then: (c, body): void => {
      c.kept.workspaceViewId = String(asRecord(body)['id']);
    },
  },
  {
    id: 'updateWorkspaceView',
    spec: (c) => ({ params: ownView(c), json: { definition: { v: 1, sort: 'created' } } }),
    status: 200,
  },
  { id: 'shareWorkspaceView', spec: (c) => ({ params: ownView(c) }), status: 200 },
  {
    id: 'reorderWorkspaceViews',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId },
      json: { visibility: 'shared', ids: [c.kept.workspaceViewId] },
    }),
    status: 200,
  },
  {
    id: 'listWorkspaceViews',
    spec: (c) => ({ params: { workspaceId: c.workspaceId } }),
    status: 200,
  },
  { id: 'unshareWorkspaceView', spec: (c) => ({ params: ownView(c) }), status: 200 },
  { id: 'deleteWorkspaceView', spec: (c) => ({ params: ownView(c) }), status: 204 },
  // The work deleted for good, for one in the trash still has its type: so the project's types and statuses below are changed on a project with no items.
  {
    id: 'deleteWorkItem',
    spec: (c) => ({ params: { workspaceId: c.workspaceId, itemId: c.itemId } }),
    status: 200,
    then: (c, body): void => {
      c.deletionId = String(asRecord(body)['deletionId']);
    },
  },
  {
    id: 'listProjectTrash',
    spec: (c) => ({ params: { workspaceId: c.workspaceId, projectId: c.projectId } }),
    status: 200,
  },
  {
    id: 'purgeFromTrash',
    spec: (c) => ({ params: { workspaceId: c.workspaceId, deletionId: c.deletionId } }),
    status: 204,
  },
  {
    id: 'emptyProjectTrash',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, projectId: c.projectId },
      query: { through: c.deletionId },
    }),
    status: 200,
  },
  {
    id: 'emptyTrash',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId },
      query: { through: c.deletionId },
    }),
    status: 200,
  },
  { id: 'listProjects', spec: (c) => ({ params: { workspaceId: c.workspaceId } }), status: 200 },
  {
    id: 'getProject',
    spec: (c) => ({ params: { workspaceId: c.workspaceId, projectId: c.projectId } }),
    status: 200,
  },
  // Before the project is archived, so the answer holds a row for the contract to describe.
  {
    id: 'getProjectOverview',
    spec: (c) => ({ params: { workspaceId: c.workspaceId }, query: { today: '2026-10-26' } }),
    status: 200,
  },
  {
    id: 'getProjectDashboard',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId },
      query: { today: '2026-10-26', zone: 'Europe/Istanbul' },
    }),
    status: 200,
  },
  {
    id: 'getProjectDashboardItems',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId },
      query: { today: '2026-10-26', kind: 'no_due' },
    }),
    status: 200,
  },
  {
    id: 'putProjectTypes',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, projectId: c.projectId },
      json: { types: [{ name: 'Stage', glyph: 'stage', contains: true }] },
    }),
    status: 200,
  },
  {
    id: 'putProjectStatuses',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, projectId: c.projectId },
      json: {
        statuses: [
          { name: 'Open', category: 'open' },
          { name: 'Closed', category: 'done' },
        ],
      },
    }),
    status: 200,
  },
  // After its types and statuses: an archived project's are refused as archived (D-371).
  {
    id: 'updateProject',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, projectId: c.projectId },
      json: { dueOn: '2026-12-31', archived: true },
    }),
    status: 200,
  },
  {
    id: 'deleteProject',
    spec: (c) => ({ params: { workspaceId: c.workspaceId, projectId: c.projectId } }),
    status: 204,
  },

  // ── Channels
  { id: 'listChannels', spec: (c) => ({ params: { workspaceId: c.workspaceId } }), status: 200 },
  {
    id: 'createChannel',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId },
      json: { name: 'extra', topic: 'More' },
    }),
    status: 201,
    then: (c, body): void => {
      c.extraChannelId = String(asRecord(body)['id']);
    },
  },
  { id: 'getChannel', spec: (c) => ({ params: { channelId: c.channelId } }), status: 200 },
  {
    id: 'joinChannel',
    as: 'bob',
    spec: (c) => ({ params: { channelId: c.extraChannelId } }),
    status: 200,
  },
  {
    id: 'leaveChannel',
    as: 'bob',
    spec: (c) => ({ params: { channelId: c.extraChannelId } }),
    status: 204,
  },
  {
    id: 'addChannelMember',
    spec: (c) => ({ params: { channelId: c.extraChannelId }, json: { userId: c.bob.userId } }),
    status: 204,
  },
  { id: 'listChannelMembers', spec: (c) => ({ params: { channelId: c.channelId } }), status: 200 },
  {
    id: 'setNotificationLevel',
    spec: (c) => ({ params: { channelId: c.channelId }, json: { level: 'all' } }),
    status: 204,
  },
  { id: 'starChannel', spec: (c) => ({ params: { channelId: c.channelId } }), status: 204 },
  { id: 'unstarChannel', spec: (c) => ({ params: { channelId: c.channelId } }), status: 204 },
  {
    id: 'saveChannelGroup',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, groupId: c.groupId },
      json: { name: 'Operations' },
    }),
    status: 200,
  },
  {
    id: 'listChannelGroups',
    spec: (c) => ({ params: { workspaceId: c.workspaceId }, query: { limit: 20 } }),
    status: 200,
  },
  {
    id: 'foldChannelGroup',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, groupId: c.groupId },
      json: { collapsed: true },
    }),
    status: 200,
  },
  {
    id: 'moveChannelToGroup',
    spec: (c) => ({ params: { channelId: c.channelId }, json: { groupId: c.groupId } }),
    status: 200,
  },
  {
    id: 'removeChannelGroup',
    spec: (c) => ({ params: { workspaceId: c.workspaceId, groupId: c.groupId } }),
    status: 204,
  },
  {
    id: 'openConversation',
    spec: (c) => ({ params: { workspaceId: c.workspaceId }, json: { userIds: [c.bob.userId] } }),
    status: 201,
  },
  {
    id: 'openDirectMessage',
    spec: (c) => ({ params: { workspaceId: c.workspaceId }, json: { userId: c.bob.userId } }),
    status: 200,
  },

  // ── Messages: a root, a reply that mentions Alice, and everything a person does to them
  {
    id: 'sendMessage',
    spec: (c) => ({
      params: { channelId: c.channelId },
      json: { id: anId(), content: 'The deploy is **green** — see `main`' },
    }),
    status: 201,
    then: (c, body): void => {
      c.rootId = String(asRecord(body)['id']);
    },
  },
  {
    id: 'sendMessage',
    as: 'bob',
    spec: (c) => ({
      params: { channelId: c.channelId },
      json: { id: anId(), content: `@${c.alice.username} thanks`, parentId: c.rootId },
    }),
    status: 201,
    then: (c, body): void => {
      c.replyId = String(asRecord(body)['id']);
    },
  },
  {
    id: 'listMessages',
    spec: (c) => ({ params: { channelId: c.channelId }, query: { limit: 10 } }),
    status: 200,
  },
  {
    id: 'listChanges',
    spec: (c) => ({ params: { channelId: c.channelId }, query: { limit: 10 } }),
    status: 200,
  },
  { id: 'getMessagesAround', spec: (c) => ({ params: { messageId: c.rootId } }), status: 200 },
  { id: 'getThread', spec: (c) => ({ params: { messageId: c.rootId } }), status: 200 },
  {
    id: 'editMessage',
    spec: (c) => ({ params: { messageId: c.rootId }, json: { content: 'The deploy is green' } }),
    status: 200,
  },
  { id: 'listMessageVersions', spec: (c) => ({ params: { messageId: c.rootId } }), status: 200 },
  { id: 'getMessage', as: 'bob', spec: (c) => ({ params: { messageId: c.rootId } }), status: 200 },
  {
    id: 'putReaction',
    as: 'bob',
    spec: (c) => ({ params: { messageId: c.rootId, emoji: '👍' } }),
    status: 200,
  },
  {
    id: 'deleteReaction',
    as: 'bob',
    spec: (c) => ({ params: { messageId: c.rootId, emoji: '👍' } }),
    status: 200,
  },
  { id: 'pinMessage', spec: (c) => ({ params: { messageId: c.rootId } }), status: 204 },
  { id: 'listPins', spec: (c) => ({ params: { channelId: c.channelId } }), status: 200 },
  { id: 'unpinMessage', spec: (c) => ({ params: { messageId: c.rootId } }), status: 204 },
  {
    id: 'addBookmark',
    spec: (c) => ({
      params: { channelId: c.channelId },
      json: { url: 'https://docs.example.com/runbook', title: 'Runbook' },
    }),
    status: 201,
    then: (c, body): void => {
      c.bookmarkId = String(asRecord(body)['id']);
    },
  },
  {
    id: 'listBookmarks',
    as: 'bob',
    spec: (c) => ({ params: { channelId: c.channelId } }),
    status: 200,
  },
  {
    id: 'removeBookmark',
    spec: (c) => ({ params: { channelId: c.channelId, bookmarkId: c.bookmarkId } }),
    status: 204,
  },
  {
    id: 'saveMessage',
    spec: (c) => ({ params: { messageId: c.rootId }, json: { state: 'in_progress' } }),
    status: 204,
  },
  {
    id: 'listSaved',
    spec: (c) => ({ params: { workspaceId: c.workspaceId }, query: { state: 'in_progress' } }),
    status: 200,
  },
  { id: 'listSavedIds', spec: (c) => ({ params: { workspaceId: c.workspaceId } }), status: 200 },
  {
    id: 'setMessageReminder',
    spec: (c) => ({
      params: { messageId: c.rootId },
      json: { remindAt: new Date(NOW.getTime() + 60000).toISOString() },
    }),
    status: 200,
  },
  {
    id: 'captureIdeaFromMessage',
    spec: (c) => ({
      params: { messageId: c.rootId },
      json: { id: anId(), title: 'The deploy is green' },
    }),
    status: 201,
  },
  {
    id: 'listMessageReminders',
    spec: (c) => ({ params: { workspaceId: c.workspaceId } }),
    status: 200,
  },
  { id: 'cancelMessageReminder', spec: (c) => ({ params: { messageId: c.rootId } }), status: 204 },
  {
    id: 'scheduleMessage',
    spec: (c) => ({
      params: { channelId: c.channelId, scheduledId: c.rootId },
      json: { content: 'Later', sendAt: new Date(NOW.getTime() + 60000).toISOString() },
    }),
    status: 200,
  },
  {
    id: 'listScheduledMessages',
    spec: (c) => ({ params: { workspaceId: c.workspaceId } }),
    status: 200,
  },
  {
    id: 'cancelScheduledMessage',
    spec: (c) => ({ params: { channelId: c.channelId, scheduledId: c.rootId } }),
    status: 204,
  },
  {
    id: 'scheduleMessage',
    spec: (c) => ({
      params: { channelId: c.channelId, scheduledId: c.replyId },
      json: { content: 'Sooner', sendAt: new Date(NOW.getTime() + 60000).toISOString() },
    }),
    status: 200,
  },
  {
    id: 'sendScheduledMessage',
    spec: (c) => ({ params: { channelId: c.channelId, scheduledId: c.replyId } }),
    status: 200,
  },
  { id: 'unsaveMessage', spec: (c) => ({ params: { messageId: c.rootId } }), status: 204 },
  {
    id: 'setKnowledge',
    spec: (c) => ({
      params: { messageId: c.rootId },
      json: {
        version: 0,
        isQuestion: true,
        assigneeId: c.alice.userId,
        acceptedAnswerId: c.replyId,
        decisionNote: 'Keep the deployment window.',
        decisionUrl: 'https://github.com/acme/api/issues/1',
      },
    }),
    status: 200,
  },
  {
    id: 'saveSearch',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, searchId: c.rootId },
      json: { name: 'Open questions', query: { q: '', question: 'yes', status: 'open' } },
    }),
    status: 200,
  },
  {
    id: 'listSavedSearches',
    spec: (c) => ({ params: { workspaceId: c.workspaceId } }),
    status: 200,
  },
  {
    id: 'deleteSavedSearch',
    spec: (c) => ({ params: { workspaceId: c.workspaceId, searchId: c.rootId } }),
    status: 204,
  },
  { id: 'resolveThread', spec: (c) => ({ params: { messageId: c.rootId } }), status: 200 },
  { id: 'reopenThread', spec: (c) => ({ params: { messageId: c.rootId } }), status: 200 },
  { id: 'getThreadFollow', spec: (c) => ({ params: { messageId: c.rootId } }), status: 200 },
  {
    id: 'setThreadFollow',
    spec: (c) => ({ params: { messageId: c.rootId }, json: { following: true } }),
    status: 200,
  },
  {
    id: 'markThreadRead',
    spec: (c) => ({ params: { messageId: c.rootId }, json: { lastReadMessageId: c.replyId } }),
    status: 204,
  },
  {
    id: 'markChannelRead',
    spec: (c) => ({ params: { channelId: c.channelId }, json: { lastReadMessageId: c.rootId } }),
    status: 200,
  },
  {
    id: 'markChannelUnread',
    spec: (c) => ({ params: { channelId: c.channelId }, json: { fromMessageId: c.rootId } }),
    status: 200,
  },
  {
    id: 'markAllChannelsRead',
    spec: (c) => ({ params: { workspaceId: c.workspaceId } }),
    status: 200,
  },

  // ── What needs the person
  {
    id: 'listUnresolved',
    spec: (c) => ({ params: { workspaceId: c.workspaceId }, query: {} }),
    status: 200,
  },
  {
    id: 'searchMessages',
    spec: (c) => ({ params: { workspaceId: c.workspaceId }, query: { q: 'deploy' } }),
    status: 200,
  },
  {
    id: 'findAcrossSources',
    spec: (c) => ({ params: { workspaceId: c.workspaceId }, query: { q: 'deploy' } }),
    status: 200,
  },
  {
    id: 'listNotifications',
    spec: (c) => ({ query: { workspaceId: c.workspaceId } }),
    status: 200,
  },
  {
    id: 'markNotificationsRead',
    spec: (c) => ({ json: { workspaceId: c.workspaceId } }),
    status: 204,
  },

  // ── Files
  {
    id: 'uploadFile',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId },
      query: { id: anId(), name: 'picture.png' },
      bytes: twoColourPng(8, 8),
    }),
    status: 201,
    then: (c, body): void => {
      c.attachmentId = String(asRecord(body)['id']);
    },
  },
  {
    id: 'uploadFile',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId },
      query: { id: anId(), name: 'second.png' },
      bytes: twoColourPng(8, 8, [0, 255, 0], [255, 255, 0]),
    }),
    status: 201,
    then: (c, body): void => {
      c.throwawayAttachmentId = String(asRecord(body)['id']);
    },
  },
  {
    id: 'sendMessage',
    spec: (c) => ({
      params: { channelId: c.channelId },
      json: { id: anId(), content: 'a picture', attachmentIds: [c.attachmentId] },
    }),
    status: 201,
  },
  {
    id: 'listFiles',
    spec: (c) => ({ params: { channelId: c.channelId }, query: {} }),
    status: 200,
  },
  {
    id: 'downloadAttachment',
    spec: (c) => ({ params: { attachmentId: c.attachmentId } }),
    status: 200,
  },
  {
    id: 'downloadAttachmentThumbnail',
    spec: (c) => ({ params: { attachmentId: c.attachmentId } }),
    status: 200,
  },
  {
    id: 'discardAttachment',
    spec: (c) => ({ params: { attachmentId: c.throwawayAttachmentId } }),
    status: 204,
  },

  // ── The person's settings and their exports
  { id: 'getMySignIn', spec: () => ({}), status: 200 },
  // A passkey of Alice's, who has no password and signed in just now (D-566); the device is in software.
  {
    id: 'askMyPasskeyOptions',
    spec: () => ({ json: {} }),
    status: 200,
    then: (c, body): void => {
      c.passkey = aSoftwareAuthenticator({ origin }).register(
        body as Parameters<ReturnType<typeof aSoftwareAuthenticator>['register']>[0],
      );
    },
  },
  {
    id: 'addMyPasskey',
    spec: (c) => ({ json: c.passkey }),
    status: 201,
    then: (c, body): void => {
      c.passkeyId = String(asRecord(body)['id']);
    },
  },
  {
    id: 'renameMyPasskey',
    spec: (c) => ({ params: { passkeyId: c.passkeyId }, json: { name: 'İş bilgisayarı' } }),
    status: 204,
  },
  {
    id: 'dismissMyPasswordLinkNotice',
    spec: () => ({ json: { usedAt: '2026-12-30T09:00:00.000Z' } }),
    status: 204,
  },
  { id: 'setMyLocale', spec: () => ({ json: { locale: 'tr' } }), status: 204 },
  { id: 'getMyQuietHours', spec: () => ({}), status: 200 },
  // A window is read on the profile's clock, so the profile names one first.
  { id: 'updateProfile', spec: () => ({ json: { timeZone: 'Europe/Istanbul' } }), status: 200 },
  {
    id: 'setMyQuietHours',
    spec: () => ({ json: { quietHours: { from: 19 * 60, to: 9 * 60, days: [1, 2, 3, 4, 5] } } }),
    status: 200,
  },
  { id: 'getMyMissedMail', spec: () => ({}), status: 200 },
  // Off: on needs a mail relay, which this server has not.
  { id: 'setMyMissedMail', spec: () => ({ json: { on: false } }), status: 200 },
  { id: 'requestMyExport', spec: () => ({}), status: 202 },
  { id: 'listMyExports', spec: () => ({}), status: 200 },

  // ── The native application's way in, and the ends of sessions
  {
    id: 'nativeAuthorize',
    spec: () => ({ json: { challenge, state } }),
    status: 200,
    then: (c, body): void => {
      c.nativeCode = new URL(String(asRecord(body)['redirect'])).searchParams.get('code') ?? '';
    },
  },
  {
    id: 'nativeToken',
    as: 'nobody',
    spec: (c) => ({ json: { code: c.nativeCode, verifier, device: { name: 'A Mac' } } }),
    status: 204,
  },
  { id: 'listMySessions', spec: () => ({}), status: 200 },
  {
    id: 'endMySession',
    spec: (c) => ({ params: { sessionId: c.aliceDeviceId } }),
    status: 204,
  },
  // It ends Alice's other sessions, so it comes after the steps that use one.
  {
    id: 'removeMyPasskey',
    spec: (c) => ({ params: { passkeyId: c.passkeyId }, json: {} }),
    status: 200,
  },
  { id: 'logout', as: 'aliceElsewhere', spec: () => ({}), status: 204 },
  { id: 'blockPerson', spec: (c) => ({ params: { userId: c.bob.userId } }), status: 200 },
  { id: 'getMyBlocks', spec: () => ({}), status: 200 },
  { id: 'unblockPerson', spec: (c) => ({ params: { userId: c.bob.userId } }), status: 204 },
  { id: 'hideMessage', spec: (c) => ({ params: { messageId: c.replyId } }), status: 200 },
  {
    id: 'reportMessage',
    spec: (c) => ({ params: { messageId: c.replyId }, json: { reason: 'spam', note: 'a note' } }),
    status: 200,
    then: (c, body): void => {
      c.reportId = String(asRecord(body)['id']);
    },
  },
  {
    id: 'reportMember',
    spec: (c) => ({
      params: { workspaceId: c.workspaceId, userId: c.bob.userId },
      json: { reason: 'other' },
    }),
    status: 200,
  },
  {
    id: 'getWorkspaceReports',
    spec: (c) => ({ params: { workspaceId: c.workspaceId }, query: { status: 'open', limit: 10 } }),
    status: 200,
  },
  {
    id: 'decideReport',
    spec: (c) => ({ params: { reportId: c.reportId }, json: { outcome: 'dismissed' } }),
    status: 200,
  },
  { id: 'deleteMessage', spec: (c) => ({ params: { messageId: c.replyId } }), status: 204 },
  { id: 'logoutEverywhere', as: 'bob', spec: () => ({}), status: 204 },
  {
    id: 'eraseMyAccount',
    as: 'leaver',
    spec: (c) => ({ json: { confirm: c.leaver.username } }),
    status: 204,
  },
];

const entryOf = (id: string): EndpointSpec => {
  const found = (ENDPOINTS as readonly EndpointSpec[]).find((entry) => entry.id === id);
  if (found === undefined) throw new Error(`no endpoint is called ${id}`);
  return found;
};

const spellPath = (path: string, params: Readonly<Record<string, string>> = {}): string =>
  path.replace(/:([A-Za-z]+)/g, (_, name: string) =>
    encodeURIComponent(params[name] ?? `MISSING-${name}`),
  );

const refuse = (schema: TSchema, value: unknown, what: string): void => {
  if (!Value.Check(schema, value)) {
    const first = [...Value.Errors(schema, value)][0];
    throw new Error(
      `${what} does not match its schema: ${first?.path ?? ''} ${first?.message ?? ''}`,
    );
  }
};

const world = async (): Promise<Context> => {
  const alice = await aSignedInUser(db, clock, 'alice');
  const bob = await aSignedInUser(db, clock, 'bob');
  const aliceElsewhere = {
    ...alice,
    cookie: (await aSignedInUser(db, clock, 'unused')).cookie,
  };
  // A second session of Alice's own: minted for her user, not another's.
  const { aSession } = await import('../../testing/signed-in');
  const second = await aSession(db, clock, alice.userId);
  aliceElsewhere.cookie = `__Host-purlay_session=${second.token}`;
  const device = await aSession(db, clock, alice.userId, 30, { deviceName: 'A test Mac' });
  // Another way in of hers: the passkey the table adds may then be removed (D-566).
  await aPasskeyRow(db, alice.userId, { rpId: new URL(origin).hostname });

  const slug = aUniqueSlug('contract');
  const made = await app.handle(
    new Request(`${origin}/api/workspaces`, {
      method: 'POST',
      headers: { cookie: alice.cookie, origin, 'content-type': 'application/json' },
      body: JSON.stringify({ name: slug, slug }),
    }),
  );
  const workspaceId = String(asRecord(await made.json())['id']);
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: workspaceId, user_id: bob.userId, role: 'member', joined_at: NOW })
    .execute();
  const channel = await db
    .selectFrom('channels')
    .select('id')
    .where('workspace_id', '=', workspaceId)
    .executeTakeFirstOrThrow();
  await db
    .insertInto('channel_members')
    .values({ channel_id: channel.id, user_id: bob.userId, joined_at: NOW })
    .onConflict((conflict) => conflict.doNothing())
    .execute();
  const guest = await aSignedInUser(db, clock, 'contract-guest');
  const recipient = await db
    .updateTable('users')
    .set({ email_verified: true })
    .where('id', '=', guest.userId)
    .returning('email')
    .executeTakeFirstOrThrow();
  const admitTheGuest = async (transaction: Transaction): Promise<void> => {
    const owner = await requireWorkspaceMembership(transaction, alice.userId, workspaceId);
    const invitation = await createGuestInvitation(
      transaction,
      clock,
      owner,
      { email: recipient.email, channelIds: [channel.id], accessExpiresAt: null },
      chatWorkspaceChannels,
    );
    await acceptInvitation(
      transaction,
      clock,
      guest.userId,
      invitation.token,
      undefined,
      chatWorkspaceChannels,
      true,
    );
  };
  await withoutRequest(async () => {
    await atomicallyOn(db)(admitTheGuest);
  });
  return {
    alice,
    bob,
    aliceElsewhere,
    aliceDeviceId: device.sessionId,
    leaver: await aSignedInUser(db, clock, 'contract-leaver'),
    workspaceId,
    guestId: guest.userId,
    channelId: channel.id,
    extraChannelId: '',
    rootId: '',
    replyId: '',
    reportId: '',
    attachmentId: '',
    throwawayAttachmentId: '',
    nativeCode: '',
    passkey: undefined,
    passkeyId: '',
    bookmarkId: '',
    itemId: '',
    deletionId: '',
    repeatId: '',
    repeatUpdatedAt: '',
    reminderId: '',
    projectId: '',
    groupId: crypto.randomUUID(),
    ideaId: '',
    otherIdeaId: '',
    ideaEventId: '',
    kept: {
      projectId: '',
      itemId: '',
      labelId: '',
      fieldId: '',
      firstOptionId: '',
      optionId: '',
      templateId: '',
      templateUpdatedAt: '',
      viewId: '',
      workspaceViewId: '',
    },
  };
};

describe('integration: the endpoint table, against a real server', () => {
  let context: Context;
  const exercised = new Set<string>();

  beforeAll(async () => {
    context = await world();
  });

  for (const [index, step] of STEPS.entries()) {
    test(`${String(index + 1).padStart(2, '0')} ${step.id}${step.as === undefined || step.as === 'alice' ? '' : ` (as ${step.as})`}`, async () => {
      ids.add(step.id);
      const entry = entryOf(step.id);
      const spec = step.spec(context);

      // What the request carries is held to the contract before it leaves.
      if (entry.query !== undefined)
        refuse(entry.query, spec.query ?? {}, `the query of ${step.id}`);
      if (entry.body !== undefined && entry.body !== 'octet-stream') {
        refuse(entry.body, spec.json, `the body of ${step.id}`);
      }

      const who = step.as ?? 'alice';
      const headers: Record<string, string> = {};
      if (who !== 'nobody') headers['cookie'] = context[who].cookie;
      let payload: Uint8Array | string | undefined;
      if (entry.method !== 'GET') headers['origin'] = origin;
      if (spec.bytes !== undefined) {
        headers['content-type'] = 'application/octet-stream';
        headers['content-length'] = String(spec.bytes.length);
        payload = spec.bytes;
      } else if (spec.json !== undefined) {
        headers['content-type'] = 'application/json';
        payload = JSON.stringify(spec.json);
      }
      const query = new URLSearchParams(
        Object.entries(spec.query ?? {}).map(([name, value]): [string, string] => [
          name,
          String(value),
        ]),
      ).toString();
      const response = await app.handle(
        new Request(
          `${origin}${spellPath(entry.path, spec.params)}${query === '' ? '' : `?${query}`}`,
          {
            method: entry.method,
            headers,
            ...(payload === undefined ? {} : { body: payload }),
          },
        ),
      );

      // The status is one the table names for this entry.
      const declared = Object.keys(entry.responses).map(Number);
      expect({ id: step.id, status: response.status }).toEqual({
        id: step.id,
        status: step.status,
      });
      expect(declared).toContain(response.status);

      // And the body is what the schema says it is.
      const expected = entry.responses[response.status];
      let body: unknown = null;
      if (expected === null) {
        expect(await response.text()).toBe('');
      } else if (expected === 'binary') {
        const bytes = new Uint8Array(await response.arrayBuffer());
        expect(bytes.length).toBeGreaterThan(0);
        expect(response.headers.get('content-type')).not.toBeNull();
      } else if (expected !== undefined) {
        body = await response.json();
        refuse(expected, body, `the answer of ${step.id}`);
      }
      step.then?.(context, body, response);
      exercised.add(step.id);
    });
  }

  test('every entry of the table has a step, or is held to its schema by a test it names — never neither', () => {
    const missing = (ENDPOINTS as readonly EndpointSpec[])
      .map((entry) => entry.id)
      .filter((id) => !exercised.has(id) && HELD_ELSEWHERE[id] === undefined);
    expect(missing).toEqual([]);
  });

  test('what is held elsewhere is held there: the named test mentions the schema it holds the answer to', () => {
    for (const [id, held] of Object.entries(HELD_ELSEWHERE)) {
      expect(entryOf(id).id).toBe(id);
      expect({ id, mentioned: readFileSync(held.file, 'utf8').includes(held.schema) }).toEqual({
        id,
        mentioned: true,
      });
    }
  });

  test('every step names an entry, and no entry is held elsewhere while a step also calls it', () => {
    for (const id of ids) expect(entryOf(id).id).toBe(id);
    for (const id of Object.keys(HELD_ELSEWHERE)) expect(exercised.has(id)).toBe(false);
  });
});
