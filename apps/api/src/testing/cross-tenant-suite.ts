/**
 * Every case in `CROSS_TENANT`, crossed for real, in `CROSS_TENANT_PARTS` files
 * (`ingress/http/cross-tenant-<n>.integration.test.ts`). The suite is split because Bun runs files, not tests, in
 * parallel: whole, it was one file of 221 slow tests, and the longest file is the least time the run can take.
 * Each part registers every `CROSS_TENANT_PARTS`-th case, so the parts together are every case, once.
 *
 * The stranger is a member of a workspace of their own, so this is a crossing
 * between two tenants rather than a request from nobody. Each crossing asserts
 * four things:
 *
 * 1. the stranger gets `404` with the case's code — never `403`, which would
 *    confirm the resource exists (D-21);
 * 2. that answer is byte-for-byte the one for an id that never existed, so the
 *    two cannot be told apart;
 * 3. so is the answer for an id that is not a UUID at all, which PostgreSQL would
 *    otherwise refuse with a cast error and the boundary answer `500` (§7.3);
 * 4. the owner's identical request succeeds. Without this, a path that routes
 *    nowhere would pass every assertion above — its `404` is just as real.
 *
 * 5. so is the stranger's answer while the workspace is suspended, and its owner is refused then: with the reason where the
 *    path names the workspace, as if it did not exist where it names something in it (D-569). Lifted, 4 holds.
 *
 * A second describe below crosses the other boundary, between two workspaces of one member.
 *
 * Which endpoints must appear here is not decided in this file
 * (`cross-tenant.test.ts`, D-63).
 */
import { itemReferenceMarkdown } from '@purlay/markdown';
import { afterAll, beforeAll, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  cloneIntegrationDatabase,
  DROP_HOOK_MS,
  closeIntegrationDatabase,
  withRollback,
  type ClonedDatabase,
  type Executor,
} from '@purlay/db';
import { messageId } from '@purlay/types';
import { createApp } from '../ingress/http/app';
import {
  CROSS_TENANT,
  EMPTY_FOR_THE_SEED,
  listEndpoints,
  pathFor,
  queriesFor,
  type CrossTenantCase,
  type Ids,
  requestInit,
  rowsIn,
} from './cross-tenant';
import { aRecordingOutbox, NOW, testDependencies } from './doubles';
import { aGitHubAppStub, GITHUB_APP_STUB } from './github-app-stub';
import { aGitHubStub } from './github-stub';
import { keepAuthorization } from '../modules/github/app';
import { credentialCipher } from '../platform/crypto';
import { DEVELOPMENT_ENCRYPTION_KEY } from '../platform/config';
import { fixedClock } from '../platform/clock';
import { workspacePrefix } from '../platform/storage';
import { moduleSeeders } from './module-seeders';
import { aSignedInUser } from './signed-in';
import { markLifted, markSuspended, REASON } from './suspension-world';
import { aUniqueSlug } from './users';
import { twoColourPng } from './png';
import { aMemoryStore } from './storage';
import { aCompanyCatalogue, companyCatalogueDns } from './company-catalogue';

const clock = fixedClock(NOW);

/** GitHub, as the App meets it: one organisation, one repository, and the person who authorized (D-246). */
const GITHUB_APP = aGitHubAppStub({ id: 501, login: 'owner-dev' }, { now: () => NOW.getTime() });
GITHUB_APP.install(31, 'acme', [{ id: 77, fullName: 'acme/api', private: true }]);
// An issue there already, for a thread to be pointed at (D-246 §3).
GITHUB_APP.items.push({
  id: 9001,
  number: 1,
  kind: 'issue',
  repositoryId: 77,
  title: 'An issue',
  body: '',
  state: 'open',
  merged: false,
  creator: 'octocat',
  createdAt: '2026-10-14T11:00:00.000Z',
  updatedAt: '2026-10-14T11:30:00.000Z',
});

const GITHUB = aGitHubStub(
  { id: 501, login: 'owner-dev', name: null, email: 'o@example.test' },
  {},
  undefined,
  {
    app: GITHUB_APP,
  },
);

/** One store for the file, so what an owner uploads is there when they read it back. */
const STORE = aMemoryStore();

const call = async (
  db: Executor,
  method: string,
  path: string,
  cookie: string,
  body?: unknown,
): Promise<Response> =>
  await createApp(
    testDependencies({
      database: db,
      clock,
      companyTxtLookup: companyCatalogueDns(db),
      mail: aRecordingOutbox(),
      storage: STORE,
      githubApp: () => GITHUB_APP_STUB,
      githubAppFetch: GITHUB.appFetch,
    }),
  ).handle(new Request(`https://purlay.test${path}`, requestInit(method, cookie, body)));

const signedIn = async (db: Executor, name: string): Promise<string> =>
  (await aSignedInUser(db, clock, name)).cookie;

const created = async (response: Response): Promise<string> => {
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
};

