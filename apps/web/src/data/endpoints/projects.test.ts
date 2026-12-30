/**
 * The projects module's client against the paths `API.md` gives its work-item endpoints, and the method and body the contract says. The
 * answers are real shapes, so the schema check of `http.ts` is exercised too: an endpoint wired to the wrong schema fails here.
 */
import { describe, expect, test } from 'bun:test';
import type {
  ChangedWorkItems,
  CreateProjectFieldRequest,
  DashboardItemPage,
  DeletedWorkItems,
  Project,
  ProjectField,
  ProjectFieldOption,
  ProjectOverview,
  ProjectSnapshot,
  ProjectViewsReceived,
  RestoredWorkItems,
  SavedViewReceived,
  WorkItem,
} from '@purlay/types';
import { ApiError } from '../errors';
import { createHttp } from '../http';
import { createProjectsApi } from './projects';

const ID = '0199155c-8100-7b7f-8c11-2a4d3f9e1b70';
const ITEM = '0199155c-8100-7b7f-8c11-2a4d3f9e1b71';
const item: WorkItem = {
  id: ITEM,
  rank: null,
  title: 'İş planı',
  body: '',
  bodyFormat: 'plain',
  state: 'open',
  assigneeId: null,
  createdBy: ID,
  createdAt: '2026-09-09T08:00:00.000Z',
  updatedAt: '2026-09-09T08:00:00.000Z',
  updatedBy: ID,
  projectId: null,
  typeId: null,
  statusId: null,
  parentId: null,
  number: null,
  priority: 'none',
  commentCount: 0,
  depth: 1,
  startsOn: null,
  dueOn: null,
  estimateMinutes: null,
  remainingMinutes: null,
  completedAt: null,
};

interface Call {
  readonly method: string;
  readonly url: string;
  readonly body: unknown;
}

const harness = (
  answer: unknown,
  status = 200,
): { api: ReturnType<typeof createProjectsApi>; calls: Call[] } => {
  const calls: Call[] = [];
  const fetchFn = ((url: string, init: RequestInit) => {
    calls.push({
      method: String(init.method),
      url,
      body: typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    });
    return Promise.resolve(new Response(JSON.stringify(answer), { status }));
  }) as unknown as typeof fetch;
  return { api: createProjectsApi(createHttp(fetchFn)), calls };
};

