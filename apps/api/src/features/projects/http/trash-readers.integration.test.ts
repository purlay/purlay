/**
 * Nobody who reads a workspace meets an item that is in its trash (D-508): every read the API documents is asked, before a branch
 * is deleted, while it lies in the trash and once it is put back.
 *
 * **The reads are the table's** (`docs/API.md`, whose rows a test holds to the routes of the process), so a new one is asked here
 * from its first day: one that takes a parameter this world has no value for, that answers this world with something else than
 * `200`, or that names an item in the trash, fails until it is written down below with its reason. What the lists below say is held
 * both ways: an exception nothing needs any more fails too.
 *
 * **The items are told by their words and by their ids.** Each word of the deleted items carries one marker (their titles, a
 * description, a comment, the title of their GitHub issue), and the reads that show it before the delete are the proof that the walk
 * would see it. A reference typed into somebody else's text keeps the id it was typed with, as it does when an item is gone for
 * good, and is taken out before the ids are looked for.
 *
 * **The numbers are told by the end.** A count, a health or a "blocked by" says nothing of the item it came from, so every answer
 * given while the branch lies in the trash is held to the one given once it is gone for good: nobody reads a difference.
 *
 * **On a database of its own.** Among the reads is the one that takes the push settings from the environment the first time, which
 * writes the server's one row of settings. Rolled back only once the walks are over, it kept that row from every other test for
 * six seconds, and a push test beside it ran out of its five (#2720).
 *
 * @needs-modules chat, projects
 */
import { itemReferenceMarkdown } from '@purlay/markdown';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  withRollback,
  type ClonedDatabase,
  type Executor,
} from '@purlay/db';
import {
  itemKeyOf,
  messageId,
  type Idea,
  type ProjectDetail,
  type ProjectOverview,
  type WorkItem,
} from '@purlay/types';
import { aChannelWith } from '../../../testing/conversations';
import { CROSS_TENANT, documentedEndpoints, queryFor } from '../../../testing/cross-tenant';
import { NOW } from '../../../testing/doubles';
import {
  aWorld,
  anItem,
  code,
  deleted,
  person,
  restored,
  typeId,
  type World,
} from '../../../testing/trash-world';

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

/** Four walks of some hundred and thirty requests: three to seven seconds, past the default five on a loaded machine. */
const WALKS_TIMEOUT_MS = 60_000;

const MARK = 'qzxçöp';
const TODAY = '2026-09-09';
const ZONE = 'zone=Europe%2FIstanbul';

/** The branch that is deleted, an item that stays and is tied to it every way there is, and the ids a path can ask for. */
interface Scene {
  readonly world: World;
  readonly gone: readonly [WorkItem, WorkItem, WorkItem];
  readonly kept: WorkItem;
  readonly ids: Readonly<Record<string, readonly string[]>>;
}

