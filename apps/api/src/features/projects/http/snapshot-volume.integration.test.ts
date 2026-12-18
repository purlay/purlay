/**
 * A project's snapshot at volume (D-366, design §6.20, §6.23): a project at the 5 000-item cap with 2 000 links to another
 * project's items, in one answer within the design's bounds, and its `304`. On a cloned database whose statistics describe the
 * world (#1710): on the shared one the world is never committed, so autovacuum, analysing a table while this or another file's
 * rows are in flight, can record it as pages with no row; planned on that, each link joins every item of the project once a row,
 * and the answer ran past the module's deadline (`504`). Each time is printed beside its line.
 *
 * @needs-modules projects
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { gzipSync } from 'node:zlib';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  type ClonedDatabase,
} from '@purlay/db';
import {
  LABELS_PER_PROJECT_MAX,
  WORK_ITEMS_PER_PROJECT_MAX,
  type ProjectSnapshot,
} from '@purlay/types';
import { composition } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { fixedClock } from '../../../platform/clock';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { snapshotOn } from '../../../platform/transactions';
import { NOW, testDependencies } from '../../../testing/doubles';
import { analyzed } from '../../../testing/planner-statistics';
import {
  aLabelSet,
  aLinkGraph,
  aProjectWorld,
  PROJECT_WORLDS,
} from '../../../testing/projects-volume';
import { aSignedInUser } from '../../../testing/signed-in';
import { projectSnapshot } from '../snapshot';

/** Design §6.23 (plan G2.4): the large project's snapshot is held to its lines with this many links in it. */
const VOLUME_LINKS = 2_000;
/** Labels each item wears at volume (D-439): the plan's 5 000 × 3, from a full palette of the project's. */
const LABELS_WORN = 3;
/** Generous for a shared, loaded machine, as the dashboard's volume test; the measured times are printed beside it. */
const SNAPSHOT_BUDGET_MS = 2_000;
const ORIGIN = 'https://purlay.test';

let cloned: ClonedDatabase;

interface Answer {
  readonly status: number;
  readonly etag: string | null;
  readonly text: string;
}

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

const median = (values: readonly number[]): number =>
  values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

describe('integration: a project’s snapshot at volume', () => {
  test(`a project of ${String(WORK_ITEMS_PER_PROJECT_MAX)} items wearing ${String(LABELS_WORN)} labels each and ${String(VOLUME_LINKS)} links in one answer within the design’s bounds, and its 304`, async () => {
    const world = await aProjectWorld(cloned.db, PROJECT_WORLDS.large);
    // Every link to another project's item, so each far end is named too: the heaviest snapshot those links make.
    const before = await aProjectWorld(cloned.db, PROJECT_WORLDS.large, {
      workspaceId: world.workspaceId,
      ownerId: world.ownerId,
    });
    await aLinkGraph(cloned.db, [before, world], VOLUME_LINKS);
    await aLabelSet(cloned.db, world, LABELS_PER_PROJECT_MAX, LABELS_WORN);
    const owner = await aSignedInUser(cloned.db, fixedClock(NOW), 'owner');
    await cloned.db
      .insertInto('workspace_members')
      .values({ workspace_id: world.workspaceId, user_id: owner.userId, role: 'owner' })
      .execute();
    await analyzed(cloned.db, [
      'work_items',
      'work_item_links',
      'project_labels',
      'work_item_labels',
    ]);
    // One application, so a timing is the request's and not the application's making.
    const app = createApp(
      testDependencies({ database: cloned.db, clock: fixedClock(NOW), composition }),
    );
    const path = `/api/workspaces/${world.workspaceId}/projects/${world.projectId}/items`;
    const call = async (ifNoneMatch?: string): Promise<Answer> => {
      const response = await app.handle(
        new Request(`${ORIGIN}${path}`, {
          headers: {
            cookie: owner.cookie,
            ...(ifNoneMatch === undefined ? {} : { 'if-none-match': ifNoneMatch }),
          },
        }),
      );
      return {
        status: response.status,
        etag: response.headers.get('etag'),
        text: await response.text(),
      };
    };
    const times: number[] = [];
    let answer: Answer | undefined;
    for (let run = 0; run < 5; run += 1) {
      const started = performance.now();
      answer = await call();
      times.push(performance.now() - started);
    }
    if (answer === undefined) throw new Error('no answer');
    expect(answer.status).toBe(200);
    const snapshot = JSON.parse(answer.text) as ProjectSnapshot;
    expect(snapshot.items).toHaveLength(WORK_ITEMS_PER_PROJECT_MAX);
    expect(snapshot.links).toHaveLength(VOLUME_LINKS);
    expect(snapshot.linkedItems?.length).toBeGreaterThan(0);
    expect(snapshot.labels).toHaveLength(LABELS_PER_PROJECT_MAX);
    expect(snapshot.items.every((item) => item.labelRefs?.length === LABELS_WORN)).toBe(true);
    const raw = Buffer.byteLength(answer.text);
    const gzipped = gzipSync(answer.text).length;
    expect(gzipped).toBeLessThan(600 * 1024);
    const unchanged: number[] = [];
    for (let run = 0; run < 5; run += 1) {
      const started = performance.now();
      const same = await call(answer.etag ?? '');
      unchanged.push(performance.now() - started);
      expect(same.status).toBe(304);
    }
    process.stdout.write(
      `snapshot of ${String(WORK_ITEMS_PER_PROJECT_MAX)} items wearing ${String(LABELS_WORN)} labels each, ${String(VOLUME_LINKS)} links and ${String(snapshot.linkedItems?.length)} far items: ${(raw / 1024).toFixed(0)} KB raw, ${(gzipped / 1024).toFixed(0)} KB gzipped; ` +
        `200 median ${median(times).toFixed(0)} ms (max ${Math.max(...times).toFixed(0)}), 304 median ${median(unchanged).toFixed(1)} ms (max ${Math.max(...unchanged).toFixed(1)})\n`,
    );
    // Design §6.23's lines at 5 000 items (400 ms whole, 20 ms unchanged) are held by `budget:latency`'s reference run (D-49);
    // here a loaded machine's bound, and the shape that keeps the 304 cheap: three statements whatever the links (audit F7).
    expect(median(times)).toBeLessThan(SNAPSHOT_BUDGET_MS);
    expect(median(unchanged)).toBeLessThan(SNAPSHOT_BUDGET_MS);
    const context = await requireWorkspaceMembership(cloned.db, owner.userId, world.workspaceId);
    let statements = 0;
    const counted = cloned.db.withPlugin({
      transformQuery: (args) => args.node,
      transformResult: (args) => {
        statements += 1;
        return Promise.resolve(args.result);
      },
    });
    const read = await snapshotOn(counted)((transaction) =>
      projectSnapshot(transaction, context, world.projectId, () => true),
    );
    expect([read.unchanged, statements]).toEqual([true, 3]);
  }, 60_000);
});