describe('the projects endpoints', () => {
  test('the items with no project are read from the workspace’s path with GET and decoded', async () => {
    const list = harness({ data: [item], nextCursor: null });
    expect(await list.api.workItems(ID, { project: 'none', state: 'open' })).toEqual({
      data: [item],
      nextCursor: null,
    });
    expect(list.calls).toEqual([
      {
        method: 'GET',
        url: `/api/workspaces/${ID}/work-items?project=none&state=open`,
        body: undefined,
      },
    ]);
  });

  test('My work is read with its filters and placed, moved and unplaced at its paths (D-386)', async () => {
    const placement = {
      section: 'today',
      rank: 'V',
      updatedAt: '2026-12-09T08:00:00.000Z',
    } as const;
    const list = harness({ data: [item], nextCursor: null, placements: { [ITEM]: placement } });
    expect(await list.api.myWork(ID, { state: 'open', limit: 100, after: 'x' })).toEqual({
      data: [item],
      nextCursor: null,
      placements: { [ITEM]: placement },
    });
    expect(list.calls).toEqual([
      {
        method: 'GET',
        url: `/api/workspaces/${ID}/my-work?state=open&limit=100&after=x`,
        body: undefined,
      },
    ]);
    const made = harness({ data: [item], nextCursor: null });
    expect(
      await made.api.myWorkItems(ID, { list: 'made', state: 'open', limit: 50, before: ITEM }),
    ).toEqual({ data: [item], nextCursor: null });
    expect(made.calls).toEqual([
      {
        method: 'GET',
        url: `/api/workspaces/${ID}/my-work/items?list=made&state=open&limit=50&before=${ITEM}`,
        body: undefined,
      },
    ]);
    const place = harness({ itemId: ITEM, placement });
    expect(await place.api.placeMyWorkItem(ID, ITEM, { section: 'today', after: null })).toEqual({
      itemId: ITEM,
      placement,
    });
    expect(place.calls).toEqual([
      {
        method: 'PUT',
        url: `/api/workspaces/${ID}/my-work/placements/${ITEM}`,
        body: { section: 'today', after: null },
      },
    ]);
    const many = harness({ placements: [{ itemId: ITEM, placement: null }] });
    expect(
      await many.api.placeMyWorkItems(ID, { placements: [{ itemId: ITEM, section: null }] }),
    ).toEqual({ placements: [{ itemId: ITEM, placement: null }] });
    expect(many.calls).toEqual([
      {
        method: 'PUT',
        url: `/api/workspaces/${ID}/my-work/placements`,
        body: { placements: [{ itemId: ITEM, section: null }] },
      },
    ]);
    const unplace = harness(null, 204);
    await unplace.api.unplaceMyWorkItem(ID, ITEM);
    expect(unplace.calls).toEqual([
      {
        method: 'DELETE',
        url: `/api/workspaces/${ID}/my-work/placements/${ITEM}`,
        body: undefined,
      },
    ]);
    // A page that is not the contract's is refused.
    const broken = harness({ data: [item], nextCursor: null });
    expect(
      await broken.api.myWork(ID, {}).then(
        () => 'read',
        () => 'refused',
      ),
    ).toBe('refused');
  });

  test('one item is read at its own path with GET', async () => {
    const one = harness(item);
    expect(await one.api.workItem(ID, ITEM)).toEqual(item);
    expect(one.calls).toEqual([
      { method: 'GET', url: `/api/workspaces/${ID}/work-items/${ITEM}`, body: undefined },
    ]);
  });

  test('an item is made with POST, changed with PATCH and deleted with DELETE at its own path', async () => {
    const make = harness(item, 201);
    expect(await make.api.createWorkItem(ID, { title: 'İş planı' })).toEqual(item);
    expect(make.calls).toEqual([
      { method: 'POST', url: `/api/workspaces/${ID}/work-items`, body: { title: 'İş planı' } },
    ]);
    const batch = harness({ items: [item] }, 201);
    const lines = { items: [{ id: ITEM, title: 'Iğdır şubesi' }] };
    expect(await batch.api.createWorkItems(ID, lines)).toEqual({ items: [item] });
    expect(batch.calls).toEqual([
      { method: 'POST', url: `/api/workspaces/${ID}/work-items/batch`, body: lines },
    ]);
    const copy = harness({ items: [item], left: [] }, 201);
    const asked = { id: ID, subItems: true };
    expect(await copy.api.duplicateWorkItem(ID, ITEM, asked)).toEqual({ items: [item], left: [] });
    expect(copy.calls).toEqual([
      { method: 'POST', url: `/api/workspaces/${ID}/work-items/${ITEM}/duplicate`, body: asked },
    ]);
    // A change answers who changed the item before it, too (design §6.25).
    const change = harness({ ...item, state: 'done', previousUpdatedBy: ID });
    expect(await change.api.updateWorkItem(ID, ITEM, { state: 'done' })).toMatchObject({
      state: 'done',
      previousUpdatedBy: ID,
    });
    expect(change.calls).toEqual([
      {
        method: 'PATCH',
        url: `/api/workspaces/${ID}/work-items/${ITEM}`,
        body: { state: 'done' },
      },
    ]);
    // A server older than the field answers the item alone: taken as nobody known.
    const older = harness({ ...item, state: 'done' });
    expect((await older.api.updateWorkItem(ID, ITEM, { state: 'done' })).previousUpdatedBy).toBe(
      null,
    );
    const remove = harness(null, 204);
    await remove.api.deleteWorkItem(ID, ITEM);
    expect(remove.calls).toEqual([
      { method: 'DELETE', url: `/api/workspaces/${ID}/work-items/${ITEM}`, body: undefined },
    ]);
    // A server that keeps what it deletes answers 200 with what it took: read as done all the same, or the screen would put
    // back an item that is gone.
    const deleted = { deletionId: ID, subItems: 2 };
    expect(await harness(deleted, 200).api.deleteWorkItem(ID, ITEM)).toEqual(deleted);
  });

  test('a trash is read a page at a time and emptied up to what was seen, a project’s and that of the items in none', async () => {
    const page = { data: [], nextCursor: null, items: 0 };
    const read = harness(page);
    expect(await read.api.trash(ID, ITEM, undefined)).toEqual(page);
    await read.api.trash(ID, null, ITEM);
    const emptied = harness({ items: 3 });
    expect(await emptied.api.emptyTrash(ID, ITEM, ID)).toEqual({ items: 3 });
    await emptied.api.emptyTrash(ID, null, ID);
    expect([...read.calls, ...emptied.calls].map(({ method, url }) => [method, url])).toEqual([
      ['GET', `/api/workspaces/${ID}/projects/${ITEM}/trash`],
      ['GET', `/api/workspaces/${ID}/trash?before=${ITEM}`],
      ['DELETE', `/api/workspaces/${ID}/projects/${ITEM}/trash?through=${ID}`],
      ['DELETE', `/api/workspaces/${ID}/trash?through=${ID}`],
    ]);
  });

  test('a deletion is found by its item, put back and deleted for good by its own id', async () => {
    const entry = {
      deletionId: ID,
      itemId: ITEM,
      number: 4,
      typeId: null,
      title: 'İş planı',
      subItems: 0,
      deletedAt: '2026-09-09T08:00:00.000Z',
      deletedBy: null,
      purgeAt: '2026-10-09T08:00:00.000Z',
      mayRestore: true,
      mayPurge: false,
    };
    const found = harness({ projectId: null, entry });
    expect(await found.api.trashedItem(ID, ITEM)).toEqual({ projectId: null, entry });
    const back = harness({ item, restored: 1, movedToTop: false, linksDropped: 0 });
    expect((await back.api.restoreFromTrash(ID, ITEM)).restored).toBe(1);
    const gone = harness(null, 204);
    await gone.api.purgeFromTrash(ID, ITEM);
    const calls = [...found.calls, ...back.calls, ...gone.calls];
    expect(calls.map(({ method, url }) => [method, url])).toEqual([
      ['GET', `/api/workspaces/${ID}/work-items/${ITEM}/trash`],
      ['POST', `/api/workspaces/${ID}/trash/${ITEM}/restore`],
      ['DELETE', `/api/workspaces/${ID}/trash/${ITEM}`],
    ]);
  });

  test('the overview is read with the viewer’s own day, and the archived projects a page at a time', async () => {
    const overview: ProjectOverview = {
      rows: [
        {
          projectId: ITEM,
          name: 'Ofis taşıma',
          leadId: null,
          health: 'late',
          reason: { code: 'project_overdue', date: '2026-11-25' },
          stage: null,
          stageDueOn: null,
          dueOn: null,
          date: '2026-11-25',
          daysOver: 5,
          openItems: 3,
          overdueItems: 0,
          totalItems: 4,
          doneItems: 1,
          containerItems: 0,
          finishedAt: null,
        },
      ],
      noProjectCount: 7,
      myOpenCount: 4,
    };
    const read = harness(overview);
    expect(await read.api.projectOverview(ID, '2026-11-30')).toEqual(overview);
    expect(read.calls).toEqual([
      {
        method: 'GET',
        url: `/api/workspaces/${ID}/project-overview?today=2026-11-30`,
        body: undefined,
      },
    ]);
    const project: Project = {
      id: ITEM,
      name: 'Eski iş',
      key: 'EI',
      description: '',
      leadId: null,
      startsOn: null,
      dueOn: null,
      archivedAt: '2026-11-01T08:00:00.000Z',
      templateName: 'Simple list',
      createdBy: ID,
      createdAt: '2026-09-09T08:00:00.000Z',
      updatedAt: '2026-11-01T08:00:00.000Z',
    };
    const archived = harness({ data: [project], nextCursor: null });
    expect(await archived.api.projects(ID, { archived: true, before: ITEM })).toEqual({
      data: [project],
      nextCursor: null,
    });
    expect(archived.calls[0]?.url).toBe(
      `/api/workspaces/${ID}/projects?archived=true&before=${ITEM}`,
    );
  });

  test('the fields alone are read with GET from the project’s path and decoded', async () => {
    const read = harness({ projectId: ITEM, fields: [] });
    expect(await read.api.projectFields(ID, ITEM)).toEqual({ projectId: ITEM, fields: [] });
    expect(read.calls).toEqual([
      { method: 'GET', url: `/api/workspaces/${ID}/projects/${ITEM}/fields`, body: undefined },
    ]);
  });

  test('a project’s snapshot is read whole from its own path, the compact rows decoded', async () => {
    const snapshot: ProjectSnapshot = {
      projectId: ITEM,
      items: [
        {
          id: ID,
          number: 1,
          rank: 'V',
          priority: 'high',
          commentCount: 3,
          parentId: null,
          depth: 1,
          typeId: ID,
          title: 'Onay Aşaması',
          state: 'open',
          statusId: ID,
          assigneeId: null,
          startsOn: '2026-11-29',
          dueOn: '2026-12-13',
          estimateMinutes: null,
          remainingMinutes: null,
          completedAt: null,
          updatedAt: '2026-11-30T09:00:00.000Z',
          updatedBy: ID,
          createdBy: null,
        },
      ],
    };
    const read = harness(snapshot);
    expect(await read.api.projectSnapshot(ID, ITEM)).toEqual(snapshot);
    expect(read.calls).toEqual([
      { method: 'GET', url: `/api/workspaces/${ID}/projects/${ITEM}/items`, body: undefined },
    ]);
    const odd = await harness({ projectId: ITEM, items: [{ id: ID }] })
      .api.projectSnapshot(ID, ITEM)
      .then(
        () => 'taken',
        () => 'refused',
      );
    expect(odd).toBe('refused');
  });

  test('a 409 keeps its status and its code, so a screen can say which limit or which gate', async () => {
    const full = harness(
      {
        error: {
          code: 'STAGE_HAS_OPEN_ITEMS',
          message: 'open',
          details: { open: 2, container: true },
        },
      },
      409,
    );
    const failure = await full.api.updateWorkItem(ID, ITEM, { state: 'done' }).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(ApiError);
    expect((failure as ApiError).code).toBe('STAGE_HAS_OPEN_ITEMS');
    expect((failure as ApiError).status).toBe(409);
  });

  test('a blocked finish carries its blockers and whether the caller may finish it anyway (D-378)', async () => {
    const blocker = {
      id: ID,
      key: 'TED-9',
      title: 'Tedarikçi onayı',
      projectId: null,
      archived: false,
    };
    const refused = harness(
      {
        error: {
          code: 'BLOCKED_BY_OPEN_ITEM',
          message: 'blocked',
          details: { blockers: [blocker], count: 3, mayOverride: true },
        },
      },
      409,
    );
    const failure = await refused.api.updateWorkItem(ID, ITEM, { state: 'done' }).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(failure).toMatchObject({
      code: 'BLOCKED_BY_OPEN_ITEM',
      blocked: { blockers: [blocker], count: 3, mayOverride: true },
    });
  });

  test('a link refused for a loop names the loop, and one refused as a duplicate names the link there is', async () => {
    const step = { id: ITEM, key: 'IZM-3', title: 'Keşif' };
    const loop = await harness(
      { error: { code: 'LINK_CYCLE', message: 'loop', details: { path: [step] } } },
      409,
    )
      .api.createLink(ID, ITEM, { kind: 'blocks', otherId: ID })
      .catch((error: unknown) => error);
    expect(loop).toMatchObject({ code: 'LINK_CYCLE', cycle: [step] });
    const link = { id: ID, kind: 'blocks', sourceId: ID, targetId: ITEM };
    const twice = await harness(
      { error: { code: 'LINK_EXISTS', message: 'twice', details: { link } } },
      409,
    )
      .api.createLink(ID, ITEM, { kind: 'relates', otherId: ID })
      .catch((error: unknown) => error);
    expect(twice).toMatchObject({ code: 'LINK_EXISTS', existingLink: link });
  });

  test('an item’s links are read, made and removed at their paths', async () => {
    const links = { itemId: ITEM, blocks: [], blockedBy: [], related: [] };
    const read = harness(links);
    expect(await read.api.itemLinks(ID, ITEM)).toEqual(links);
    expect(read.calls[0]).toMatchObject({
      method: 'GET',
      url: `/api/workspaces/${ID}/work-items/${ITEM}/links`,
    });
    const link = { id: ID, kind: 'blocks' as const, sourceId: ITEM, targetId: ID };
    const made = harness(link, 201);
    expect(await made.api.createLink(ID, ITEM, { kind: 'blocks', otherId: ID })).toEqual(link);
    expect(made.calls[0]).toMatchObject({
      method: 'POST',
      url: `/api/workspaces/${ID}/work-items/${ITEM}/links`,
      body: { kind: 'blocks', otherId: ID },
    });
    const gone = harness(null, 204);
    await gone.api.removeLink(ID, ITEM);
    expect(gone.calls[0]).toMatchObject({
      method: 'DELETE',
      url: `/api/workspaces/${ID}/work-item-links/${ITEM}`,
    });
  });

  test('an answer that is not the contract’s is refused, and a refusal of the server is an ApiError with its code', async () => {
    const odd = await harness({ data: [{ id: 'not-an-id' }], nextCursor: null })
      .api.workItems(ID)
      .then(
        () => 'taken',
        () => 'refused',
      );
    expect(odd).toBe('refused');
    const refused = harness(
      { error: { code: 'WORK_ITEM_NOT_FOUND', message: 'no', details: {} } },
      404,
    );
    const failure = await refused.api.deleteWorkItem(ID, ITEM).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(ApiError);
    expect((failure as ApiError).code).toBe('WORK_ITEM_NOT_FOUND');
  });

  test('a project, its shape, its comments and following are asked at their paths and decoded', async () => {
    const detail = {
      id: ID,
      name: 'Kurulum',
      key: 'KUR',
      description: '',
      leadId: null,
      startsOn: null,
      dueOn: null,
      archivedAt: null,
      templateName: 'Staged delivery',
      createdBy: ID,
      createdAt: '2026-09-09T08:00:00.000Z',
      updatedAt: '2026-09-09T08:00:00.000Z',
      types: [],
      statuses: [],
      itemCounts: { total: 0, open: 0, done: 0, finishedAt: null },
    };
    const comment = {
      id: ITEM,
      itemId: ITEM,
      kind: 'comment',
      authorId: ID,
      body: `<@${ID}> bakar mısınız? 📐`,
      createdAt: '2026-09-09T08:00:00.000Z',
      editedAt: null,
    };
    const asked: Call[] = [];
    const run = async (
      answer: unknown,
      call: (api: ReturnType<typeof createProjectsApi>) => Promise<unknown>,
    ): Promise<unknown> => {
      const one = harness(answer);
      const got = await call(one.api);
      asked.push(...one.calls);
      return got;
    };
    expect(await run(detail, (api) => api.project(ID, ID))).toEqual(detail);
    expect(
      await run(detail, (api) =>
        api.createProject(ID, { templateId: 'staged-delivery', name: 'Kurulum' }),
      ),
    ).toEqual({ answer: detail, made: false });
    await run(detail, (api) => api.updateProject(ID, ID, { archived: true }));
    await run(null, (api) => api.deleteProject(ID, ID));
    await run(detail, (api) =>
      api.putProjectTypes(ID, ID, { types: [{ name: 'Task', glyph: 'task', contains: false }] }),
    );
    await run(detail, (api) =>
      api.putProjectStatuses(ID, ID, { statuses: [{ name: 'Bitti', category: 'done' }] }),
    );
    expect(
      await run({ data: [comment], nextCursor: null }, (api) => api.itemComments(ID, ITEM, ITEM)),
    ).toEqual({ data: [comment], nextCursor: null });
    await run(comment, (api) => api.createComment(ID, ITEM, 'Merhaba'));
    await run(comment, (api) => api.updateComment(ID, ITEM, 'Merhaba!'));
    await run(null, (api) => api.deleteComment(ID, ITEM));
    expect(await run({ following: true }, (api) => api.itemFollow(ID, ITEM))).toEqual({
      following: true,
    });
    await run({ following: true }, (api) => api.setItemFollow(ID, ITEM, true));
    await run({ following: false }, (api) => api.setItemFollow(ID, ITEM, false));
    const w = `/api/workspaces/${ID}`;
    expect(asked.map((call) => `${call.method} ${call.url} ${JSON.stringify(call.body)}`)).toEqual([
      `GET ${w}/projects/${ID} undefined`,
      `POST ${w}/projects {"templateId":"staged-delivery","name":"Kurulum"}`,
      `PATCH ${w}/projects/${ID} {"archived":true}`,
      `DELETE ${w}/projects/${ID} undefined`,
      `PUT ${w}/projects/${ID}/types {"types":[{"name":"Task","glyph":"task","contains":false}]}`,
      `PUT ${w}/projects/${ID}/statuses {"statuses":[{"name":"Bitti","category":"done"}]}`,
      `GET ${w}/work-items/${ITEM}/comments?after=${ITEM} undefined`,
      `POST ${w}/work-items/${ITEM}/comments {"body":"Merhaba"}`,
      `PATCH ${w}/work-item-comments/${ITEM} {"body":"Merhaba!"}`,
      `DELETE ${w}/work-item-comments/${ITEM} undefined`,
      `GET ${w}/work-items/${ITEM}/follow undefined`,
      `PUT ${w}/work-items/${ITEM}/follow undefined`,
      `DELETE ${w}/work-items/${ITEM}/follow undefined`,
    ]);
  });
});