/** A workspace with a channel, and a thread in it, owned by whoever `cookie` belongs to. */
const aTenant = async (
  db: Executor,
  cookie: string,
  slug: string,
  guestMember = false,
  companyIdentity = false,
): Promise<Ids & { readonly replyId: string }> => {
  const workspaceId = await created(
    await call(db, 'POST', '/api/workspaces', cookie, { name: slug, slug: aUniqueSlug(slug) }),
  );
  const channelId = await created(
    await call(db, 'POST', `/api/workspaces/${workspaceId}/channels`, cookie, { name: 'ops' }),
  );
  // Its own id is the word it does not allow, so a list that answered another workspace's would be seen to.
  const forbidding = await call(
    db,
    'PATCH',
    `/api/workspaces/${workspaceId}/forbidden-words`,
    cookie,
    { add: [workspaceId] },
  );
  if (!forbidding.ok) throw new Error(`the seeded word was refused: ${await forbidding.text()}`);
  // A root with one reply, so every message endpoint the owner crosses has something to
  // succeed on: a thread to read, one that can be resolved, one that can be reopened.
  // An image the root carries, and an upload not sent yet: every attachment endpoint has one to
  // succeed on.
  const uploadOne = async (): Promise<string> => {
    const id = messageId(new Date(NOW.getTime() - 1_000));
    await created(
      await call(
        db,
        'POST',
        `/api/workspaces/${workspaceId}/uploads?id=${id}&name=crossing.png`,
        cookie,
        twoColourPng(32, 32),
      ),
    );
    return id;
  };
  const attachmentId = await uploadOne();
  const unsentAttachmentId = await uploadOne();
  const root = messageId(NOW);
  await created(
    await call(db, 'POST', `/api/channels/${channelId}/messages`, cookie, {
      id: root,
      content: 'a question [Policy](http://intranet/policy)',
      attachmentIds: [attachmentId],
    }),
  );
  const replyId = await created(
    await call(db, 'POST', `/api/channels/${channelId}/messages`, cookie, {
      id: messageId(NOW),
      content: 'an answer',
      parentId: root,
    }),
  );
  // The owner's own, one of each, so every list of them has a row to show (the list case needs one).
  const dueAt = new Date(NOW.getTime() + 3_600_000).toISOString();
  for (const [method, path, body] of [
    ['PUT', `/api/workspaces/${workspaceId}/channel-groups/${root}`, { name: 'My channels' }],
    ['PUT', `/api/messages/${root}/pin`, undefined],
    ['PUT', `/api/messages/${root}/saved`, {}],
    ['PUT', `/api/messages/${root}/reminder`, { remindAt: dueAt }],
    [
      'PUT',
      `/api/channels/${channelId}/scheduled/${crypto.randomUUID()}`,
      { content: 'later', sendAt: dueAt },
    ],
    [
      'PUT',
      `/api/workspaces/${workspaceId}/saved-searches/${crypto.randomUUID()}`,
      { name: 'Mine', query: { q: 'question' } },
    ],
  ] as const) {
    expect((await call(db, method, path, cookie, body)).ok).toBe(true);
  }
  // An archived channel, for the list of them.
  const gone = await created(
    await call(db, 'POST', `/api/workspaces/${workspaceId}/channels`, cookie, { name: 'old' }),
  );
  expect((await call(db, 'DELETE', `/api/channels/${gone}`, cookie)).status).toBe(204);
  // Somebody the owner can make an admin, or remove.
  const member = await aSignedInUser(db, clock, `${slug}-member`);
  await db
    .insertInto('workspace_members')
    .values({
      workspace_id: workspaceId,
      user_id: member.userId,
      role: 'member',
      joined_at: NOW,
      ...(guestMember ? { access_kind: 'guest', guest_since: NOW, guest_modules: ['chat'] } : {}),
    })
    .execute();
  // In the channel too: somebody to bring in to respond to its incident.
  await db
    .insertInto('channel_members')
    .values({ channel_id: channelId, user_id: member.userId })
    .execute();
  // A colleague's root gives private catch-up a positive unread control; one's own writes never wait.
  const colleaguesMessageId = await created(
    await call(db, 'POST', `/api/channels/${channelId}/messages`, member.cookie, {
      id: messageId(NOW),
      content: 'A colleague’s unread handover',
    }),
  );
  // Reported by the owner, who then has a report in their list: one about the owner is never shown to them (D-479).
  expect(
    (
      await call(db, 'POST', `/api/messages/${colleaguesMessageId}/report`, cookie, {
        reason: 'spam',
      })
    ).status,
  ).toBe(200);
  // A link to revoke.
  const invitation = await call(db, 'POST', `/api/workspaces/${workspaceId}/invitations`, cookie);
  expect(invitation.status).toBe(201);
  const { invitation: made } = (await invitation.json()) as { invitation: { id: string } };
  await db
    .insertInto('workspace_invitation_recipients')
    .values({
      id: made.id,
      workspace_id: workspaceId,
      email: 'crossing@example.test',
      locale: 'en',
      created_at: NOW,
    })
    .execute();
  await db
    .insertInto('workspace_invitation_mail_attempts')
    .values({
      id: messageId(NOW),
      workspace_id: workspaceId,
      recipient_id: made.id,
      invitation_id: made.id,
      created_at: NOW,
      result: 'accepted',
      finished_at: NOW,
    })
    .execute();
  // The mailed invitation above is excluded from the separate copy-link list. Seed one of those too.
  expect(
    (await call(db, 'POST', `/api/workspaces/${workspaceId}/invitations`, cookie)).status,
  ).toBe(201);
  // An earlier version of the root, to remove: the root edited once.
  expect(
    (
      await call(db, 'PATCH', `/api/messages/${root}`, cookie, {
        content: 'an edited question [Policy](http://intranet/policy)',
      })
    ).status,
  ).toBe(200);
  const version = await db
    .selectFrom('message_versions')
    .select('id')
    .where('message_id', '=', root)
    .executeTakeFirstOrThrow();
  // A repository's feed to disconnect.
  const feed = await call(db, 'POST', `/api/channels/${channelId}/github-feeds`, cookie, {
    repository: 'acme/api',
    events: ['push'],
  });
  expect(feed.status).toBe(201);
  const { feed: connected } = (await feed.json()) as { feed: { id: string } };
  // An incident to change, and whose timeline to read.
  const incident = await call(db, 'POST', `/api/channels/${channelId}/incident`, cookie, {
    id: messageId(NOW),
    severity: 2,
  });
  expect(incident.status).toBe(201);
  const { id: incidentId } = (await incident.json()) as { id: string };
  // Resolved: the channel may declare another, which is the declaration's own control.
  expect(
    (
      await call(db, 'PATCH', `/api/channels/${channelId}/incident/${incidentId}`, cookie, {
        status: 'resolved',
      })
    ).status,
  ).toBe(200);
  // A bookmark to remove (D-218).
  const bookmark = await call(db, 'POST', `/api/channels/${channelId}/bookmarks`, cookie, {
    url: 'https://example.test/runbook',
    title: 'Runbook',
  });
  expect(bookmark.status).toBe(201);
  const { id: bookmarkId } = (await bookmark.json()) as { id: string };
  // A work item of the workspace (D-254, D-364), given to its maker and placed in their My work, so My work's routes have
  // a row of theirs to answer with (D-386).
  const me = await call(db, 'GET', '/api/me', cookie);
  expect(me.status).toBe(200);
  const {
    user: { id: makerId },
  } = (await me.json()) as { user: { id: string } };
  const item = await call(db, 'POST', `/api/workspaces/${workspaceId}/work-items`, cookie, {
    title: 'Crossing',
    assigneeId: makerId,
  });
  expect(item.status).toBe(201);
  const { id: itemId } = (await item.json()) as { id: string };
  expect(
    (
      await call(db, 'PUT', `/api/workspaces/${workspaceId}/my-work/placements/${itemId}`, cookie, {
        section: 'today',
      })
    ).status,
  ).toBe(200);
  // A comment of it, to change and delete (D-366).
  const comment = await call(
    db,
    'POST',
    `/api/workspaces/${workspaceId}/work-items/${itemId}/comments`,
    cookie,
    { body: 'Crossing' },
  );
  expect(comment.status).toBe(201);
  const { id: commentId } = (await comment.json()) as { id: string };
  // A project of the workspace (D-364).
  const project = await call(db, 'POST', `/api/workspaces/${workspaceId}/projects`, cookie, {
    templateId: 'simple-list',
    name: 'Crossing',
  });
  expect(project.status).toBe(201);
  const {
    id: projectId,
    types: [projectType],
    statuses: [projectToDo, projectDone],
  } = (await project.json()) as {
    id: string;
    types: readonly { id: string }[];
    statuses: readonly { id: string }[];
  };
  if (projectType === undefined || projectToDo === undefined || projectDone === undefined)
    throw new Error('Simple list made no type or no statuses');
  // An item in it, so the project's snapshot holds a row (D-366).
  // Its description refers to the first item, and a message of the channel does, so each list of "Mentioned in" has a row
  // (D-391).
  const placed = await call(db, 'POST', `/api/workspaces/${workspaceId}/work-items`, cookie, {
    title: 'Crossing in a project',
    projectId,
    body: itemReferenceMarkdown(itemId, 'CR-1'),
    bodyFormat: 'markdown',
  });
  expect(placed.status).toBe(201);
  const { id: placedItemId } = (await placed.json()) as { id: string };
  expect(
    (
      await call(db, 'POST', `/api/channels/${channelId}/messages`, cookie, {
        id: messageId(NOW),
        content: `about ${itemReferenceMarkdown(itemId, 'CR-1')}`,
      })
    ).status,
  ).toBe(201);
  // A link from the first item to a third (plan G2), to read and remove; a link to the placed one is the make's to try.
  const linkedTo = await call(db, 'POST', `/api/workspaces/${workspaceId}/work-items`, cookie, {
    title: 'Crossing linked',
  });
  expect(linkedTo.status).toBe(201);
  const { id: linkedToId } = (await linkedTo.json()) as { id: string };
  const madeLink = await call(
    db,
    'POST',
    `/api/workspaces/${workspaceId}/work-items/${itemId}/links`,
    cookie,
    { kind: 'blocks', otherId: linkedToId },
  );
  expect(madeLink.status).toBe(201);
  const { id: linkId } = (await madeLink.json()) as { id: string };
  // A view of it shared with the project (D-377), so its views' list holds a row and a view's crossings name a real one.
  const view = await call(
    db,
    'POST',
    `/api/workspaces/${workspaceId}/projects/${projectId}/views`,
    cookie,
    {
      id: messageId(NOW),
      name: 'Crossing',
      kind: 'board',
      visibility: 'shared',
      definition: { v: 1 },
    },
  );
  expect(view.status).toBe(201);
  const { id: viewId } = (await view.json()) as { id: string };
  // The owner's personal view of the workspace (D-547), for the crossings of its own views; the lifecycle's seeding makes the shared one,
  // and an order has to name every view of its part.
  const workspaceView = await call(
    db,
    'POST',
    `/api/workspaces/${workspaceId}/item-views`,
    cookie,
    {
      id: messageId(NOW),
      name: 'Crossing',
      kind: 'list',
      visibility: 'personal',
      definition: { v: 1 },
    },
  );
  expect(workspaceView.status).toBe(201);
  const { id: workspaceViewId } = (await workspaceView.json()) as { id: string };
  // A label of the project (D-439), which renaming, ordering and deleting one act on.
  const label = await call(
    db,
    'POST',
    `/api/workspaces/${workspaceId}/projects/${projectId}/labels`,
    cookie,
    { id: messageId(new Date(NOW.getTime() + 1)), name: 'Crossing' },
  );
  expect(label.status).toBe(201);
  const { id: labelId } = (await label.json()) as { id: string };
  // A select field of the project with one option (D-457), which changing, ordering and deleting them act on.
  const fieldId = messageId(new Date(NOW.getTime() + 2));
  const optionId = messageId(new Date(NOW.getTime() + 3));
  const field = await call(
    db,
    'POST',
    `/api/workspaces/${workspaceId}/projects/${projectId}/fields`,
    cookie,
    {
      id: fieldId,
      name: 'Crossing',
      kind: 'select',
      options: [{ id: optionId, name: 'Crossing' }],
    },
  );
  expect(field.status).toBe(201);
  // An item template of the project (D-516), kept from an item in it, which reading, changing, ordering and deleting one act on.
  const templateId = messageId(new Date(NOW.getTime() + 4));
  const template = await call(
    db,
    'POST',
    `/api/workspaces/${workspaceId}/projects/${projectId}/item-templates`,
    cookie,
    { id: templateId, name: 'Crossing', fromItemId: placedItemId },
  );
  expect(template.status).toBe(201);
  // An item of the project that repeats (D-521), which reading, changing and deleting one act on.
  // Set on an item of its own, since an item belongs to one repeat at the most and the crossing sets one on the placed item.
  const repeating = await call(db, 'POST', `/api/workspaces/${workspaceId}/work-items`, cookie, {
    title: 'Crossing again',
    projectId,
  });
  expect(repeating.status).toBe(201);
  const { id: repeatingItemId } = (await repeating.json()) as { id: string };
  const repeatId = messageId(new Date(NOW.getTime() + 5));
  const repeat = await call(
    db,
    'POST',
    `/api/workspaces/${workspaceId}/projects/${projectId}/item-repeats`,
    cookie,
    { id: repeatId, fromItemId: repeatingItemId, rule: { unit: 'day', every: 1 } },
  );
  expect(repeat.status).toBe(201);
  const reminderId = messageId(new Date(NOW.getTime() + 6));
  const reminder = await call(
    db,
    'POST',
    `/api/workspaces/${workspaceId}/work-items/${itemId}/reminders`,
    cookie,
    { id: reminderId, remindAt: new Date(NOW.getTime() + 3_600_000).toISOString() },
  );
  expect(reminder.status).toBe(201);
  // A due date for it, then moved, so the project's recorded week holds a line (D-375): a first date is set, not moved, and
  // writes none.
  for (const dueOn of ['2026-12-30', '2026-12-31']) {
    const due = await call(
      db,
      'PATCH',
      `/api/workspaces/${workspaceId}/projects/${projectId}`,
      cookie,
      { dueOn },
    );
    expect(due.status).toBe(200);
  }
  // What a module made by `module:new` keeps of the workspace: a row, so that its list is proved not to show another workspace's.
  for (const seedModule of (await moduleSeeders()).values()) await seedModule(db, workspaceId);
  // The idea projects' seeder made (D-450), which reading, marking and noting one act on.
  const ideas = await call(
    db,
    'GET',
    `/api/workspaces/${workspaceId}/ideas?view=lifecycle`,
    cookie,
  );
  expect(ideas.status).toBe(200);
  const {
    data: [idea],
  } = (await ideas.json()) as { data: { id: string }[] };
  if (idea === undefined) throw new Error('the projects seeder made no idea');
  const ideaId = idea.id;
  // Two items in the trash (D-508): one of the project, whose deletion a restore and a purge act on, and one of no project.
  const [trashed] = await Promise.all(
    [projectId, undefined].map(async (of) => {
      const items = `/api/workspaces/${workspaceId}/work-items`;
      const doomed = await call(db, 'POST', items, cookie, {
        title: 'Crossing the trash',
        ...(of === undefined ? {} : { projectId: of }),
      });
      expect(doomed.status).toBe(201);
      const { id } = (await doomed.json()) as { id: string };
      const deleted = await call(db, 'DELETE', `${items}/${id}`, cookie);
      expect(deleted.status).toBe(200);
      const { deletionId } = (await deleted.json()) as { deletionId: string };
      return { deletionId, trashedItemId: id };
    }),
  );
  if (trashed === undefined) throw new Error('nothing went to the trash');
  // A second idea, on Sonra: what a merge goes into, "reconsider now" brings back and an undo takes back (D-450).
  const laterIdeaId = messageId(new Date(NOW.getTime() + 2));
  const laterIdea = await call(db, 'POST', `/api/workspaces/${workspaceId}/ideas`, cookie, {
    id: laterIdeaId,
    title: 'Crossing later',
    detail: { kind: 'idea' },
    source: 'web',
  });
  expect(laterIdea.status).toBe(201);
  const sonra = await call(
    db,
    'POST',
    `/api/workspaces/${workspaceId}/ideas/${laterIdeaId}/decision`,
    cookie,
    { value: 'later', reason: 'Crossing', revisitIn: '1m', basedOn: null },
  );
  expect(sonra.status).toBe(200);
  const { eventId: laterEventId } = (await sonra.json()) as { eventId: string };
  // A third, decided Yap: what a convert makes work of, in the workspace's project (plan PR 5).
  const doIdeaId = messageId(new Date(NOW.getTime() + 3));
  const doIdea = await call(db, 'POST', `/api/workspaces/${workspaceId}/ideas`, cookie, {
    id: doIdeaId,
    title: 'Crossing to work',
    detail: { kind: 'idea' },
    source: 'web',
  });
  expect(doIdea.status).toBe(201);
  const yap = await call(
    db,
    'POST',
    `/api/workspaces/${workspaceId}/ideas/${doIdeaId}/decision`,
    cookie,
    { value: 'do', basedOn: null },
  );
  expect(yap.status).toBe(200);
  // A fourth, just captured: what a merge takes away (the seeded idea became work, which is never merged).
  const freshIdeaId = messageId(new Date(NOW.getTime() + 4));
  const freshIdea = await call(db, 'POST', `/api/workspaces/${workspaceId}/ideas`, cookie, {
    id: freshIdeaId,
    title: 'Crossing fresh',
    detail: { kind: 'idea' },
    source: 'web',
  });
  expect(freshIdea.status).toBe(201);
  // A fifth, decided Yap and made work, with no GitHub issue yet: what opening or linking one acts on (D-454).
  const workIdeaId = messageId(new Date(NOW.getTime() + 5));
  const workIdea = await call(db, 'POST', `/api/workspaces/${workspaceId}/ideas`, cookie, {
    id: workIdeaId,
    title: 'Crossing to GitHub',
    detail: { kind: 'idea' },
    source: 'web',
  });
  expect(workIdea.status).toBe(201);
  const workYap = await call(
    db,
    'POST',
    `/api/workspaces/${workspaceId}/ideas/${workIdeaId}/decision`,
    cookie,
    { value: 'do', basedOn: null },
  );
  expect(workYap.status).toBe(200);
  const work = await call(
    db,
    'POST',
    `/api/workspaces/${workspaceId}/ideas/${workIdeaId}/convert`,
    cookie,
    { id: messageId(new Date(NOW.getTime() + 6)), projectId, shape: 'single' },
  );
  expect(work.status).toBe(201);
  const {
    items: [ideaWork],
  } = (await work.json()) as { items: { id: string }[] };
  if (ideaWork === undefined) throw new Error('the convert made no work');
  const ideaWorkItemId = ideaWork.id;
  // An incoming webhook to revoke (D-245).
  const hook = await call(db, 'POST', `/api/channels/${channelId}/incoming-webhooks`, cookie, {
    name: 'CI',
  });
  expect(hook.status).toBe(201);
  const {
    webhook: { id: webhookId },
  } = (await hook.json()) as { webhook: { id: string } };
  const outgoing = await call(db, 'POST', `/api/channels/${channelId}/outgoing-webhooks`, cookie, {
    name: 'External CI',
    url: 'https://example.com/hook',
    events: ['message.created'],
  });
  expect(outgoing.status).toBe(201);
  const {
    webhook: { id: outgoingWebhookId },
  } = (await outgoing.json()) as { webhook: { id: string } };
  expect(
    (
      await call(
        db,
        'POST',
        `/api/channels/${channelId}/outgoing-webhooks/${outgoingWebhookId}/test`,
        cookie,
      )
    ).status,
  ).toBe(204);
  const delivery = await db
    .updateTable('webhook_deliveries')
    .set({ state: 'failed', completed_at: NOW, last_error: 'permanent_http' })
    .where('webhook_id', '=', outgoingWebhookId)
    .returning('id')
    .executeTakeFirstOrThrow();
  const deliveryId = delivery.id;
  await db
    .insertInto('webhook_delivery_attempts')
    .values({
      id: crypto.randomUUID(),
      delivery_id: deliveryId,
      attempted_at: NOW,
      duration_ms: 1,
      status: 400,
      error: 'http_error',
    })
    .execute();
  // A ready export, its archive in the store: the one download its owner may make.
  const exportId = messageId(new Date(NOW.getTime() + 7));
  const { user_id: ownerId } = await db
    .selectFrom('workspace_members')
    .select('user_id')
    .where('workspace_id', '=', workspaceId)
    .where('role', '=', 'owner')
    .executeTakeFirstOrThrow();
  // Something a module told the owner, in the core's inbox (D-286): a list of it that is empty would prove nothing.
  await db
    .insertInto('inbox_entries')
    .values({
      id: messageId(new Date(NOW.getTime() + 8)),
      workspace_id: workspaceId,
      user_id: ownerId,
      module: 'projects',
      kind: 'work_item_assigned',
      subject_type: 'work_item',
      subject_id: itemId,
      params: JSON.stringify({ title: 'Crossing' }),
      created_at: NOW,
    })
    .execute();
  // The workspace's installation of the App, and its owner's own authorization: what making an issue needs.
  await db
    .insertInto('github_app_installations')
    .values({
      id: crypto.randomUUID(),
      workspace_id: workspaceId,
      installation_id: '31',
      account_login: 'acme',
      account_type: 'Organization',
      connected_by: ownerId,
      connected_at: NOW,
    })
    .execute();
  await keepAuthorization(
    db,
    { clock, cipher: credentialCipher(DEVELOPMENT_ENCRYPTION_KEY) },
    ownerId,
    { id: 501, login: 'owner-dev' },
    GITHUB_APP.grantUser(),
  );
  const archive = `${workspacePrefix(workspaceId)}exports/${exportId}.tar`;
  await STORE.put(archive, new Uint8Array(1024), 'application/x-tar');
  await db
    .insertInto('workspace_exports')
    .values({
      id: exportId,
      workspace_id: workspaceId,
      requested_by: ownerId,
      status: 'ready',
      storage_key: archive,
      size_bytes: '1024',
      created_at: NOW,
      expires_at: new Date(NOW.getTime() + 60_000),
    })
    .execute();
  return {
    ...(companyIdentity
      ? await aCompanyCatalogue(db, clock, workspaceId, ownerId)
      : { companyDomainId: crypto.randomUUID(), companyConnectionId: crypto.randomUUID() }),
    workspaceId,
    channelId,
    messageId: root,
    colleaguesMessageId,
    replyId,
    attachmentId,
    unsentAttachmentId,
    memberId: member.userId,
    invitationId: made.id,
    recipientId: made.id,
    feedId: connected.id,
    versionId: version.id,
    incidentId,
    bookmarkId,
    itemId,
    projectId,
    projectTypeId: projectType.id,
    projectToDoId: projectToDo.id,
    projectDoneId: projectDone.id,
    commentId,
    viewId,
    workspaceViewId,
    labelId,
    fieldId,
    optionId,
    templateId,
    repeatId,
    reminderId,
    placedItemId,
    linkId,
    ...trashed,
    ideaId,
    laterIdeaId,
    laterEventId,
    doIdeaId,
    freshIdeaId,
    ideaWorkItemId,
    webhookId,
    outgoingWebhookId,
    deliveryId,
    exportId,
  };
};

