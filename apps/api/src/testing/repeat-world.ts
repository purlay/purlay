/** Items that repeat (D-521) and the worker that makes them, `make:repeats`, as the build carries it, at a moment a test gives. */
import type { Executor } from '@purlay/db';
import { messageId, type ItemRepeat, type ItemRepeatRule } from '@purlay/types';
import { expect } from 'bun:test';
import { composition } from '../composition';
import { createApp } from '../ingress/http/app';
import { seamsOfModules } from '../module-seams-wiring';
import {
  startWorkers,
  type RunningWorker,
  type WorkersDependencies,
} from '../modules/workers/module-workers';
import { fixedClock } from '../platform/clock';
import type { EventBus } from '../platform/events';
import { withoutRequest } from '../platform/logging';
import { createMetricsRegistry } from '../platform/metrics';
import { NOW, aRecordingLogger, testDependencies } from './doubles';
import { anItem, code, person, type Answer, type World } from './trash-world';
import { runOnePass } from './worker-pass';

const DAILY: ItemRepeatRule = { unit: 'day', every: 1 };

/** A request at a moment. */
export const askedAt = async (
  world: World,
  moment: string,
  who: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<Answer> => {
  const clock = fixedClock(new Date(moment));
  const app = createApp(testDependencies({ database: world.db, clock, composition }));
  const response = await app.handle(
    new Request(`https://purlay.test${world.base}${path}`, {
      method,
      headers: {
        cookie: person(world, who).cookie,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
  const text = await response.text();
  return {
    status: response.status,
    body: text === '' ? null : (JSON.parse(text) as unknown),
    etag: null,
    retryAfter: null,
  };
};

let tick = 0;

/** An item set to repeat, by `who` at `moment`: noon of 9 September 2026, a Wednesday, unless the test says otherwise. */
export const setToRepeat = async (
  world: World,
  {
    fromItemId,
    who = 'bob',
    moment = '2026-09-09T12:00:00.000Z',
    ...given
  }: {
    readonly fromItemId?: string;
    readonly who?: string;
    readonly moment?: string;
    readonly rule?: ItemRepeatRule;
    readonly endsOn?: string;
  } = {},
): Promise<ItemRepeat> => {
  const answer = await askedAt(
    world,
    moment,
    who,
    'POST',
    `/projects/${world.project.id}/item-repeats`,
    {
      id: messageId(new Date(NOW.getTime() + (tick += 1))),
      fromItemId: fromItemId ?? (await anItem(world, 'Haftalık rapor', {}, 'lena')).id,
      rule: DAILY,
      ...given,
    },
  );
  expect(code(answer)).toEqual([201, undefined]);
  return answer.body as ItemRepeat;
};

const registry = createMetricsRegistry();
const metrics = {
  outboxDropped: registry.counter('rw_dropped', 'rw_dropped', ['module', 'fact']),
  outboxRefused: registry.counter('rw_refused', 'rw_refused', ['module', 'fact']),
  inboxEntries: registry.counter('rw_entries', 'rw_entries', ['module', 'kind']),
  inboxCollapsed: registry.counter('rw_collapsed', 'rw_collapsed', ['module', 'kind']),
};

const makeRepeats = (): RunningWorker => {
  const worker = composition.workers.find(
    ({ module, name }) => module === 'projects' && name === 'make:repeats',
  );
  if (worker === undefined) throw new Error('the build carries no worker for what repeats');
  return worker;
};

/** What a pass left besides its rows. */
export interface Passed {
  /** What it counted as failed. */
  readonly failures: readonly unknown[];
  readonly lines: readonly Record<string, unknown>[];
  /** The topics it published on: whose tabs were told. */
  readonly topics: readonly string[];
}

/** What the build starts the loop with, its seams included, at a moment, and what the loop writes and publishes. */
const startedWith = (
  db: Executor,
  moment: string,
): Omit<Passed, 'failures'> & {
  readonly dependencies: Omit<WorkersDependencies, 'failures' | 'later'>;
} => {
  const { log, lines } = aRecordingLogger();
  const topics: string[] = [];
  const bus: EventBus = {
    publish: (topic) => {
      topics.push(topic);
      return Promise.resolve();
    },
    subscribe: () => true,
    unsubscribe: () => undefined,
    forget: () => undefined,
  };
  const clock = fixedClock(new Date(moment));
  const seamsFor = seamsOfModules({
    composition,
    clock,
    bus,
    log,
    metrics,
    outboxPendingMax: 1000,
    deliveriesPerMinuteMax: null,
  });
  const { portsFor, entitledFor } = composition;
  return {
    lines,
    topics,
    dependencies: { database: db, clock, log, bus, portsFor, entitledFor, seamsFor },
  };
};

/** One whole pass of the loop as the build starts it, with the build's seams, at a moment. */
export const passAt = async (
  db: Executor,
  moment: string,
  elapsed?: () => number,
): Promise<Passed> => {
  const { dependencies, lines, topics } = startedWith(db, moment);
  const failures = await withoutRequest(
    async () =>
      await runOnePass(makeRepeats(), {
        ...dependencies,
        ...(elapsed === undefined ? {} : { elapsed }),
      }),
  );
  return { failures, lines, topics };
};

/** The loop as a process has it, which goes on until it is told to stop; and what it counted as failed. */
export const processAt = (
  db: Executor,
  moment: string,
): { readonly stop: () => Promise<void>; readonly failures: readonly unknown[] } => {
  const failures: unknown[] = [];
  const workers = withoutRequest(() =>
    startWorkers([makeRepeats()], {
      ...startedWith(db, moment).dependencies,
      failures: {
        inc: (labels): void => {
          failures.push(labels);
        },
      },
    }),
  );
  return {
    failures,
    stop: async (): Promise<void> => {
      await workers.stop();
    },
  };
};

export interface RepeatNow {
  readonly nextOn: string | null;
  readonly refusal: string | null;
  readonly refusedAt: string | null;
  readonly updatedAt: string;
}

export const repeatNow = async (db: Executor, repeatId: string): Promise<RepeatNow> => {
  const row = await db
    .selectFrom('project_item_repeats')
    .select(['refusal', 'refused_at', 'updated_at'])
    .select((builder) => builder.cast<string | null>(builder.ref('next_on'), 'text').as('next_on'))
    .where('id', '=', repeatId)
    .executeTakeFirstOrThrow();
  return {
    nextOn: row.next_on,
    refusal: row.refusal,
    refusedAt: row.refused_at?.toISOString() ?? null,
    updatedAt: row.updated_at.toISOString(),
  };
};

/** The days a repeat was made on, in order, but the day it was set. */
export const daysMade = async (db: Executor, repeatId: string): Promise<readonly string[]> =>
  (
    await db
      .selectFrom('project_item_repeat_runs')
      .select((builder) => builder.cast<string>(builder.ref('occurs_on'), 'text').as('day'))
      .where('repeat_id', '=', repeatId)
      .orderBy('occurs_on')
      .execute()
  )
    .map(({ day }) => day)
    .slice(1);

export interface MadeRow {
  readonly id: string;
  readonly title: string;
  readonly parentId: string | null;
  readonly assigneeId: string | null;
  readonly createdBy: string | null;
  readonly updatedBy: string | null;
  readonly dueOn: string | null;
  readonly trail: Readonly<Record<string, string>>;
}

/** The items the trail says a repeat made, in the order they were made in. */
export const madeBy = async (db: Executor, repeatId: string): Promise<readonly MadeRow[]> => {
  const rows = await db
    .selectFrom('work_items as item')
    .innerJoin('audit_log as entry', (join) =>
      join
        .on((on) =>
          on(
            on.cast<string>(on.ref('entry.target_id'), 'text'),
            '=',
            on.cast<string>(on.ref('item.id'), 'text'),
          ),
        )
        .on('entry.action', '=', 'work_item.created'),
    )
    .select([
      'item.id',
      'item.title',
      'item.parent_id',
      'item.assignee_id',
      'item.created_by',
      'item.updated_by',
      'entry.actor_user_id',
      'entry.metadata',
    ])
    .select((builder) =>
      builder.cast<string | null>(builder.ref('item.due_on'), 'text').as('due_on'),
    )
    .where((where) =>
      where(
        where.fn<string>('jsonb_extract_path_text', ['entry.metadata', where.val('repeat')]),
        '=',
        repeatId,
      ),
    )
    .orderBy('item.number')
    .execute();
  return rows.map((row) => {
    expect(row.actor_user_id).toBeNull();
    return {
      id: row.id,
      title: row.title,
      parentId: row.parent_id,
      assigneeId: row.assignee_id,
      createdBy: row.created_by,
      updatedBy: row.updated_by,
      dueOn: row.due_on,
      trail: row.metadata as Readonly<Record<string, string>>,
    };
  });
};

export interface Told {
  readonly to: string;
  readonly kind: string;
  readonly actor: string | null;
  readonly subject: string;
  readonly params: unknown;
}

/** What the workspace's people were told of repeats, by whom they are and when. */
export const toldIn = async (world: World): Promise<readonly Told[]> =>
  (
    await world.db
      .selectFrom('inbox_entries')
      .select(['user_id', 'kind', 'actor_id', 'subject_id', 'params'])
      .where('workspace_id', '=', world.workspaceId)
      .where('kind', 'in', ['work_item_repeated', 'item_repeat_refused', 'work_item_assigned'])
      .orderBy('id')
      .execute()
  ).map((row) => ({
    to:
      Object.entries(world.people).find(([, { userId }]) => userId === row.user_id)?.[0] ??
      row.user_id,
    kind: row.kind,
    actor: row.actor_id,
    subject: row.subject_id,
    params: row.params,
  }));

/** Sets the zone the workspace's days are counted in. */
export const inZone = async (world: World, zone: string): Promise<void> => {
  await world.db
    .updateTable('workspaces')
    .set({ time_zone: zone })
    .where('id', '=', world.workspaceId)
    .execute();
};