describe('many work items in one request (D-511)', () => {
  test('each run has its own path, its body goes as it is, and its answer is read item by item', async () => {
    const at = '2026-09-09T08:00:00.000Z';
    const refused = {
      itemId: ID,
      outcome: 'refused',
      error: { code: 'WORK_ITEM_NOT_FOUND', message: 'gone' },
    } as const;
    const w = `/api/workspaces/${ID}`;

    const changed: ChangedWorkItems = {
      results: [{ itemId: ITEM, outcome: 'changed', updatedAt: at }, refused],
    };
    const changing = harness(changed);
    const changes = [{ itemId: ITEM, expectedUpdatedAt: at, set: { assigneeId: null } }];
    expect(await changing.api.changeWorkItems(ID, { changes })).toEqual(changed);
    expect(changing.calls).toEqual([
      { method: 'POST', url: `${w}/work-items/changes`, body: { changes } },
    ]);

    const deleted: DeletedWorkItems = {
      results: [{ itemId: ITEM, outcome: 'changed', deletionId: ID, subItems: 2 }, refused],
    };
    const deleting = harness(deleted);
    expect(await deleting.api.deleteWorkItems(ID, { itemIds: [ITEM, ID] })).toEqual(deleted);
    expect(deleting.calls).toEqual([
      { method: 'POST', url: `${w}/work-items/deletions`, body: { itemIds: [ITEM, ID] } },
    ]);

    const restored: RestoredWorkItems = {
      results: [
        {
          itemId: ITEM,
          outcome: 'changed',
          updatedAt: at,
          restored: 3,
          movedToTop: false,
          linksDropped: 0,
        },
        refused,
      ],
    };
    const restoring = harness(restored);
    const deletions = [{ itemId: ITEM, deletionId: ID }];
    expect(await restoring.api.restoreWorkItems(ID, { deletions })).toEqual(restored);
    expect(restoring.calls).toEqual([
      { method: 'POST', url: `${w}/trash/restorations`, body: { deletions } },
    ]);
  });
});