const NEVER_EXISTED: Ids = {
  companyDomainId: '00000000-0000-4000-8000-000000000000',
  companyConnectionId: '00000000-0000-4000-8000-000000000000',
  workspaceId: '00000000-0000-4000-8000-000000000000',
  channelId: '00000000-0000-4000-8000-000000000000',
  messageId: '00000000-0000-4000-8000-000000000000',
  attachmentId: '00000000-0000-4000-8000-000000000000',
  unsentAttachmentId: '00000000-0000-4000-8000-000000000000',
  memberId: '00000000-0000-4000-8000-000000000000',
  invitationId: '00000000-0000-4000-8000-000000000000',
  recipientId: '00000000-0000-4000-8000-000000000000',
  feedId: '00000000-0000-4000-8000-000000000000',
  versionId: '00000000-0000-4000-8000-000000000000',
  incidentId: '00000000-0000-4000-8000-000000000000',
  bookmarkId: '00000000-0000-4000-8000-000000000000',
  itemId: '00000000-0000-4000-8000-000000000000',
  projectId: '00000000-0000-4000-8000-000000000000',
  webhookId: '00000000-0000-4000-8000-000000000000',
  outgoingWebhookId: '00000000-0000-4000-8000-000000000000',
  deliveryId: '00000000-0000-4000-8000-000000000000',
  exportId: '00000000-0000-4000-8000-000000000000',
};

