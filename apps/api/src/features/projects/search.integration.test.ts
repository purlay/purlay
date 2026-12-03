/**
 * Projects' two sources of the workspace-wide find (D-285), read straight from the module: `work_items`, an item's title or body,
 * and `projects`, a project's name, that hold the words, folded as chat's search folds them, in the caller's workspace and no
 * other, newest first, each once, cut to the limit; an item in a project says which.
 * The door and the fan-out are `ingress/http/find.integration.test.ts` and `modules/find/find.integration.test.ts`.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback, type Executor } from '@purlay/db';
import { Value } from '@sinclair/typebox/value';
import { FindHit, messageId } from '@purlay/types';
import { requireWorkspaceMembership } from '../../platform/tenancy';
import { NOW } from '../../testing/doubles';
import { aUniqueSlug, aUserRow } from '../../testing/users';
import type { SearchSource } from '../../platform/ports/search-source';
import { projectsSearchSource, workItemsSearchSource } from './search';

afterAll(async () => {
  await closeIntegrationDatabase();
});

let tick = 0;
const anItem = async (
  db: Executor,
  workspaceId: string,
  title: string,
  body = '',
): Promise<string> => {
  tick += 1;
  const id = messageId(new Date(NOW.getTime() + tick * 1_000));
  await db
    .insertInto('work_items')
    .values({ id, workspace_id: workspaceId, title, body })
    .execute();
  return id;
};

const aProject = async (
  db: Executor,
  workspaceId: string,
  name: string,
  more: { description?: string; archived?: boolean } = {},
): Promise<string> => {
  tick += 1;
  const id = messageId(new Date(NOW.getTime() + tick * 1_000));
  await db
    .insertInto('projects')
    .values({
      id,
      workspace_id: workspaceId,
      name,
      key: `K${id.slice(-9).toUpperCase()}`,
      description: more.description ?? '',
      archived_at: more.archived === true ? NOW : null,
    })
    .execute();
  return id;
};

/** A workspace and its owner, from the core's tables alone: nothing of chat, so the projects-only cell runs this suite. */
const aWorkspace = async (db: Executor): Promise<{ workspaceId: string; userId: string }> => {
  const alice = await aUserRow(db, 'alice');
  const workspace = await db
    .insertInto('workspaces')
    .values({ name: 'Projects', slug: aUniqueSlug('projects') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: workspace.id, user_id: alice.userId, role: 'owner' })
    .execute();
  return { workspaceId: workspace.id, userId: alice.userId };
};

const foundBy = async (
  source: SearchSource,
  db: Executor,
  world: { workspaceId: string; userId: string },
  query: string,
  limit = 10,
): Promise<string[]> => {
  const context = await requireWorkspaceMembership(db, world.userId, world.workspaceId);
  const hits = await source.search({ database: db, context, query, limit });
  return hits.map((hit) => hit.id);
};

/** What the items' source found. */
const found = async (
  db: Executor,
  world: { workspaceId: string; userId: string },
  query: string,
  limit = 10,
): Promise<string[]> => await foundBy(workItemsSearchSource, db, world, query, limit);

/** What the projects' source found. */
const projectsFound = async (
  db: Executor,
  world: { workspaceId: string; userId: string },
  query: string,
  limit = 10,
): Promise<string[]> => await foundBy(projectsSearchSource, db, world, query, limit);