describe('the recorded week’s page (D-375, review round 5 F1)', () => {
  const week = (
    events: readonly unknown[],
    recordedSince: unknown = '2026-11-01T00:00:00.000Z',
  ): Record<string, unknown> => ({
    recordedSince,
    events,
    projects: [
      { id: ITEM, name: 'Kurulum', key: 'KUR', leadId: null, templateName: null, archived: false },
    ],
    people: [],
    nextCursor: null,
  });

  test('a line of a kind this build does not know does not refuse the page: the reader reads each line on its own', async () => {
    const future = {
      id: ID,
      projectId: ITEM,
      occurredAt: '2026-12-01T09:00:00.000Z',
      kind: 'future_kind',
      fromHealth: null,
      toHealth: null,
      cause: null,
      subject: null,
      fromDate: null,
      toDate: null,
      actorId: null,
    };
    const read = harness(week([future]));
    expect((await read.api.projectEvents(ID, '2026-12-01', 'UTC', undefined)).events).toEqual([
      future,
    ]);
    expect(read.calls[0]?.url).toBe(
      `/api/workspaces/${ID}/project-events?today=2026-12-01&zone=UTC`,
    );
  });

  test('an envelope that breaks the contract is still refused', async () => {
    const broken = await harness(week([], 3))
      .api.projectEvents(ID, '2026-12-01', 'UTC', undefined)
      .then(
        () => 'taken',
        () => 'refused',
      );
    expect(broken).toBe('refused');
  });
});