const NOT_A_UUID: Ids = {
  companyDomainId: 'not-a-uuid',
  companyConnectionId: 'not-a-uuid',
  workspaceId: 'not-a-uuid',
  channelId: 'not-a-uuid',
  messageId: 'not-a-uuid',
  attachmentId: 'not-a-uuid',
  unsentAttachmentId: 'not-a-uuid',
  memberId: 'not-a-uuid',
  invitationId: 'not-a-uuid',
  recipientId: 'not-a-uuid',
  feedId: 'not-a-uuid',
  versionId: 'not-a-uuid',
  incidentId: 'not-a-uuid',
  bookmarkId: 'not-a-uuid',
  itemId: 'not-a-uuid',
  projectId: 'not-a-uuid',
  webhookId: 'not-a-uuid',
  outgoingWebhookId: 'not-a-uuid',
  deliveryId: 'not-a-uuid',
  exportId: 'not-a-uuid',
};

/** What a tenant is seeded as: the two things that change the rows it needs. */
interface Variant {
  readonly guestMember: boolean;
  readonly companyIdentity: boolean;
}

const variantKey = (variant: Variant): string =>
  `${String(variant.guestMember)}/${String(variant.companyIdentity)}`;

/** What a tenant crossing reads: the owner of a workspace, a stranger with a workspace of their own, and the owner's ids. */
interface CrossingWorld {
  readonly ownerUser: Awaited<ReturnType<typeof aSignedInUser>>;
  readonly stranger: string;
  readonly theirs: Ids & { readonly replyId: string };
}