const aScene = async (db: Executor): Promise<Scene> => {
  const world = await aWorld(db);
  const oz = person(world, 'oz');
  const bob = person(world, 'bob');
  let at = NOW.getTime() + 500;
  const anId = (): string => messageId(new Date((at += 1)));
  const ok = async (who: string, method: string, path: string, body: unknown): Promise<unknown> => {
    const answer = await world.call(who, method, path, body);
    expect({ path, answer: code(answer), ok: answer.status < 300 }).toMatchObject({ ok: true });
    return answer.body;
  };

  // The work of an idea, so the ideas' reads have it to show; its words are the marker's only once it is made.
  const idea = (await ok('bob', 'POST', '/ideas', {
    id: anId(),
    title: 'Bir fikir',
    detail: { kind: 'idea' },
    source: 'web',
  })) as Idea;
  await ok('oz', 'POST', `/ideas/${idea.id}/decision`, { value: 'do', basedOn: null });
  const made = (await ok('oz', 'POST', `/ideas/${idea.id}/convert`, {
    id: anId(),
    projectId: world.project.id,
    shape: 'single',
  })) as { readonly items: readonly WorkItem[] };
  const [top] = made.items;
  if (top === undefined) throw new Error('an idea converted has work');
  const kept = await anItem(world, 'Kalan iş', { assigneeId: oz.userId });
  const keyOf = (item: WorkItem): string => itemKeyOf(world.project.key, item.number ?? 0);
  const refersTo = (item: WorkItem): string => itemReferenceMarkdown(item.id, keyOf(item));
  const dated = { startsOn: '2026-09-01', dueOn: '2026-09-04', assigneeId: oz.userId };
  await ok('bob', 'PATCH', `/work-items/${top.id}`, {
    title: `${MARK} üst`,
    body: `${MARK} açıklama, ${refersTo(kept)}`,
    bodyFormat: 'markdown',
    ...dated,
  });
  const middle = await anItem(world, `${MARK} orta`, { parentId: top.id, ...dated });
  const low = await anItem(world, `${MARK} alt`, { parentId: middle.id, ...dated });

  await ok('bob', 'PATCH', `/work-items/${kept.id}`, {
    body: `Bkz. ${refersTo(top)}`,
    bodyFormat: 'markdown',
  });
  for (const body of [`${MARK} yorum, ${refersTo(kept)}`, 'İkinci'])
    await ok('bob', 'POST', `/work-items/${top.id}/comments`, { body });
  await ok('oz', 'POST', `/work-items/${kept.id}/links`, { kind: 'blocks', otherId: top.id });
  await ok('oz', 'POST', `/work-items/${low.id}/links`, { kind: 'relates', otherId: kept.id });
  // Something it blocks, too, and a day it was moved to: the project's log and the blocked work have both to tell.
  const waits = await anItem(world, 'Bekleyen', { assigneeId: oz.userId, dueOn: '2026-09-20' });
  await ok('oz', 'POST', `/work-items/${top.id}/links`, { kind: 'blocks', otherId: waits.id });
  await ok('bob', 'PATCH', `/work-items/${top.id}`, { dueOn: '2026-09-05' });
  // And something in another project, held up by an item of the branch and by one that stays, both late and that one less so.
  const other = (await ok('oz', 'POST', '/projects', {
    templateId: 'staged-delivery',
    name: 'Komşu',
    leadId: oz.userId,
  })) as ProjectDetail;
  const across = await anItem(world, 'Komşudaki', {
    projectId: other.id,
    typeId: typeId(other, false),
  });
  await ok('oz', 'POST', `/work-items/${low.id}/links`, { kind: 'blocks', otherId: across.id });
  const late = await anItem(world, 'Geciken', { dueOn: '2026-09-07' });
  await ok('oz', 'POST', `/work-items/${late.id}/links`, { kind: 'blocks', otherId: across.id });
  await ok('oz', 'PUT', `/my-work/placements/${top.id}`, { section: 'today' });
  await ok('oz', 'POST', `/work-items/${top.id}/reminders`, {
    id: anId(),
    remindAt: '2026-12-31T09:00:00.000Z',
  });
  await db
    .insertInto('work_item_github_links')
    .values({
      work_item_id: top.id,
      workspace_id: world.workspaceId,
      repository_id: 77,
      repository_full_name: 'acme/api',
      kind: 'issue',
      number: 12,
      title: `${MARK} konu`,
      state: 'open',
      state_at: NOW,
      origin: 'linked',
    })
    .execute();
  const channelId = await aChannelWith(db, world.workspaceId, 'genel', oz, bob);
  const sent = (await ok('bob', 'POST', `/api/channels/${channelId}/messages`, {
    id: anId(),
    content: `Şuna bakın: ${refersTo(top)}`,
  })) as { readonly id: string };
  // A template of the project keeps a copy of what it was made from (D-516), so it is made from an item that stays.
  const template = (await ok('oz', 'POST', `/projects/${world.project.id}/item-templates`, {
    id: anId(),
    name: 'Şablon',
    fromItemId: waits.id,
  })) as { readonly id: string };
  // An item that repeats does so by a copy of its own too (D-521), and is set under an item that goes to the trash.
  // Its first item is taken out from under that one, so it stays.
  const under = await anItem(world, 'Altındaki', { parentId: top.id });
  const repeat = (await ok('oz', 'POST', `/projects/${world.project.id}/item-repeats`, {
    id: anId(),
    fromItemId: under.id,
    rule: { unit: 'day', every: 1 },
  })) as { readonly id: string };
  await ok('oz', 'PATCH', `/work-items/${under.id}`, { parentId: null });
  return {
    world,
    gone: [top, middle, low],
    kept,
    ids: {
      workspaceId: [world.workspaceId],
      projectId: [world.project.id],
      itemId: [top.id, middle.id, low.id, kept.id, waits.id],
      ideaId: [idea.id],
      channelId: [channelId],
      messageId: [sent.id],
      userId: [bob.userId],
      templateId: [template.id],
      repeatId: [repeat.id],
    },
  };
};