describe('the dashboard and its drill lists', () => {
  test('the dashboard is read with the viewer’s day and zone, and a drill list with only the parts of its query that are set', async () => {
    const dashboard = {
      today: '2026-12-07',
      zone: 'Europe/Istanbul',
      window: { from: '2026-11-09', since: '2026-12-01', dueTo: '2026-12-21' },
      projects: [],
      people: [],
    };
    const read = harness(dashboard);
    expect(await read.api.projectDashboard(ID, '2026-12-07', 'Europe/Istanbul')).toEqual(dashboard);
    expect(read.calls).toEqual([
      {
        method: 'GET',
        url: `/api/workspaces/${ID}/project-dashboard?today=2026-12-07&zone=Europe%2FIstanbul`,
        body: undefined,
      },
    ]);

    const page: DashboardItemPage = {
      data: [
        {
          id: ITEM,
          projectId: ID,
          key: 'KUR-3',
          title: 'Çatı',
          assigneeId: null,
          status: 'Yapılacak',
          kind: 'todo',
          dueOn: '2026-12-01',
          completedOn: null,
        },
      ],
      nextCursor: null,
      people: [],
    };
    const drill = harness(page);
    expect(
      await drill.api.projectDashboardItems(ID, {
        today: '2026-12-07',
        kind: 'person',
        person: 'none',
        after: `2026-12-01_${ITEM}`,
        limit: 50,
      }),
    ).toEqual(page);
    expect(drill.calls[0]?.url).toBe(
      `/api/workspaces/${ID}/project-dashboard/items?today=2026-12-07&kind=person&person=none&after=2026-12-01_${ITEM}&limit=50`,
    );

    const every = harness(page);
    await every.api.projectDashboardItems(ID, {
      today: '2026-12-07',
      kind: 'finished',
      status: 'doing',
      due: '2026-12-08',
      zone: 'UTC',
    });
    expect(every.calls[0]?.url).toBe(
      `/api/workspaces/${ID}/project-dashboard/items?today=2026-12-07&kind=finished&status=doing&due=2026-12-08&zone=UTC`,
    );
  });

  test('a dashboard that breaks the contract is refused', async () => {
    const outcome = await harness({ today: '2026-12-07' })
      .api.projectDashboard(ID, '2026-12-07', 'UTC')
      .then(
        () => 'taken',
        () => 'refused',
      );
    expect(outcome).toBe('refused');
  });
});