/** What a list case reads: one member of two workspaces with data in both. */
interface ListWorld {
  readonly member: string;
  readonly first: Ids & { readonly replyId: string };
  readonly second: Ids & { readonly replyId: string };
}

const seedCrossing = async (db: Executor, variant: Variant): Promise<CrossingWorld> => {
  const ownerUser = await aSignedInUser(db, clock, 'xt-owner');
  const stranger = await signedIn(db, 'xt-stranger');
  const theirs = await aTenant(
    db,
    ownerUser.cookie,
    'xt-theirs',
    variant.guestMember,
    variant.companyIdentity,
  );
  await aTenant(db, stranger, 'xt-own');
  return { ownerUser, stranger, theirs };
};

const seedList = async (db: Executor, variant: Variant): Promise<ListWorld> => {
  const member = await signedIn(db, 'xt-both');
  const first = await aTenant(db, member, 'xt-first', variant.guestMember, variant.companyIdentity);
  const second = await aTenant(
    db,
    member,
    'xt-second',
    variant.guestMember,
    variant.companyIdentity,
  );
  return { member, first, second };
};

// A discard names an upload nobody has sent; everything else, the one the root carries.
// A change of a Sonra (D-450) names the idea on Sonra; a convert, the idea decided Yap; a merge, the one just captured.
const aimedBy = (crossing: CrossTenantCase, ids: Ids): Ids => {
  if (crossing.unsent === true) return { ...ids, attachmentId: ids.unsentAttachmentId };
  if (crossing.colleagues === true && ids.colleaguesMessageId !== undefined)
    return { ...ids, messageId: ids.colleaguesMessageId };
  if (crossing.laterIdea === true && ids.laterIdeaId !== undefined)
    return { ...ids, ideaId: ids.laterIdeaId };
  if (crossing.doIdea === true && ids.doIdeaId !== undefined)
    return { ...ids, ideaId: ids.doIdeaId };
  if (crossing.freshIdea === true && ids.freshIdeaId !== undefined)
    return { ...ids, ideaId: ids.freshIdeaId };
  if (crossing.ideaWork === true && ids.ideaWorkItemId !== undefined)
    return { ...ids, itemId: ids.ideaWorkItemId };
  if (crossing.trashed === true && ids.trashedItemId !== undefined)
    return { ...ids, itemId: ids.trashedItemId };
  return ids;
};