/** A person's own reminders say that one is of an item in the trash, by its id and no word of it, so that they can remove it. */
const OWN_REMINDERS = 'GET /api/workspaces/:workspaceId/item-reminders';

/** What a read needs in its query to have the branch to show; one named by neither this nor the crossings asks nothing. */
const queriesOf = (key: string, { gone, world }: Scene): readonly string[] => {
  const [top] = gone;
  const word = encodeURIComponent(MARK);
  const asked: Readonly<Record<string, readonly string[]>> = {
    'GET /api/workspaces/:workspaceId/work-item-references': [
      `ids=${gone.map((item) => item.id).join(',')}`,
    ],
    'GET /api/workspaces/:workspaceId/work-item-reference-candidates': [
      `q=${word}`,
      `q=${itemKeyOf(world.project.key, top.number ?? 0)}`,
    ],
    'GET /api/workspaces/:workspaceId/record-mentions': [
      `module=projects&type=work_item&id=${top.id}`,
    ],
    'GET /api/workspaces/:workspaceId/search': [`q=${word}`],
    'GET /api/workspaces/:workspaceId/find': [`q=${word}`],
    [OWN_REMINDERS]: ['', 'items=finished'],
    'GET /api/workspaces/:workspaceId/ideas': ['view=lifecycle', 'view=awaiting'],
    'GET /api/workspaces/:workspaceId/ideas/similar': ['title=Bir%20fikir'],
    'GET /api/workspaces/:workspaceId/project-dashboard/items': [
      ...['overdue', 'no_due', 'due7', 'blocked', 'status&status=todo', 'due&due=2026-09-05'],
      `person&person=${person(world, 'oz').userId}`,
      `finished&${ZONE}`,
    ].map((kind) => `today=${TODAY}&kind=${kind}`),
  };
  const own = asked[key];
  if (own !== undefined) return own;
  const crossing = CROSS_TENANT[key];
  return [crossing === undefined ? '' : queryFor(crossing).replace(/^\?/, '')];
};

/** Parameters of a path that name nothing an item is or hangs on, so the reads that take one are not asked. */
const WITHOUT_AN_ITEM: readonly string[] = [
  'attachmentId',
  'deliveryId',
  'exportId', // a file made earlier: what it leaves out is `modules/export`'s tests'
  'groupId',
  'incidentId',
  'outgoingWebhookId',
  'recipientId',
];

/** The administrator's reads of the whole server, which count and name no module's rows; nobody here is one. */
const SERVER = '/api/server/';

/** Where an item is while it is in the trash: not found while it is in use, and once it is gone for good. */
const WHERE_IT_IS = 'GET /api/workspaces/:workspaceId/work-items/:itemId/trash';

/** Reads that answer this world with something else than `200`, by the status, and why. */
const NOT_ANSWERED: Readonly<Record<string, string>> = {
  'GET /api/workspace-security': '400', // asked with a sign-in in progress
  'GET /api/workspaces/:workspaceId/access/people': '409', // a workspace with granular access
  'GET /api/workspaces/:workspaceId/access/people/:userId': '409',
  'GET /api/notifications': '404', // retired for the inbox
  'GET /api/images': '400', // an address to fetch
  'GET /api/github-app/callback': '302',
  // No App here: the item's link is read where one is (`work-item-github.integration.test.ts`).
  'GET /api/workspaces/:workspaceId/github-repositories': '404',
  'GET /api/workspaces/:workspaceId/work-items/:itemId/github': '404',
  [WHERE_IT_IS]: '404', // an item in use is asked too, whatever else is in the trash
};

