/**
 * A person signed in through their company who is removed, whose connection is closed or whose session has ended is told nothing
 * more of a project (D-514): withdrawn before the change, and withdrawn while the change is on its way, at each side of the read
 * that says who may have it. Over real sockets, with and without a sign-in policy.
 *
 * @needs-modules chat, projects
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  type ClonedDatabase,
} from '@purlay/db';
import { CLOSE_CODES, messageId, type ProjectDetail } from '@purlay/types';
import { compositionFor } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { recordPrimaryAuthentication } from '../../../modules/auth/authentication-evidence';
import { NO_SESSION_LIFETIME } from '../../../modules/auth/session-lifetime';
import { workspaceAccessStatus } from '../../../modules/workspaces/security/access';
import { systemClock } from '../../../platform/clock';
import { withoutRequest } from '../../../platform/logging';
import { requireWorkspaceSecurityMembership } from '../../../platform/tenancy';
import { companyNativeHeaders, signInCompanyNative } from '../../../testing/company-native-auth';
import { testDependencies } from '../../../testing/doubles';
import { listenAs, type Ear } from '../../../testing/live-ear';
import { watchStatements } from '../../../testing/statement-counter';

let clone: ClonedDatabase;
beforeAll(async () => {
  clone = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);
afterAll(async () => {
  await clone.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

/** In the writer's transaction: who is told. */
const saysWhoIsTold = (text: string): boolean => text.includes('as "company_sign_in"');
/** The first statement of the delivery's snapshot, which sees nothing committed after it. */
const beginsTheDelivery = (text: string): boolean =>
  text.includes('from "workspaces" left join "workspace_members"');
/** The membership's guard of a request, with the company's proof in it. */
const isTheGate = (text: string): boolean =>
  text.includes('workspace_identity_sessions') && text.includes('from "workspace_members"');

interface World {
  readonly workspaceId: string;
  readonly project: string;
  readonly person: { readonly userId: string; readonly sessionId: string };
  /** The company session's socket. */
  readonly theirs: Ear;
  readonly call: (method: string, path: string, body?: unknown) => Promise<Response>;
  readonly signOut: () => Promise<unknown>;
  /** The owner's socket: a session of the product, not of the company. */
  readonly witness: Ear;
  /** One more field, by the owner. */
  readonly write: () => Promise<void>;
  /** One more field, by the owner, whose own socket has heard of it: then everyone the frame was for has been answered. */
  readonly change: () => Promise<void>;
  /** Does `act` on another connection as soon as the next statement of that kind is answered. */
  readonly onceAnswered: (which: (text: string) => boolean, act: () => Promise<unknown>) => void;
  readonly stop: () => Promise<void>;
}

const enforceAPolicy = async (
  company: Awaited<ReturnType<typeof signInCompanyNative>>,
  workspaceId: string,
): Promise<void> => {
  const { actor, dependencies } = company.fixture;
  await clone.db
    .updateTable('workspaces')
    .set({ access_policy_epoch: '1' })
    .where('id', '=', workspaceId)
    .execute();
  await clone.db
    .insertInto('workspace_access_policies')
    .values({
      workspace_id: workspaceId,
      epoch: '1',
      mode: 'enforced',
      sign_in: 'any',
      require_mfa: false,
      idle_minutes: 15,
      max_age_hours: 1,
      mfa_max_age_minutes: 5,
    })
    .execute();
  const owner = { userId: actor.context.userId, sessionId: actor.sessionId };
  await recordPrimaryAuthentication(clone.db, owner.sessionId, owner.userId, {
    method: 'password',
    authenticatedAt: systemClock.now(),
  });
  for (const { userId, sessionId } of [owner, company.companySession]) {
    const access = await workspaceAccessStatus(
      {
        ...dependencies,
        database: clone.db,
        clock: systemClock,
        lifetime: () => NO_SESSION_LIFETIME,
      },
      {
        context: await requireWorkspaceSecurityMembership(clone.db, userId, workspaceId),
        sessionId,
      },
    );
    expect(access.state).toBe('allowed');
  }
};

