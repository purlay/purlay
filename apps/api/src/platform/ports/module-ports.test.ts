/**
 * What a module is handed of the ports it `uses` (D-283 §3) and how it shows a link to another module's record (D-291): the
 * view of one workspace, with `undefined` for a provider that is not run, was stopped or is not granted, and one answer for a
 * record that cannot be shown. The provider that reads a real table is `features/projects/records.integration.test.ts`.
 */
import { describe, expect, test } from 'bun:test';
import type { Executor } from '@purlay/db';
import { modulePorts, noPorts, type PortSources } from './module-ports';
import type { RecordResolver, WorkspaceScope } from './record-ref';

const database = {} as Executor;
const WORKSPACE = 'w1';
const everything: WorkspaceScope = { workspaceId: WORKSPACE, modules: null };

const widgets: RecordResolver = {
  resolveMany: ({ scope, type, ids }) =>
    Promise.resolve(
      new Map(
        ids
          .filter((id) => type === 'widget' && id === 'w-1' && scope.workspaceId === WORKSPACE)
          .map((id) => [id, { label: 'A widget' }]),
      ),
    ),
};

const sourcesOf = (overrides: Partial<PortSources> = {}): PortSources => ({
  uses: ['tickets.records'],
  providerOf: (capability) => (capability === 'tickets.records' ? 'tickets' : undefined),
  running: () => ({ 'tickets.records': widgets }),
  ...overrides,
});

const ticketRef = { module: 'tickets', type: 'widget', id: 'w-1' } as const;

describe('the ports of a module', () => {
  test('are those of the capabilities it uses, where the provider runs', () => {
    expect(modulePorts(sourcesOf(), database).of(everything)).toEqual({
      'tickets.records': widgets,
    });
  });

  test('are absent where the provider is not run', () => {
    const view = modulePorts(
      sourcesOf({ providerOf: () => undefined, running: () => ({}) }),
      database,
    );
    expect(view.of(everything)).toEqual({});
  });

  test('are absent where the provider is stopped, as the module is when it is read', () => {
    let stopped = false;
    const view = modulePorts(
      sourcesOf({ running: () => (stopped ? {} : { 'tickets.records': widgets }) }),
      database,
    );
    expect(view.of(everything)['tickets.records']).toBe(widgets);
    stopped = true;
    expect(view.of(everything)['tickets.records']).toBeUndefined();
  });

  test('are asked for each workspace: absent where the workspace is not granted the provider', () => {
    const view = modulePorts(sourcesOf(), database);
    const granted = { workspaceId: WORKSPACE, modules: new Set(['tasks', 'tickets']) };
    const withheld = { workspaceId: 'w2', modules: new Set(['tasks']) };
    expect(view.of(granted)['tickets.records']).toBe(widgets);
    expect(view.of(withheld)['tickets.records']).toBeUndefined();
  });

  test('leave out a capability the module does not use, though its provider runs', () => {
    const view = modulePorts(sourcesOf({ uses: [] }), database);
    expect(view.of(everything)).toEqual({});
  });
});

describe('a process without a composition', () => {
  test('has no ports at all', () => {
    expect(noPorts.of(everything)).toEqual({});
  });
});