/** What a person in a suspended workspace may do still, and why (D-569). */
const STILL_ONES_OWN: Readonly<Record<string, string>> = {
  'DELETE /api/workspaces/:workspaceId/deletion':
    'an owner takes back a deletion asked for before, and it is suspended as it was',
  'DELETE /api/attachments/:attachmentId':
    'their own upload that no message carries, which the sweep would remove too; a deleted workspace’s is theirs to remove as well',
};

/**
 * How many files the suite is split into. A part file takes its number from its own name. One for each worker of the pool
 * (`WORKERS`, `scripts/test-all.ts`): a part seeds its worlds before its first case, several seconds of requests, so each
 * part more than there are workers is that work done again. Two workers ran the same 363 cases in 70 s as sixteen parts, 27 s
 * as four, 29 s as three and 19 s as two (#2328).
 */
export const CROSS_TENANT_PARTS = 2;

const PART_FILE = /cross-tenant-(\d+)\.integration\.test\.ts$/;

/** The part a file is, from its name; anything else is refused rather than registering nothing. */
export const crossTenantPartOf = (file: string): number => {
  const part = Number(PART_FILE.exec(file)?.[1]);
  if (!Number.isInteger(part) || part < 1 || part > CROSS_TENANT_PARTS)
    throw new Error(`${file} is not a cross-tenant part 1..${String(CROSS_TENANT_PARTS)}`);
  return part;
};

