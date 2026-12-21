/**
 * A project's snapshot at volume (D-366, design §6.20, §6.23): a project at the 5 000-item cap with 2 000 links to another
 * project's items, in one answer within the design's bounds, and its `304`. On a cloned database whose statistics describe the
 * world (#1710): on the shared one the world is never committed, so autovacuum, analysing a table while this or another file's
 * rows are in flight, can record it as pages with no row; planned on that, each link joins every item of the project once a row,
 * and the answer ran past the module's deadline (`504`). Each time is printed beside its line. Every item also wears labels and
 * holds a value in each of the eight fields a project may have (D-439, D-457); the same eight with the longest texts are
 * measured and printed, not held.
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
  FIELD_KINDS,
  FIELD_TEXT_MAX,
  FIELDS_PER_PROJECT_MAX,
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
  aFieldSet,
  aLabelSet,
  aLinkGraph,
  aProjectWorld,
  PROJECT_WORLDS,
} from '../../../testing/projects-volume';
import { aSignedInUser } from '../../../testing/signed-in';
import { countStatements } from '../../../testing/statement-counter';
import { projectSnapshot } from '../snapshot';

/** Design §6.23 (plan G2.4): the large project's snapshot is held to its lines with this many links in it. */
const VOLUME_LINKS = 2_000;
/** Labels each item wears at volume (D-439): the plan's 5 000 × 3, from a full palette of the project's. */
const LABELS_WORN = 3;
/** A project's own fields at volume (D-457): eight of mixed kinds, every item holding a value in each, texts of about forty. */
const VOLUME_FIELDS = [
  'text',
  'number',
  'date',
  'select',
  'multi_select',
  'person',
  'checkbox',
  'url',
] as const;
const VOLUME_TEXT_LENGTH = 40;
/** The tables a project's fields and their values are in, analysed with the world. */
const FIELD_TABLES = [
  'project_fields',
  'project_field_options',
  'work_item_field_values',
  'work_item_field_choices',
] as const;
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
    await aFieldSet(cloned.db, world, VOLUME_FIELDS, VOLUME_TEXT_LENGTH);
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
      ...FIELD_TABLES,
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
    expect(snapshot.fields).toHaveLength(VOLUME_FIELDS.length);
    expect(
      snapshot.items.every(
        (item) => Object.keys(item.values ?? {}).length === VOLUME_FIELDS.length,
      ),
    ).toBe(true);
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
      `snapshot of ${String(WORK_ITEMS_PER_PROJECT_MAX)} items wearing ${String(LABELS_WORN)} labels each, holding ${String(VOLUME_FIELDS.length)} fields' values, ${String(VOLUME_LINKS)} links and ${String(snapshot.linkedItems?.length)} far items: ${(raw / 1024).toFixed(0)} KB raw, ${(gzipped / 1024).toFixed(0)} KB gzipped; ` +
        `200 median ${median(times).toFixed(0)} ms (max ${Math.max(...times).toFixed(0)}), 304 median ${median(unchanged).toFixed(1)} ms (max ${Math.max(...unchanged).toFixed(1)})\n`,
    );
    // Design §6.23's lines at 5 000 items (400 ms whole, 20 ms unchanged) are held by `budget:latency`'s reference run (D-49);
    // here a loaded machine's bound, and the shape that keeps the 304 cheap: three statements whatever the links (audit F7).
    expect(median(times)).toBeLessThan(SNAPSHOT_BUDGET_MS);
    expect(median(unchanged)).toBeLessThan(SNAPSHOT_BUDGET_MS);
    const context = await requireWorkspaceMembership(cloned.db, owner.userId, world.workspaceId);
    const { db: counted, count: statements } = countStatements(cloned.db);
    const read = await snapshotOn(counted)((transaction) =>
      projectSnapshot(transaction, context, world.projectId, () => true),
    );
    expect([read.unchanged, statements()]).toEqual([true, 3]);
  }, 60_000);

  // Two shapes of the most a project holds: every kind in turn (the texts and links at their longest), and every field a text of
  // its longest, the heaviest answer a project's fields can make. Neither has labels or links: the fields' own share, measured
  // alone.
  const fieldsAtTheLimit = {
    'every kind in turn': Array.from(
      { length: FIELDS_PER_PROJECT_MAX },
      (_, at) => FIELD_KINDS[at % FIELD_KINDS.length] ?? 'text',
    ),
    'every one a text': Array.from({ length: FIELDS_PER_PROJECT_MAX }, () => 'text'),
  };
  for (const [shape, kinds] of Object.entries(fieldsAtTheLimit))
    test(`measured, not held: ${String(WORK_ITEMS_PER_PROJECT_MAX)} items holding a value in each of ${String(FIELDS_PER_PROJECT_MAX)} fields, ${shape}, texts of ${String(FIELD_TEXT_MAX)} characters`, async () => {
      const world = await aProjectWorld(cloned.db, PROJECT_WORLDS.large);
      await aFieldSet(cloned.db, world, kinds, FIELD_TEXT_MAX);
      await analyzed(cloned.db, ['work_items', ...FIELD_TABLES]);
      const context = await requireWorkspaceMembership(cloned.db, world.ownerId, world.workspaceId);
      const { db: counted, count: statements } = countStatements(cloned.db);
      const started = performance.now();
      const read = await snapshotOn(counted)((transaction) =>
        projectSnapshot(transaction, context, world.projectId, () => false),
      );
      const took = performance.now() - started;
      if (read.unchanged) throw new Error('a full read was asked for');
      const text = JSON.stringify(read.snapshot);
      expect(
        read.snapshot.items.every((item) => Object.keys(item.values ?? {}).length === kinds.length),
      ).toBe(true);
      process.stdout.write(
        `snapshot of ${String(WORK_ITEMS_PER_PROJECT_MAX)} items × ${String(kinds.length)} fields (${shape}), texts of ${String(FIELD_TEXT_MAX)}: ` +
          `${(Buffer.byteLength(text) / 1024).toFixed(0)} KB raw, ${(gzipSync(text).length / 1024).toFixed(0)} KB gzipped, ` +
          `${String(statements())} statements, ${took.toFixed(0)} ms\n`,
      );
    }, 60_000);
});