/** The reads of one item, or of what hangs on it: not found while it is in the trash. */
const OF_THE_ITEM = [
  'GET /api/workspaces/:workspaceId/record-mentions',
  'GET /api/workspaces/:workspaceId/work-items/:itemId',
  'GET /api/workspaces/:workspaceId/work-items/:itemId/comments',
  'GET /api/workspaces/:workspaceId/work-items/:itemId/follow',
  'GET /api/workspaces/:workspaceId/work-items/:itemId/links',
  'GET /api/workspaces/:workspaceId/work-items/:itemId/mentions',
  'GET /api/workspaces/:workspaceId/work-items/:itemId/reminders',
];

/** What was told of an item while it was in use, and stays told: as it does once the item is gone for good. */
const HISTORY = [
  'GET /api/workspaces/:workspaceId/audit',
  'GET /api/workspaces/:workspaceId/audit/export',
  'GET /api/workspaces/:workspaceId/ideas/:ideaId', // the line that says it was converted, and into which id
  'GET /api/workspaces/:workspaceId/inbox', // a line written when the item was given to somebody, with its title then
  'GET /api/workspaces/:workspaceId/project-events', // the subject by its id and number, `deleted: true`, with no title
];

/** The one read the words are in while the item is in the trash. */
const TRASH = 'GET /api/workspaces/:workspaceId/projects/:projectId/trash';

/** The reads the walk must have seen the words in before the delete, or it proves nothing by not seeing them after. */
const SHOWS_THE_WORDS = [
  'GET /api/workspaces/:workspaceId/all-items',
  'GET /api/workspaces/:workspaceId/find',
  'GET /api/workspaces/:workspaceId/inbox',
  'GET /api/workspaces/:workspaceId/item-reminders',
  'GET /api/workspaces/:workspaceId/my-work',
  'GET /api/workspaces/:workspaceId/my-work/items',
  'GET /api/workspaces/:workspaceId/project-dashboard',
  'GET /api/workspaces/:workspaceId/project-dashboard/items',
  'GET /api/workspaces/:workspaceId/project-events',
  'GET /api/workspaces/:workspaceId/project-overview',
  'GET /api/workspaces/:workspaceId/projects/:projectId/items',
  'GET /api/workspaces/:workspaceId/work-item-reference-candidates',
  'GET /api/workspaces/:workspaceId/work-item-references',
  'GET /api/workspaces/:workspaceId/work-items',
  'GET /api/workspaces/:workspaceId/work-items/:itemId',
  'GET /api/workspaces/:workspaceId/work-items/:itemId/comments',
  'GET /api/workspaces/:workspaceId/work-items/:itemId/links',
  'GET /api/workspaces/:workspaceId/work-items/:itemId/mentions',
];

/**
 * What an answer says of the moment it was given at, not of the workspace: when a list was read, the presence's own count, and
 * how long the sign-in stays recent.
 */
const OF_THE_MOMENT: readonly string[] = ['asOf', 'version', 'recentSignInSeconds'];

interface Walk {
  /** The reads that showed the marker, and those that named an id outside a reference somebody typed. */
  readonly words: readonly string[];
  readonly ids: readonly string[];
  readonly notAnswered: Readonly<Record<string, string>>;
  readonly without: readonly string[];
  /** What each address said. */
  readonly said: Readonly<Record<string, unknown>>;
}

const walk = async (scene: Scene): Promise<Walk> => {
  const words = new Set<string>();
  const ids = new Set<string>();
  const without = new Set<string>();
  const notAnswered: Record<string, string> = {};
  const said: Record<string, unknown> = {};
  const seen = new Set<string>();
  for (const { method, path } of documentedEndpoints()) {
    const key = `${method} ${path}`;
    if (method !== 'GET' || seen.has(key) || !path.startsWith('/api/') || path.startsWith(SERVER))
      continue;
    seen.add(key);
    const names = [...path.matchAll(/:(\w+)/g)].map(([, name]) => name ?? '');
    const unknown = names.filter((name) => scene.ids[name] === undefined);
    if (unknown.length > 0) {
      for (const name of unknown) without.add(name);
      continue;
    }
    let paths = [path];
    for (const name of names)
      paths = paths.flatMap((each) =>
        (scene.ids[name] ?? []).map((id) => each.replace(`:${name}`, id)),
      );
    const statuses = new Set<number>();
    for (const each of paths)
      for (const query of queriesOf(key, scene)) {
        const answer = await scene.world.call(
          'oz',
          'GET',
          query === '' ? each : `${each}?${query}`,
        );
        statuses.add(answer.status);
        said[`${key} ${each}?${query}`] = [
          answer.status,
          JSON.stringify(answer.body, (name, value: unknown) =>
            OF_THE_MOMENT.includes(name) ? undefined : value,
          ),
        ];
        const text = JSON.stringify(answer.body).replaceAll(/purlay:item\/[0-9a-f-]{36}/g, '');
        if (text.includes(MARK)) words.add(key);
        if (scene.gone.some((item) => text.includes(item.id))) ids.add(key);
      }
    const other = [...statuses].filter((status) => status !== 200);
    if (other.length > 0) notAnswered[key] = other.join(', ');
  }
  return {
    words: [...words].sort(),
    ids: [...ids].sort(),
    notAnswered,
    without: [...without].sort(),
    said,
  };
};

