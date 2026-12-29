/**
 * Who may have a project's frame is asked for everyone at once (D-514). The rule is the one every other frame of a workspace is
 * written by, asked person by person in `workspace-delivery.ts`: the two are compared here over every kind of person, so that
 * neither can move without the other.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  type ClonedDatabase,
  type Executor,
} from '@purlay/db';
import type { ServerFrame } from '@purlay/types';
import { systemClock } from '../../../platform/clock';
import type { WorkspaceFrameProjector } from '../../../platform/ports/channel-delivery';
import { aSignedInUser } from '../../../testing/signed-in';
import { aUniqueSlug } from '../../../testing/users';
import { projectFrames } from './workspace-audience';
import { workspaceFrameProjector } from './workspace-delivery';

let cloned: ClonedDatabase;
let db: Executor;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  db = cloned.db;
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

const HOUR_MS = 3_600_000;

/** What each kind of person is in the workspace the frame is of. */
const KINDS = [
  'owner',
  'admin',
  'member',
  'guest of projects',
  'guest of projects, for a while',
  'guest of chat and projects',
  'guest of chat',
  'guest whose time ran out',
  'guest whose time has not come',
  'account erased',
  'nobody here',
] as const;
type Kind = (typeof KINDS)[number];

const GUESTS: Partial<Record<Kind, readonly [string[], number, number | null]>> = {
  'guest of projects': [['projects'], -HOUR_MS, null],
  'guest of projects, for a while': [['projects'], -HOUR_MS, HOUR_MS],
  'guest of chat and projects': [['chat', 'projects'], -HOUR_MS, null],
  'guest of chat': [['chat'], -HOUR_MS, null],
  'guest whose time ran out': [['projects'], -HOUR_MS * 2, -HOUR_MS],
  'guest whose time has not come': [['projects'], HOUR_MS, null],
};

const noLifetime = (): never => {
  throw new Error('a workspace without a sign-in policy reads no session lifetime');
};

const aWorld = async (): Promise<{
  readonly workspaceId: string;
  readonly ids: ReadonlyMap<Kind, string>;
}> => {
  const ids = new Map<Kind, string>();
  for (const kind of KINDS) ids.set(kind, (await aSignedInUser(db, systemClock, 'soran')).userId);
  const { id: workspaceId } = await db
    .insertInto('workspaces')
    .values({ name: 'Sorulan', slug: aUniqueSlug('asked') })
    .returning('id')
    .executeTakeFirstOrThrow();
  const now = systemClock.now().getTime();
  for (const kind of KINDS) {
    if (kind === 'nobody here') continue;
    const guest = GUESTS[kind];
    await db
      .insertInto('workspace_members')
      .values({
        workspace_id: workspaceId,
        user_id: ids.get(kind) ?? '',
        role: kind === 'owner' || kind === 'admin' ? kind : 'member',
        ...(guest === undefined
          ? {}
          : {
              access_kind: 'guest',
              guest_modules: guest[0],
              guest_since: new Date(now + guest[1]),
              guest_expires_at: guest[2] === null ? null : new Date(now + guest[2]),
            }),
      })
      .execute();
  }
  await db
    .updateTable('users')
    .set({ deleted_at: systemClock.now() })
    .where('id', '=', ids.get('account erased') ?? '')
    .execute();
  return { workspaceId, ids };
};

const aFrame = (workspaceId: string, ts = 1): ServerFrame => ({
  event: 'PROJECT_CHANGED',
  data: { workspaceId, projectId: crypto.randomUUID(), what: 'fields' },
  ts,
});

/** Whether each kind of person is given the frame, asked all at once. */
const given = async (
  projector: WorkspaceFrameProjector,
  ids: ReadonlyMap<Kind, string>,
  frame: ServerFrame,
): Promise<Partial<Record<Kind, boolean>>> => {
  const answers = await Promise.all(
    KINDS.map(async (kind) => {
      const answer = await projector(
        { sessionId: crypto.randomUUID(), userId: ids.get(kind) ?? '' },
        [],
        frame,
        AbortSignal.timeout(10_000),
      );
      return [kind, 'frame' in answer && answer.frame === frame] as const;
    }),
  );
  return Object.fromEntries(answers);
};

describe('integration: who may have a project’s frame', () => {
  test('asked at once is who is given it person by person, while the workspace stands and after', async () => {
    const { workspaceId, ids } = await aWorld();
    const oneByOne = workspaceFrameProjector(db, systemClock, noLifetime);
    const atOnce = projectFrames(db, oneByOne);
    const standing = await given(atOnce, ids, aFrame(workspaceId));
    expect(standing).toEqual(await given(oneByOne, ids, aFrame(workspaceId)));
    expect(KINDS.filter((kind) => standing[kind] === true)).toEqual([
      'owner',
      'admin',
      'member',
      'guest of projects',
      'guest of projects, for a while',
      'guest of chat and projects',
      // As for every frame of a workspace: an erased account's sockets and membership are ended by the erasing itself.
      'account erased',
    ]);
    await db
      .updateTable('workspaces')
      .set({ deleted_at: systemClock.now() })
      .where('id', '=', workspaceId)
      .execute();
    const gone = await given(atOnce, ids, aFrame(workspaceId));
    expect(gone).toEqual(await given(oneByOne, ids, aFrame(workspaceId)));
    expect(Object.values(gone)).not.toContain(true);
  });

  test('who is asked session by session is asked together, and is given their own frame back', async () => {
    const seen: ServerFrame[] = [];
    const projector = projectFrames(db, (_identity, _channels, frame) => {
      seen.push(frame);
      return Promise.resolve({ frame });
    });
    const projectId = crypto.randomUUID();
    const workspaceId = crypto.randomUUID();
    const frames = [1, 2].map((ts): ServerFrame => ({
      event: 'PROJECT_CHANGED',
      data: { workspaceId, projectId, what: 'fields' },
      ts,
    }));
    const answers = await Promise.all(
      frames.map((frame) =>
        projector(
          {
            sessionId: crypto.randomUUID(),
            userId: crypto.randomUUID(),
            companyWorkspaceId: workspaceId,
          },
          [],
          frame,
          AbortSignal.timeout(10_000),
        ),
      ),
    );
    // One object is what the readings behind are shared by.
    expect(seen).toEqual([frames[0]!, frames[0]!]);
    expect(answers).toEqual(frames.map((frame) => ({ frame })));
  });
});