describe('a project’s saved views', () => {
  const VIEW = '0199155c-8100-7b7f-8c11-2a4d3f9e1b72';
  const viewsPath = `/api/workspaces/${ID}/projects/${ITEM}/views`;
  const view: SavedViewReceived = {
    id: VIEW,
    projectId: ITEM,
    name: 'Gecikenler',
    kind: 'list',
    visibility: 'personal',
    definition: { v: 1, only: 'overdue' },
    createdBy: ID,
    position: 0,
    createdAt: '2026-12-01T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
  };
  const views: ProjectViewsReceived = {
    views: [view],
    defaults: { project: null, mine: { viewId: VIEW } },
  };

  test('the views are read from the project’s path, and a view of a kind this build does not know is still taken', async () => {
    const later = { ...view, kind: 'gantt', definition: { v: 9 } };
    const read = harness({ ...views, views: [view, later] });
    expect((await read.api.projectViews(ID, ITEM)).views).toEqual([view, later]);
    expect(read.calls).toEqual([{ method: 'GET', url: viewsPath, body: undefined }]);
  });

  test('a view is made with POST, changed with PATCH, duplicated, and deleted with DELETE at its own path', async () => {
    const make = harness(view, 201);
    const input = {
      id: VIEW,
      name: 'Gecikenler',
      kind: 'list',
      visibility: 'personal',
      definition: { v: 1, only: 'overdue' },
    } as const;
    expect(await make.api.createSavedView(ID, ITEM, input)).toEqual(view);
    expect(make.calls).toEqual([{ method: 'POST', url: viewsPath, body: input }]);

    const change = harness({ ...view, name: 'Geç kalanlar' });
    expect(
      (
        await change.api.updateSavedView(ID, ITEM, VIEW, {
          name: 'Geç kalanlar',
          expectedUpdatedAt: view.updatedAt,
        })
      ).name,
    ).toBe('Geç kalanlar');
    expect(change.calls).toEqual([
      {
        method: 'PATCH',
        url: `${viewsPath}/${VIEW}`,
        body: { name: 'Geç kalanlar', expectedUpdatedAt: view.updatedAt },
      },
    ]);

    const COPY = '0199155c-8100-7b7f-8c11-2a4d3f9e1b73';
    const copy = harness({ ...view, id: COPY, name: 'Gecikenler (kopya)' }, 201);
    expect(
      (await copy.api.duplicateSavedView(ID, ITEM, VIEW, { id: COPY, name: 'Gecikenler (kopya)' }))
        .id,
    ).toBe(COPY);
    expect(copy.calls).toEqual([
      {
        method: 'POST',
        url: `${viewsPath}/${VIEW}/duplicate`,
        body: { id: COPY, name: 'Gecikenler (kopya)' },
      },
    ]);

    const remove = harness(null, 204);
    await remove.api.deleteSavedView(ID, ITEM, VIEW);
    expect(remove.calls).toEqual([
      { method: 'DELETE', url: `${viewsPath}/${VIEW}`, body: undefined },
    ]);
  });

  test('a delete sent as the page goes away asks the browser to keep it alive, and an ordinary one does not', async () => {
    const sent: (boolean | undefined)[] = [];
    const fetchFn = ((_url: string, init: RequestInit) => {
      sent.push(init.keepalive);
      return Promise.resolve(new Response(null, { status: 204 }));
    }) as unknown as typeof fetch;
    const api = createProjectsApi(createHttp(fetchFn));
    await api.deleteSavedView(ID, ITEM, VIEW, { keepalive: true });
    await api.deleteSavedView(ID, ITEM, VIEW, { keepalive: false });
    expect(sent).toEqual([true, undefined]);
  });

  test('sharing is PUT and unsharing DELETE on the view’s shared path, and order and defaults are PUT at theirs', async () => {
    const share = harness(views);
    expect(await share.api.shareSavedView(ID, ITEM, VIEW, true)).toEqual(views);
    const unshare = harness(views);
    await unshare.api.shareSavedView(ID, ITEM, VIEW, false);
    expect([...share.calls, ...unshare.calls]).toEqual([
      { method: 'PUT', url: `${viewsPath}/${VIEW}/shared`, body: undefined },
      { method: 'DELETE', url: `${viewsPath}/${VIEW}/shared`, body: undefined },
    ]);

    const order = harness(views);
    await order.api.reorderSavedViews(ID, ITEM, { visibility: 'personal', ids: [VIEW] });
    expect(order.calls).toEqual([
      { method: 'PUT', url: `${viewsPath}/order`, body: { visibility: 'personal', ids: [VIEW] } },
    ]);

    const choose = harness(views);
    await choose.api.putViewDefault(ID, ITEM, { scope: 'me', viewId: VIEW });
    expect(choose.calls).toEqual([
      { method: 'PUT', url: `${viewsPath}/default`, body: { scope: 'me', viewId: VIEW } },
    ]);
  });

  test('views whose envelope breaks the contract are refused', async () => {
    const outcome = await harness({ views: [view] })
      .api.projectViews(ID, ITEM)
      .then(
        () => 'taken',
        () => 'refused',
      );
    expect(outcome).toBe('refused');
  });
});