describe('integration: every read leaves out what is in the trash', () => {
  test(
    'before the delete, in the trash, put back, and gone for good',
    async () => {
      await withRollback(async (db) => {
        const scene = await aScene(db);
        const before = await walk(scene);
        expect(before.without).toEqual(WITHOUT_AN_ITEM);
        expect(before.notAnswered).toEqual(NOT_ANSWERED);
        expect(before.words).toEqual(SHOWS_THE_WORDS);

        const deletionId = await deleted(scene.world, scene.gone[0]);
        const during = await walk(scene);
        expect(during.words).toEqual([
          'GET /api/workspaces/:workspaceId/inbox',
          TRASH,
          WHERE_IT_IS,
        ]);
        expect(during.ids).toEqual([...HISTORY, OWN_REMINDERS, TRASH, WHERE_IT_IS].sort());
        expect(during.notAnswered).toEqual({
          ...NOT_ANSWERED,
          ...Object.fromEntries(OF_THE_ITEM.map((key) => [key, '404'])),
        });

        await restored(scene.world, deletionId);
        const after = await walk(scene);
        expect({ ...after, said: undefined }).toEqual({ ...before, said: undefined });

        const again = await deleted(scene.world, scene.gone[0]);
        expect((await scene.world.call('oz', 'DELETE', `/trash/${again}`)).status).toBe(204);
        const forGood = await walk(scene);
        const told = [...HISTORY, OWN_REMINDERS, TRASH, WHERE_IT_IS];
        const without = ({ said }: Walk): Readonly<Record<string, unknown>> =>
          Object.fromEntries(
            Object.entries(said).filter(([at]) => !told.some((key) => at.startsWith(`${key} `))),
          );
        expect(without(during)).toEqual(without(forGood));
      }, cloned.db);
    },
    WALKS_TIMEOUT_MS,
  );

  // Said only of a project that is short of time, which one with an overdue item, as the walk's, never is.
  test('the work left in a project short of time, and its items with no estimate, are those in use', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const change = async (path: string, body: unknown): Promise<void> => {
        expect((await world.call('oz', 'PATCH', path, body)).status).toBe(200);
      };
      const reason = async (): Promise<unknown> => {
        const answer = await world.call('oz', 'GET', `/project-overview?today=${TODAY}`);
        const { rows } = answer.body as ProjectOverview;
        return rows.find(({ projectId }) => projectId === world.project.id)?.reason;
      };
      await change(`/projects/${world.project.id}`, { dueOn: '2026-09-18' });
      const kept = await anItem(world, 'Kalan iş');
      const gone = await anItem(world, 'Silinen');
      const estimated = await anItem(world, 'Tahminli', { parentId: gone.id });
      await anItem(world, 'Tahminsiz', { parentId: gone.id });
      await change(`/work-items/${kept.id}`, { estimateMinutes: 9_000 });
      await change(`/work-items/${estimated.id}`, { estimateMinutes: 600 });
      const short = { code: 'short_of_time', scope: 'project' };
      expect(await reason()).toMatchObject({ ...short, needMinutes: 9_600, unestimated: 1 });
      const deletionId = await deleted(world, gone);
      expect(await reason()).toMatchObject({ ...short, needMinutes: 9_000, unestimated: 0 });
      await restored(world, deletionId);
      expect(await reason()).toMatchObject({ ...short, needMinutes: 9_600, unestimated: 1 });
    }, cloned.db);
  });
});
