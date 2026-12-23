/** A sign-in limited to one company's workspace changes the list of blocked people within that workspace alone (D-478). */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  type ClonedDatabase,
} from '@purlay/db';
import type { BlockList, ServerFrame } from '@purlay/types';
import { createApp } from '../../../ingress/http/app';
import { systemClock } from '../../../platform/clock';
import { inProcessBackplane, type Backplane } from '../../../realtime/bus';
import { companyNativeHeaders, signInCompanyNative } from '../../../testing/company-native-auth';
import { testDependencies } from '../../../testing/doubles';
import { aRoom } from '../../../testing/rooms';

let clone: ClonedDatabase;
beforeAll(async () => {
  clone = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);
afterAll(async () => {
  await clone.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

type SignIn = 'limited' | 'independent';

interface Answer {
  readonly status: number;
  readonly code: unknown;
  readonly message: unknown;
  /** Every field of the body, by name: an answer with one more would tell two cases apart. */
  readonly fields: readonly string[];
}

interface World {
  /** In the company's workspace with the caller. */
  readonly colleagueId: string;
  /** In another workspace with the caller, and not in the company's. */
  readonly outsiderId: string;
  readonly ask: (method: 'PUT' | 'DELETE', signIn: SignIn, whom: string) => Promise<Answer>;
  /** The whole list, as the caller's independent sign-in reads it. */
  readonly list: () => Promise<BlockList>;
  /** What was published since it was last asked. */
  readonly published: () => ServerFrame[];
}

/** One person in two workspaces, signed in twice: through the company of the first, and independently. */
const aWorld = async (): Promise<World> => {
  const company = await signInCompanyNative(clone.db);
  const elsewhere = await aRoom(clone.db, ['outsider']);
  await clone.db
    .insertInto('workspace_members')
    .values({
      workspace_id: elsewhere.workspaceId,
      user_id: company.companySession.userId,
      role: 'member',
    })
    .execute();
  const frames: ServerFrame[] = [];
  const own = inProcessBackplane();
  const backplane: Backplane = {
    ...own,
    node: (deliver, log) => ({
      ...own.node(deliver, log),
      publish: (_topic, frame): Promise<void> => {
        frames.push(frame);
        return Promise.resolve();
      },
    }),
  };
  const app = createApp(
    testDependencies({ database: clone.db, auth: company.auth, clock: systemClock, backplane }),
  );
  const cookies = { limited: company.cookie, independent: company.memberCookie };
  const call = async (method: string, path: string, signIn: SignIn): Promise<Response> =>
    await app.handle(
      new Request(`https://purlay.test${path}`, {
        method,
        headers: companyNativeHeaders(cookies[signIn]),
      }),
    );
  return {
    colleagueId: company.fixture.actor.context.userId,
    outsiderId: elsewhere.members['outsider']?.userId ?? '',
    ask: async (method, signIn, whom): Promise<Answer> => {
      const response = await call(method, `/api/me/blocks/${whom}`, signIn);
      const text = await response.text();
      const body = (text === '' ? {} : JSON.parse(text)) as Record<string, unknown>;
      const error = (body['error'] ?? {}) as Record<string, unknown>;
      return {
        status: response.status,
        code: error['code'],
        message: error['message'],
        fields: [...Object.keys(body), ...Object.keys(error)],
      };
    },
    list: async () =>
      (await (await call('GET', '/api/me/blocks', 'independent')).json()) as BlockList,
    published: () => frames.splice(0),
  };
};

const blockedIds = (list: BlockList): string[] => list.map(({ user }) => user.id);

describe('integration: the list of blocked people from a sign-in limited to one company', () => {
  test('takes nobody outside that workspace: the answer is the one for nobody, and nothing is said', async () => {
    const world = await aWorld();
    const nobody = await world.ask('PUT', 'limited', crypto.randomUUID());
    expect(nobody).toMatchObject({ status: 404, code: 'USER_NOT_FOUND' });
    expect(await world.ask('PUT', 'limited', world.outsiderId)).toEqual(nobody);
    expect(await world.list()).toEqual([]);
    expect(world.published()).toEqual([]);

    // The independent sign-in reaches both workspaces, and what it blocks is no more to be found from the limited one.
    expect((await world.ask('PUT', 'independent', world.outsiderId)).status).toBe(200);
    const list = await world.list();
    expect(blockedIds(list)).toEqual([world.outsiderId]);
    world.published();
    expect(await world.ask('PUT', 'limited', world.outsiderId)).toEqual(nobody);
    expect(await world.list()).toEqual(list);
    expect(world.published()).toEqual([]);
  });

  test('takes nobody outside that workspace off: the same 204, the block stands, and nothing is said', async () => {
    const world = await aWorld();
    await world.ask('PUT', 'independent', world.outsiderId);
    const list = await world.list();
    world.published();
    const nobody = await world.ask('DELETE', 'limited', crypto.randomUUID());
    expect(nobody.status).toBe(204);
    expect(await world.ask('DELETE', 'limited', world.outsiderId)).toEqual(nobody);
    expect(await world.ask('DELETE', 'limited', world.outsiderId)).toEqual(nobody);
    expect(await world.list()).toEqual(list);
    expect(world.published()).toEqual([]);

    expect(await world.ask('DELETE', 'independent', world.outsiderId)).toEqual(nobody);
    expect(await world.list()).toEqual([]);
    expect(world.published()).toMatchObject([
      { event: 'BLOCKS_UPDATED', data: { userId: world.outsiderId, blocked: false } },
    ]);
  });

  test('changes it for the people of that workspace, and says each change once', async () => {
    const world = await aWorld();
    for (const [method, status, blocked, held] of [
      ['PUT', 200, true, [world.colleagueId]],
      ['DELETE', 204, false, []],
    ] as const) {
      expect((await world.ask(method, 'limited', world.colleagueId)).status).toBe(status);
      expect(world.published()).toMatchObject([
        { event: 'BLOCKS_UPDATED', data: { userId: world.colleagueId, blocked } },
      ]);
      expect((await world.ask(method, 'limited', world.colleagueId)).status).toBe(status);
      expect(world.published()).toEqual([]);
      expect(blockedIds(await world.list())).toEqual([...held]);
    }
  });
});