describe('a project’s labels and fields (D-457)', () => {
  const FIELD = '0199155c-8100-7b7f-8c11-2a4d3f9e1b74';
  const OPTION = '0199155c-8100-7b7f-8c11-2a4d3f9e1b75';
  const projectPath = `/api/workspaces/${ID}/projects/${ITEM}`;
  const fieldsPath = `${projectPath}/fields`;
  const option: ProjectFieldOption = { id: OPTION, name: 'Yüksek', tone: 'red' };
  const field: ProjectField = { id: FIELD, name: 'Öncelik', kind: 'select', options: [option] };

  test('a label is made with POST at the project’s labels path', async () => {
    const label = { id: OPTION, name: 'İç', tone: 'teal' } as const;
    const make = harness(label, 201);
    expect(await make.api.createLabel(ID, ITEM, label)).toEqual(label);
    expect(make.calls).toEqual([{ method: 'POST', url: `${projectPath}/labels`, body: label }]);
  });

  test('a label is changed with PATCH and deleted with DELETE at its own path, and ordered with PUT', async () => {
    const label = { id: OPTION, name: 'İç', tone: 'teal' } as const;
    const path = `${projectPath}/labels/${OPTION}`;
    const change = harness(label);
    expect(await change.api.updateLabel(ID, ITEM, OPTION, { tone: 'teal' })).toEqual(label);
    expect(change.calls).toEqual([{ method: 'PATCH', url: path, body: { tone: 'teal' } }]);
    const remove = harness(null, 204);
    await remove.api.deleteLabel(ID, ITEM, OPTION);
    expect(remove.calls).toEqual([{ method: 'DELETE', url: path, body: undefined }]);
    const order = harness({ projectId: ITEM, labels: [label] });
    expect(await order.api.reorderLabels(ID, ITEM, { ids: [OPTION] })).toEqual({
      projectId: ITEM,
      labels: [label],
    });
    expect(order.calls).toEqual([
      { method: 'PUT', url: `${projectPath}/labels/order`, body: { ids: [OPTION] } },
    ]);
  });

  test('a field is made with POST, changed with PATCH and deleted with DELETE at its own path', async () => {
    const input: CreateProjectFieldRequest = {
      id: FIELD,
      name: 'Öncelik',
      kind: 'select',
      options: [option],
    };
    const make = harness(field, 201);
    expect(await make.api.createField(ID, ITEM, input)).toEqual({ answer: field, made: true });
    expect(make.calls).toEqual([{ method: 'POST', url: fieldsPath, body: input }]);

    const change = harness({ ...field, name: 'Aciliyet' });
    expect((await change.api.updateField(ID, ITEM, FIELD, { name: 'Aciliyet' })).name).toBe(
      'Aciliyet',
    );
    expect(change.calls).toEqual([
      { method: 'PATCH', url: `${fieldsPath}/${FIELD}`, body: { name: 'Aciliyet' } },
    ]);

    const remove = harness(null, 204);
    await remove.api.deleteField(ID, ITEM, FIELD);
    expect(remove.calls).toEqual([
      { method: 'DELETE', url: `${fieldsPath}/${FIELD}`, body: undefined },
    ]);
  });

  test('an option is added, changed, deleted and reordered at its field’s options path', async () => {
    const optionsPath = `${fieldsPath}/${FIELD}/options`;
    const add = harness(option, 201);
    expect(await add.api.createFieldOption(ID, ITEM, FIELD, option)).toEqual(option);
    expect(add.calls).toEqual([{ method: 'POST', url: optionsPath, body: option }]);

    const change = harness({ ...option, tone: 'amber' });
    expect(
      (await change.api.updateFieldOption(ID, ITEM, FIELD, OPTION, { tone: 'amber' })).tone,
    ).toBe('amber');
    expect(change.calls).toEqual([
      { method: 'PATCH', url: `${optionsPath}/${OPTION}`, body: { tone: 'amber' } },
    ]);

    const remove = harness(null, 204);
    await remove.api.deleteFieldOption(ID, ITEM, FIELD, OPTION);
    expect(remove.calls).toEqual([
      { method: 'DELETE', url: `${optionsPath}/${OPTION}`, body: undefined },
    ]);

    const order = harness(field);
    expect(await order.api.reorderFieldOptions(ID, ITEM, FIELD, { ids: [OPTION] })).toEqual(field);
    expect(order.calls).toEqual([
      { method: 'PUT', url: `${optionsPath}/order`, body: { ids: [OPTION] } },
    ]);
  });

  test('a field whose answer breaks the contract is refused', async () => {
    const outcome = await harness({ ...field, kind: 'number' })
      .api.updateField(ID, ITEM, FIELD, { name: 'Aciliyet' })
      .then(
        () => 'taken',
        () => 'refused',
      );
    expect(outcome).toBe('refused');
  });
});