describe('resolveRef', () => {
  test('answers the live label of a record the workspace has', async () => {
    expect(await modulePorts(sourcesOf(), database).resolveRef(ticketRef, everything)).toEqual({
      status: 'available',
      ref: ticketRef,
      label: 'A widget',
    });
  });

  test('answers unavailable, the same value, for every reason a record cannot be shown', async () => {
    const view = modulePorts(sourcesOf(), database);
    const notRun = modulePorts(
      sourcesOf({ providerOf: () => undefined, running: () => ({}) }),
      database,
    );
    const answers = await Promise.all([
      notRun.resolveRef(ticketRef, everything),
      view.resolveRef(ticketRef, { workspaceId: WORKSPACE, modules: new Set(['tasks']) }),
      view.resolveRef({ ...ticketRef, id: 'gone' }, everything),
      view.resolveRef(ticketRef, { workspaceId: 'other', modules: null }),
      view.resolveRef({ ...ticketRef, type: 'unknown' }, everything),
      view.resolveRef({ ...ticketRef, module: 'wiki' }, everything),
      modulePorts(sourcesOf({ uses: [] }), database).resolveRef(ticketRef, everything),
      noPorts.resolveRef(ticketRef, everything),
    ]);
    expect(new Set(answers.map((answer) => JSON.stringify(answer)))).toEqual(
      new Set([JSON.stringify({ status: 'unavailable' })]),
    );
  });

  test('does not hide a failure of the provider’s database as an absent record', async () => {
    const broken: RecordResolver = {
      resolveMany: () => Promise.reject(new Error('connection lost')),
    };
    const view = modulePorts(
      sourcesOf({ running: () => ({ 'tickets.records': broken }) }),
      database,
    );
    const failure = await view.resolveRef(ticketRef, everything).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(failure).toEqual(new Error('connection lost'));
  });
});

describe('resolveRefs', () => {
  test('answers in the order of the refs, each as resolveRef would, and asks the provider once for a kind of record', async () => {
    const asked: (readonly string[])[] = [];
    const counting: RecordResolver = {
      resolveMany: async (input) => {
        asked.push(input.ids);
        return await widgets.resolveMany(input);
      },
    };
    const view = modulePorts(
      sourcesOf({ running: () => ({ 'tickets.records': counting }) }),
      database,
    );
    const refs = [
      { ...ticketRef, id: 'gone' },
      ticketRef,
      { ...ticketRef, type: 'unknown' },
      { module: 'wiki', type: 'page', id: 'p-1' },
      ticketRef,
      ...Array.from({ length: 50 }, (_, index) => ({
        ...ticketRef,
        id: `missing-${String(index)}`,
      })),
    ];
    const answers = await view.resolveRefs(refs, everything);
    expect(answers.map((answer) => answer.status)).toEqual(
      refs.map((ref) =>
        ref.module === 'tickets' && ref.id === 'w-1' && ref.type === 'widget'
          ? 'available'
          : 'unavailable',
      ),
    );
    expect(answers[1]).toEqual({ status: 'available', ref: ticketRef, label: 'A widget' });
    // `widget` and `unknown` are two kinds, `wiki` has no port: two questions however many refs.
    expect(asked).toHaveLength(2);
    expect(await view.resolveRefs([], everything)).toEqual([]);
  });

  test('answers unavailable for every ref where the workspace is not granted the provider', async () => {
    const answers = await modulePorts(sourcesOf(), database).resolveRefs([ticketRef, ticketRef], {
      workspaceId: WORKSPACE,
      modules: new Set(['tasks']),
    });
    expect(answers).toEqual([{ status: 'unavailable' }, { status: 'unavailable' }]);
  });
});

describe('the ports bound to another executor', () => {
  test('ask the provider through it, so a question asked inside a transaction is asked on that transaction (D-391)', async () => {
    const asked: Executor[] = [];
    const recording: RecordResolver = {
      resolveMany: ({ database: through, ids }) => {
        asked.push(through);
        return Promise.resolve(new Map(ids.map((id) => [id, { label: 'A widget' }])));
      },
    };
    const transaction = {} as Executor;
    const view = modulePorts(
      sourcesOf({ running: () => ({ 'tickets.records': recording }) }),
      database,
    );
    expect((await view.on(transaction).resolveRef(ticketRef, everything)).status).toBe('available');
    await view.resolveRef(ticketRef, everything);
    expect(asked).toEqual([transaction, database]);
    expect(asked[0]).toBe(transaction);
  });

  test('are none where there were none', async () => {
    expect(await noPorts.on(database).resolveRef(ticketRef, everything)).toEqual({
      status: 'unavailable',
    });
  });
});