const aWorld = async (policy: boolean): Promise<World> => {
  let after:
    { readonly which: (text: string) => boolean; readonly act: () => Promise<unknown> } | undefined;
  let deliveries = 0;
  const database = watchStatements(clone.db, async (text) => {
    if (beginsTheDelivery(text)) deliveries += 1;
    if (after?.which(text) !== true) return;
    const { act } = after;
    after = undefined;
    await act();
  });
  const company = await signInCompanyNative(database);
  const app = createApp(
    testDependencies({
      database,
      auth: company.auth,
      clock: systemClock,
      composition: compositionFor(undefined, 'open'),
    }),
  );
  const workspaceId = company.fixture.member.context.workspaceId;
  const as =
    (cookie: string): World['call'] =>
    async (method, path, body) =>
      await withoutRequest(
        async () =>
          await app.handle(
            new Request(`https://purlay.test${path}`, {
              method,
              headers: companyNativeHeaders(cookie),
              ...(body === undefined ? {} : { body: JSON.stringify(body) }),
            }),
          ),
      );
  const asOwner = as(company.ownerCookie);
  if (policy) await enforceAPolicy(company, workspaceId);
  const made = await asOwner('POST', `/api/workspaces/${workspaceId}/projects`, {
    templateId: 'simple-list',
    name: 'İzmir',
  });
  expect(made.status).toBe(201);
  const project = ((await made.json()) as ProjectDetail).id;
  const port = app.listen(0);
  const [theirs, witness] = await listenAs(app, port, [company.cookie, company.ownerCookie]);
  let fields = 0;
  const write = async (): Promise<void> => {
    fields += 1;
    const field = await asOwner(
      'POST',
      `/api/workspaces/${workspaceId}/projects/${project}/fields`,
      { id: messageId(systemClock.now()), name: `Aşama ${String(fields)}`, kind: 'text' },
    );
    expect(field.status).toBe(201);
  };
  return {
    workspaceId,
    project,
    person: company.companySession,
    theirs,
    call: as(company.cookie),
    signOut: async (): Promise<void> => {
      expect((await as(company.cookie)('POST', '/auth/logout')).status).toBeLessThan(300);
    },
    witness,
    write,
    change: async (): Promise<void> => {
      const before = deliveries;
      await write();
      expect((await witness.heard()).map(({ event }) => event)).toEqual(['PROJECT_CHANGED']);
      // Asked together: the owner's answer is everyone's.
      expect(deliveries - before).toBe(1);
    },
    onceAnswered: (which, act): void => {
      after = { which, act };
    },
    stop: async (): Promise<void> => {
      theirs.close();
      witness.close();
      await app.stop(true);
    },
  };
};

/** Each as the database alone says it, so that nothing but the read can refuse the session. */
const WITHDRAWALS: readonly {
  readonly what: string;
  readonly act: (world: World) => Promise<unknown>;
  /** Whether the write itself still names them among who is told: a removed person is nobody's member. */
  readonly named: boolean;
}[] = [
  {
    what: 'the person was removed',
    act: async ({ workspaceId, person }) =>
      await clone.db
        .deleteFrom('workspace_members')
        .where('workspace_id', '=', workspaceId)
        .where('user_id', '=', person.userId)
        .execute(),
    named: false,
  },
  {
    what: 'the connection was closed',
    act: async ({ workspaceId }) =>
      await clone.db
        .updateTable('workspace_identity_connections')
        .set({ enabled: false })
        .where('workspace_id', '=', workspaceId)
        .execute(),
    named: true,
  },
  {
    what: 'the session ended',
    act: async ({ person }) =>
      await clone.db.deleteFrom('sessions').where('id', '=', person.sessionId).execute(),
    named: true,
  },
];

const eventsOf = async (ear: Ear): Promise<readonly string[]> =>
  (await ear.heard()).map(({ event }) => event);

/** What a socket is told that may not have a frame, once, and what it is told as it next speaks and is found ended. */
const REFUSED = 'ERROR';
const ENDED = 'SESSION_ENDED';

