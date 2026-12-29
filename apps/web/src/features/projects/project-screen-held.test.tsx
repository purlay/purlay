/**
 * A project on screen whose later read fails (D-515): a failure that says nothing about the person's right leaves what is
 * held where it is; a refusal of the right, or of a thing that is gone, takes it away.
 */
import { describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import type { ProjectSnapshot } from '@purlay/types';
import { ApiError, type ApiErrorCode } from '../../data/errors';
import { installDom } from '../../testing/dom';
import { person } from '../../testing/user';
import {
  ITEMS,
  PROJECT,
  PROJECT_ID,
  leave,
  open,
  settle,
  type World,
} from './testing/project-world';

installDom();

const SNAPSHOT: ProjectSnapshot = {
  projectId: PROJECT_ID,
  items: [...ITEMS],
  links: [],
  linkedItems: [],
};
const TITLE = ITEMS.at(-1)?.title ?? '';

/** The screen open over reads that answer until told to fail, and the failure told to one of the two. */
const openThenFail = async (which: 'project' | 'items', failure: ApiError): Promise<World> => {
  let failing = false;
  const world = await open({
    over: {
      project: () =>
        failing && which === 'project' ? Promise.reject(failure) : Promise.resolve(PROJECT),
      projectSnapshot: () =>
        failing && which === 'items' ? Promise.reject(failure) : Promise.resolve(SNAPSHOT),
    },
  });
  expect(world.main().textContent).toContain(TITLE);
  failing = true;
  await act(() => world.view.world.client.refetchQueries({ queryKey: ['work-items'] }));
  await settle();
  return world;
};

const PASSING: readonly (readonly [number, ApiErrorCode])[] = [
  [0, 'NETWORK'],
  [429, 'RATE_LIMITED'],
  [500, 'INTERNAL'],
  [503, 'DATABASE_UNAVAILABLE'],
  [504, 'REQUEST_TIMEOUT'],
];

const REFUSED: readonly (readonly [number, ApiErrorCode])[] = [
  [401, 'UNAUTHENTICATED'],
  [403, 'FORBIDDEN'],
  [404, 'PROJECT_NOT_FOUND'],
  [410, 'MALFORMED'],
];

describe('a later read of a project on screen that fails (D-515)', () => {
  for (const which of ['project', 'items'] as const) {
    test.each(PASSING)(
      `of the ${which}, answered %i %s, leaves what is held`,
      async (status, code) => {
        const world = await openThenFail(which, new ApiError(status, code, 'not now'));
        expect(world.main().textContent).toContain(TITLE);
        expect(world.main().textContent).not.toContain('The project could not be loaded');
        await leave(world);
      },
    );

    test.each(REFUSED)(`of the ${which}, answered %i %s, takes it away`, async (status, code) => {
      const world = await openThenFail(which, new ApiError(status, code, 'no'));
      expect(world.main().textContent).not.toContain(TITLE);
      await leave(world);
    });
  }
});

describe('a project the server refused stays off the screen', () => {
  test.each(['project', 'items'] as const)(
    'of the %s: refused, then only failing, until a read succeeds again',
    async (which) => {
      let failure: ApiError | null = null;
      const answered = <T,>(of: typeof which, value: T): Promise<T> =>
        failure !== null && which === of ? Promise.reject(failure) : Promise.resolve(value);
      const world = await open({
        over: {
          project: () => answered('project', PROJECT),
          projectSnapshot: () => answered('items', SNAPSHOT),
        },
      });
      const readAgain = async (next: ApiError | null): Promise<string> => {
        failure = next;
        await act(() => world.view.world.client.refetchQueries({ queryKey: ['work-items'] }));
        await settle();
        return world.main().textContent;
      };
      expect(world.main().textContent).toContain(TITLE);
      for (const next of [
        new ApiError(403, 'FORBIDDEN', 'x'),
        new ApiError(503, 'DATABASE_UNAVAILABLE', 'x'),
        new ApiError(404, 'PROJECT_NOT_FOUND', 'x'),
        new ApiError(0, 'NETWORK', 'x'),
      ])
        expect(await readAgain(next)).not.toContain(TITLE);
      expect(await readAgain(null)).toContain(TITLE);
      await leave(world);
    },
  );

  test('a project that could not be read twice in a row says what is shown is old, once', async () => {
    let failing = false;
    let answered = SNAPSHOT;
    const world = await open({
      over: {
        project: () => Promise.resolve(PROJECT),
        projectSnapshot: () =>
          failing
            ? Promise.reject(new ApiError(503, 'DATABASE_UNAVAILABLE', 'x'))
            : Promise.resolve(answered),
      },
    });
    const readAgain = async (): Promise<number> => {
      await act(() => world.view.world.client.refetchQueries({ queryKey: ['work-items'] }));
      await settle();
      return within(world.main())
        .queryAllByRole('alert')
        .filter((alert) => alert.textContent.includes('brought up to date')).length;
    };
    failing = true;
    expect(await readAgain()).toBe(0);
    expect(await readAgain()).toBe(1);
    expect(await readAgain()).toBe(1);
    expect(world.main().textContent).toContain(TITLE);
    failing = false;
    answered = {
      ...SNAPSHOT,
      items: ITEMS.map((item) => ({ ...item, title: `${item.title}, renamed` })),
    };
    await person().click(within(world.main()).getByRole('button', { name: 'Retry' }));
    await settle();
    expect(within(world.main()).queryAllByRole('button', { name: 'Retry' }).length).toBe(0);
    expect(world.main().textContent).toContain(`${TITLE}, renamed`);
    await leave(world);
  });
});