describe('integration: projects’ search sources', () => {
  test('finds a title and a body, each item once, newest first', async () => {
    await withRollback(async (db) => {
      const world = await aWorkspace(db);
      const byTitle = await anItem(db, world.workspaceId, 'Rotate the deploy key');
      const byBody = await anItem(db, world.workspaceId, 'Keys', 'before the DEPLOY on friday');
      const byBoth = await anItem(db, world.workspaceId, 'Deploy', 'the deploy script');
      await anItem(db, world.workspaceId, 'Unrelated', 'nothing here');
      expect(await found(db, world, 'deploy')).toEqual([byBoth, byBody, byTitle]);
    });
  });

  test('says what it found as a hit: the title, the body’s first line, the time and the item', async () => {
    await withRollback(async (db) => {
      const world = await aWorkspace(db);
      const id = await anItem(db, world.workspaceId, 'Deploy', '\nthe script\nand more');
      const empty = await anItem(db, world.workspaceId, 'Deploy again');
      const context = await requireWorkspaceMembership(db, world.userId, world.workspaceId);
      const hits = await workItemsSearchSource.search({
        database: db,
        context,
        query: 'deploy',
        limit: 10,
      });
      expect(hits.map((hit) => [hit.id, hit.title, hit.excerpt, hit.target])).toEqual([
        [empty, 'Deploy again', null, { type: 'work_item', itemId: empty }],
        [id, 'Deploy', 'the script', { type: 'work_item', itemId: id }],
      ]);
    });
  });

  test('folds case as the search does, so İstanbul is found by istanbul', async () => {
    await withRollback(async (db) => {
      const world = await aWorkspace(db);
      const id = await anItem(db, world.workspaceId, 'İstanbul office');
      expect(await found(db, world, 'istanbul')).toEqual([id]);
      expect(await found(db, world, 'ISTANBUL')).toEqual([id]);
    });
  });

  test('folds the marks as a project’s own search does, so ığdır is found by igdir, ışık by isik and şube by sube (G0a B4)', async () => {
    await withRollback(async (db) => {
      const world = await aWorkspace(db);
      const igdir = await anItem(db, world.workspaceId, 'Iğdır şubesi');
      const light = await anItem(db, world.workspaceId, 'Kablolama', 'ışık ve iletişim');
      const cafe = await anItem(db, world.workspaceId, 'Café menüsü');
      const project = await aProject(db, world.workspaceId, 'Şube açılışı — Iğdır');
      expect(await found(db, world, 'igdir')).toEqual([igdir]);
      expect(await found(db, world, 'IGDIR')).toEqual([igdir]);
      expect(await found(db, world, 'isik')).toEqual([light]);
      expect(await found(db, world, 'sube')).toEqual([igdir]);
      expect(await found(db, world, 'menusu')).toEqual([cafe]);
      // Typed with the marks, the words still find what was written without them, and the other way round.
      expect(await found(db, world, 'cafe')).toEqual([cafe]);
      expect(await found(db, world, 'ŞUBE')).toEqual([igdir]);
      expect(await projectsFound(db, world, 'sube acilisi')).toEqual([project]);
      expect(await projectsFound(db, world, 'igdir')).toEqual([project]);
    });
  });

  test('takes % and _ as themselves, not as patterns', async () => {
    await withRollback(async (db) => {
      const world = await aWorkspace(db);
      const id = await anItem(db, world.workspaceId, 'Raise 100% coverage');
      await anItem(db, world.workspaceId, 'Raise 1000 coverage');
      expect(await found(db, world, '100%')).toEqual([id]);
      expect(await found(db, world, '1_0')).toEqual([]);
    });
  });

  test('is cut to the limit, keeping the newest', async () => {
    await withRollback(async (db) => {
      const world = await aWorkspace(db);
      await anItem(db, world.workspaceId, 'deploy one');
      const second = await anItem(db, world.workspaceId, 'deploy two');
      const third = await anItem(db, world.workspaceId, 'deploy three');
      expect(await found(db, world, 'deploy', 2)).toEqual([third, second]);
    });
  });

  test('items found by their title and by their body are merged newest first and cut to the limit together', async () => {
    await withRollback(async (db) => {
      const world = await aWorkspace(db);
      await anItem(db, world.workspaceId, 'Launch one');
      await anItem(db, world.workspaceId, 'Notes', 'before the launch');
      const byTitle = await anItem(db, world.workspaceId, 'Launch two');
      const byBody = await anItem(db, world.workspaceId, 'More notes', 'after the launch');
      expect(await found(db, world, 'launch', 2)).toEqual([byBody, byTitle]);
    });
  });

  test('never finds another workspace’s item, with the same words in both', async () => {
    await withRollback(async (db) => {
      const mine = await aWorkspace(db);
      const theirs = await aWorkspace(db);
      const own = await anItem(db, mine.workspaceId, 'our deploy');
      await anItem(db, theirs.workspaceId, 'their deploy', 'deploy deploy');
      expect(await found(db, mine, 'deploy')).toEqual([own]);
    });
  });

  test('finds an item with no project, as every issue moved over is, by a word of its body, and a project by its name folded', async () => {
    await withRollback(async (db) => {
      const world = await aWorkspace(db);
      const item = await anItem(db, world.workspaceId, 'Kitchen', 'the shelf work left');
      const project = await aProject(db, world.workspaceId, 'Mutfak İşleri', {
        description: '\nshelves and doors\nand more',
      });
      const bare = await aProject(db, world.workspaceId, 'Ev ışıkları ve işleri');
      const context = await requireWorkspaceMembership(db, world.userId, world.workspaceId);
      const hits = async (query: string): Promise<unknown[]> => {
        const answers = await Promise.all(
          [workItemsSearchSource, projectsSearchSource].map(
            async (source) => await source.search({ database: db, context, query, limit: 10 }),
          ),
        );
        const answer = answers.flat();
        // The contract the find answers with: a project's target is one of its members, not a shape it would refuse.
        expect(answer.every((hit) => Value.Check(FindHit, hit))).toBe(true);
        return answer.map((hit) => [hit.id, hit.title, hit.excerpt, hit.target]);
      };
      expect(await hits('shelf')).toEqual([
        [item, 'Kitchen', 'the shelf work left', { type: 'work_item', itemId: item }],
      ]);
      expect(await hits('işlerİ')).toEqual([
        [bare, 'Ev ışıkları ve işleri', null, { type: 'project', projectId: bare }],
        [project, 'Mutfak İşleri', 'shelves and doors', { type: 'project', projectId: project }],
      ]);
    });
  });

  test('a project is found by its own source, however many newer items name it, and items are never in it', async () => {
    await withRollback(async (db) => {
      const world = await aWorkspace(db);
      const project = await aProject(db, world.workspaceId, 'Launch plan');
      const items: string[] = [];
      for (let at = 0; at < 3; at += 1) {
        items.unshift(await anItem(db, world.workspaceId, `Launch checklist ${String(at)}`));
      }
      expect(await projectsFound(db, world, 'launch', 2)).toEqual([project]);
      expect(await found(db, world, 'launch', 2)).toEqual(items.slice(0, 2));
    });
  });

  test('an item in a project says which; an item with no project says nothing of one', async () => {
    await withRollback(async (db) => {
      const world = await aWorkspace(db);
      const project = await aProject(db, world.workspaceId, 'Tedarikçi sözleşmeleri');
      // An item in a project has the project's type and status (`work_items_project_shape`).
      const typeId = crypto.randomUUID();
      const statusId = crypto.randomUUID();
      await db
        .insertInto('project_types')
        .values({
          id: typeId,
          workspace_id: world.workspaceId,
          project_id: project,
          name: 'Aşama',
          position: 0,
          glyph: 'stage',
          contains: true,
        })
        .execute();
      await db
        .insertInto('project_statuses')
        .values({
          id: statusId,
          workspace_id: world.workspaceId,
          project_id: project,
          name: 'Açık',
          position: 0,
          category: 'open',
        })
        .execute();
      tick += 1;
      const staged = messageId(new Date(NOW.getTime() + tick * 1_000));
      await db
        .insertInto('work_items')
        .values({
          id: staged,
          workspace_id: world.workspaceId,
          title: 'Hukuk onayı',
          body: '',
          project_id: project,
          number: 14,
          rank: 'V',
          type_id: typeId,
          status_id: statusId,
        })
        .execute();
      const loose = await anItem(db, world.workspaceId, 'Hukuk danışmanı ara');
      const context = await requireWorkspaceMembership(db, world.userId, world.workspaceId);
      const hits = await workItemsSearchSource.search({
        database: db,
        context,
        query: 'hukuk',
        limit: 10,
      });
      expect(hits.every((hit) => Value.Check(FindHit, hit))).toBe(true);
      const { key } = await db
        .selectFrom('projects')
        .select('key')
        .where('id', '=', project)
        .executeTakeFirstOrThrow();
      expect(hits.map((hit) => [hit.id, hit.within, hit.key])).toEqual([
        [loose, undefined, undefined],
        [staged, 'Tedarikçi sözleşmeleri', `${key}-14`],
      ]);
      // Its key finds it, typed in any case, first among the items, though no title or body holds the words.
      for (const typed of [`${key}-14`, ` ${key.toLowerCase()}-14 `]) {
        const byKey = await workItemsSearchSource.search({
          database: db,
          context,
          query: typed,
          limit: 10,
        });
        expect(byKey.map((hit) => [hit.id, hit.key])).toEqual([[staged, `${key}-14`]]);
      }
      // A number the project never gave, and the key of another workspace's project, find nothing.
      expect(
        await workItemsSearchSource.search({
          database: db,
          context,
          query: `${key}-15`,
          limit: 10,
        }),
      ).toEqual([]);
      const other = await aWorkspace(db);
      const otherContext = await requireWorkspaceMembership(db, other.userId, other.workspaceId);
      expect(
        await workItemsSearchSource.search({
          database: db,
          context: otherContext,
          query: `${key}-14`,
          limit: 10,
        }),
      ).toEqual([]);
    });
  });

  test('finds an archived project, which the sidebar keeps in its archive and the find still leads to', async () => {
    await withRollback(async (db) => {
      const world = await aWorkspace(db);
      const archived = await aProject(db, world.workspaceId, 'Old office move', { archived: true });
      expect(await projectsFound(db, world, 'office')).toEqual([archived]);
    });
  });

  test('never finds another workspace’s project, with the same name in both', async () => {
    await withRollback(async (db) => {
      const mine = await aWorkspace(db);
      const theirs = await aWorkspace(db);
      const own = await aProject(db, mine.workspaceId, 'Roadmap');
      await aProject(db, theirs.workspaceId, 'Roadmap');
      expect(await projectsFound(db, mine, 'roadmap')).toEqual([own]);
    });
  });
});