describe('integration: a company session that no longer stands is told nothing more of a project', () => {
  test.each(WITHDRAWALS)('$what before the change', async ({ act, named }) => {
    const world = await aWorld(false);
    try {
      await world.change();
      expect(await eventsOf(world.theirs)).toEqual(['PROJECT_CHANGED']);
      await act(world);
      await world.change();
      expect(await eventsOf(world.theirs)).toEqual(named ? [REFUSED, ENDED] : [ENDED]);
      expect(await world.theirs.closed).toBe(CLOSE_CODES.SESSION_ENDED);
    } finally {
      await world.stop();
    }
  });

  test.each(WITHDRAWALS)(
    '$what once the change says who is told, and before the delivery asks',
    async ({ act }) => {
      const world = await aWorld(false);
      try {
        world.onceAnswered(saysWhoIsTold, async () => await act(world));
        await world.change();
        expect(await eventsOf(world.theirs)).toEqual([REFUSED, ENDED]);
      } finally {
        await world.stop();
      }
    },
  );

  test.each(WITHDRAWALS)(
    '$what once the delivery has asked: that one frame at most, which says nothing of the change, and no other',
    async ({ act, named }) => {
      const world = await aWorld(false);
      try {
        world.onceAnswered(beginsTheDelivery, async () => await act(world));
        await world.change();
        await world.change();
        const heard = await world.theirs.heard();
        // An answer is up to one delivery old when the frame leaves (D-514); the read it leads to is judged anew.
        expect(heard.map(({ event }) => event)).toEqual(
          named ? ['PROJECT_CHANGED', REFUSED, ENDED] : ['PROJECT_CHANGED', ENDED],
        );
        expect(heard[0]?.data).toEqual({
          workspaceId: world.workspaceId,
          projectId: world.project,
          what: 'fields',
          readWithinMs: 5_000,
        });
        const read = await world.call(
          'GET',
          `/api/workspaces/${world.workspaceId}/projects/${world.project}/fields`,
        );
        expect(read.status).toBe(401);
      } finally {
        await world.stop();
      }
    },
  );

  test.each([
    ['once the change says who is told', saysWhoIsTold],
    ['once the delivery has asked', beginsTheDelivery],
  ] as const)('the person signs out %s: nothing of it reaches them', async (_when, which) => {
    const world = await aWorld(false);
    try {
      world.onceAnswered(which, world.signOut);
      await world.change();
      // The end of a session goes ahead of a frame that still waits, which is then not written.
      expect(await eventsOf(world.theirs)).toEqual([ENDED]);
      expect(await world.theirs.closed).toBe(CLOSE_CODES.SESSION_ENDED);
    } finally {
      await world.stop();
    }
  });
});

describe('integration: a company session under a sign-in policy', () => {
  test('nobody is told of a change there, by the company or not', async () => {
    const world = await aWorld(true);
    try {
      await world.write();
      expect(await world.witness.heard()).toEqual([]);
      expect(await world.theirs.heard()).toEqual([]);
    } finally {
      await world.stop();
    }
  });

  /**
   * The policy asks the company's proof itself, after the gate has: the last word of a read. Were it to take the answer the
   * session's own proof gave at the start of the request, a connection closed in between would still be answered (D-514).
   */
  test.each(WITHDRAWALS)(
    'a read of the fields is refused where $what between the gate and the policy',
    async ({ act }) => {
      const world = await aWorld(true);
      try {
        const path = `/api/workspaces/${world.workspaceId}/projects/${world.project}/fields`;
        expect((await world.call('GET', path)).status).toBe(200);
        const withdrawn = Promise.withResolvers<undefined>();
        world.onceAnswered(isTheGate, async () => {
          await act(world);
          withdrawn.resolve(undefined);
        });
        const read = await world.call('GET', path);
        await withdrawn.promise;
        expect(read.status).toBe(403);
        expect(await read.json()).toMatchObject({ error: { code: 'WORKSPACE_ACCESS_REQUIRED' } });
      } finally {
        await world.stop();
      }
    },
  );
});