/**
 * This file's share of the cases, every `CROSS_TENANT_PARTS`-th: `crossings` registers the tenant crossings and `lists`
 * the one-member-two-workspaces cases, each inside the file's own `describe('integration: …')`, which is what the
 * integration run selects files by (`enforcement.test.ts`).
 */
export const crossTenantPart = (
  file: string,
): { readonly crossings: () => void; readonly lists: () => void } => {
  const part = crossTenantPartOf(file);
  /** Each describe counts its own cases, so the order a part calls them in cannot move a case. */
  const shareOfThisPart = (): (() => boolean) => {
    let index = 0;
    return () => index++ % CROSS_TENANT_PARTS === part - 1;
  };

  /**
   * The worlds this file's cases cross, seeded once in a database of the file's own and committed there. A case then
   * makes only its own handful of requests inside a transaction that is rolled back, where it used to seed two
   * tenants of some sixty requests each: about a second of CPU a case, which a loaded machine stretched past the
   * five seconds a test has (#1511). What a case does to the world (archive a channel, promote a member) is undone
   * with its transaction, as before.
   */
  let cloned: ClonedDatabase | undefined;
  const crossingWorlds = new Map<string, CrossingWorld>();
  const listWorlds = new Map<string, ListWorld>();
  const crossingKeysNeeded = new Map<string, Variant>();
  const listKeysNeeded = new Map<string, Variant>();
  const database = (): Executor => {
    if (cloned === undefined) throw new Error('the cross-tenant world was not seeded');
    return cloned.db;
  };

  beforeAll(async () => {
    cloned = await cloneIntegrationDatabase();
    for (const [key, variant] of crossingKeysNeeded) {
      crossingWorlds.set(key, await seedCrossing(cloned.db, variant));
    }
    for (const [key, variant] of listKeysNeeded) {
      listWorlds.set(key, await seedList(cloned.db, variant));
    }
  }, CLONE_HOOK_MS * 4);

  afterAll(async () => {
    await closeIntegrationDatabase();
    await cloned?.drop();
  }, DROP_HOOK_MS);

  const crossings = (): void => {
    const mine = shareOfThisPart();
    for (const [key, crossing] of Object.entries(CROSS_TENANT)) {
      const [method = '', path = ''] = key.split(' ');

      for (const [what, query] of queriesFor(crossing)) {
        if (!mine()) continue;
        const variant: Variant = {
          guestMember: crossing.guestMember === true,
          companyIdentity: crossing.companyIdentity === true,
        };
        const worldKey = variantKey(variant);
        crossingKeysNeeded.set(worldKey, variant);
        test(`${key}${what} answers 404 across a tenant boundary, as if it did not exist`, async () => {
          const world = crossingWorlds.get(worldKey);
          if (world === undefined) throw new Error('the cross-tenant world was not seeded');
          await withRollback(async (db) => {
            const { ownerUser, stranger, theirs } = world;
            const owner = ownerUser.cookie;
            if (crossing.archived === true) {
              const archived = await call(db, 'DELETE', `/api/channels/${theirs.channelId}`, owner);
              expect(archived.status).toBe(204);
            }
            const body = crossing.body?.(NOW, { ...theirs, userId: ownerUser.userId });

            const across = await call(
              db,
              method,
              pathFor(`${path}${query}`, aimedBy(crossing, theirs)),
              stranger,
              body,
            );
            expect(across.status).toBe(404);
            const refusal: unknown = await across.json();
            expect(refusal).toMatchObject({ error: { code: crossing.refusal } });

            for (const ids of [NEVER_EXISTED, NOT_A_UUID]) {
              const elsewhere = await call(
                db,
                method,
                pathFor(`${path}${query}`, aimedBy(crossing, ids)),
                stranger,
                body,
              );
              expect({ status: elsewhere.status, body: await elsewhere.json() }).toEqual({
                status: 404,
                body: refusal,
              });
            }

            await markSuspended(db, theirs.workspaceId, NOW);
            const asked = async (cookie: string): Promise<{ status: number; body: unknown }> => {
              const response = await call(
                db,
                method,
                pathFor(`${path}${query}`, aimedBy(crossing, theirs)),
                cookie,
                body,
              );
              return { status: response.status, body: await response.json() };
            };
            expect(await asked(stranger)).toEqual({ status: 404, body: refusal });
            if (STILL_ONES_OWN[key] === undefined)
              expect(await asked(owner)).toEqual(
                path.startsWith('/api/workspaces/:workspaceId') ||
                  crossing.refusal === 'WORKSPACE_NOT_FOUND'
                  ? {
                      status: 403,
                      body: {
                        error: {
                          code: 'WORKSPACE_SUSPENDED',
                          message: 'The administrator of this server has suspended this workspace.',
                          details: {
                            workspaceId: theirs.workspaceId,
                            suspendedAt: NOW.toISOString(),
                            reason: REASON,
                          },
                        },
                      },
                    }
                  : { status: 404, body: refusal },
              );
            await markLifted(db, theirs.workspaceId, NOW);

            if (crossing.secondOwner === true) {
              await db
                .updateTable('workspace_members')
                .set({ role: 'owner' })
                .where('workspace_id', '=', theirs.workspaceId)
                .where('user_id', '=', theirs.memberId)
                .execute();
            }
            if (crossing.scheduled === true) {
              const scheduled = await call(
                db,
                'PUT',
                `/api/channels/${theirs.channelId}/scheduled/${theirs.messageId}`,
                owner,
                {
                  content: 'now, please',
                  sendAt: new Date(NOW.getTime() + 3_600_000).toISOString(),
                },
              );
              expect(scheduled.status).toBe(200);
            }
            const own = await call(
              db,
              method,
              pathFor(`${path}${query}`, aimedBy(crossing, theirs)),
              owner,
              body,
            );
            expect({ status: own.status, ok: own.ok }).toEqual({ status: own.status, ok: true });
          }, database());
        });
      }
    }
  };

  /**
   * One person in two workspaces, with data in both: what the list of one holds of the other.
   *
   * The strangers above are refused before any query runs, so a list that forgot its `workspace_id`
   * filter would pass them all and show a member the rows of their other workspace.
   */
  const lists = (): void => {
    const mine = shareOfThisPart();
    for (const [key, crossing] of listEndpoints()) {
      if (!mine()) continue;
      const [method = '', path = ''] = key.split(' ');
      const [, query = ''] = queriesFor(crossing)[0] ?? [];

      const variant: Variant = {
        guestMember: crossing.guestMember === true,
        companyIdentity: crossing.companyIdentity === true,
      };
      const worldKey = variantKey(variant);
      listKeysNeeded.set(worldKey, variant);
      test(`${key} lists nothing of the member's other workspace`, async () => {
        const world = listWorlds.get(worldKey);
        if (world === undefined) throw new Error('the cross-tenant world was not seeded');
        await withRollback(async (db) => {
          const { member, first, second } = world;

          const directions: readonly (readonly [Ids, Ids])[] = [
            [first, second],
            [second, first],
          ];
          for (const [here, other] of directions) {
            const own = await call(
              db,
              method,
              pathFor(`${path}${query}`, aimedBy(crossing, here)),
              member,
            );
            expect(own.ok).toBe(true);
            const text = await own.text();
            // A list that holds nothing cannot leak: it would pass this case and prove nothing.
            const isJson = own.headers.get('content-type')?.includes('json') === true;
            if (isJson && EMPTY_FOR_THE_SEED[key] === undefined && rowsIn(JSON.parse(text)) === 0) {
              throw new Error(
                `${key} answered no rows for a workspace that owns data, so this case proves nothing about it: seed a row for it in aTenant`,
              );
            }
            for (const [name, id] of Object.entries<string>({ ...other })) {
              expect({ endpoint: key, field: name, leaked: text.includes(id) }).toEqual({
                endpoint: key,
                field: name,
                leaked: false,
              });
            }
          }
        }, database());
      });
    }
  };

  return { crossings, lists };
};
