/** The client of the list of blocked people (D-478): its paths, methods and answers, through the schema check of `http.ts`. */
import { describe, expect, test } from 'bun:test';
import type { BlockedPerson } from '@purlay/types';
import { BOB, WHEN } from '../../testing/fixtures';
import { createHttp } from '../http';
import { createBlocksApi } from './blocks';

const blocked: BlockedPerson = { user: BOB, blockedAt: WHEN };

const harness = (
  answer: unknown,
  status = 200,
): { api: ReturnType<typeof createBlocksApi>; calls: string[] } => {
  const calls: string[] = [];
  const fetchFn = ((url: string, init: RequestInit) => {
    calls.push(`${String(init.method)} ${url}`);
    return Promise.resolve(
      status === 204
        ? new Response(null, { status })
        : new Response(JSON.stringify(answer), { status }),
    );
  }) as unknown as typeof fetch;
  return { api: createBlocksApi(createHttp(fetchFn)), calls };
};

describe('the endpoints of blocking somebody', () => {
  test('the list is the caller’s own, decoded', async () => {
    const { api, calls } = harness([blocked]);
    expect(await api.blockedPeople()).toEqual([blocked]);
    expect(calls).toEqual(['GET /api/me/blocks']);
  });

  test('a block answers the person with when, and lifting one answers nothing', async () => {
    const one = harness(blocked);
    expect(await one.api.blockPerson(BOB.id)).toEqual(blocked);
    expect(one.calls).toEqual([`PUT /api/me/blocks/${BOB.id}`]);
    const none = harness(undefined, 204);
    await none.api.unblockPerson(BOB.id);
    expect(none.calls).toEqual([`DELETE /api/me/blocks/${BOB.id}`]);
  });

  test('an answer that is not the list is refused, never drawn', async () => {
    const failed = await harness([{ user: BOB }])
      .api.blockedPeople()
      .then(
        () => undefined,
        (error: unknown) => error,
      );
    expect(failed).toBeInstanceOf(Error);
  });
});
