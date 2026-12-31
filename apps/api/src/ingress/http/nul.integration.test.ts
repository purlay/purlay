/**
 * PostgreSQL's text holds no NUL, so a request that brings one is refused at the door as any other that does not match its
 * contract (#2768): here through the routes whose own schema says nothing of it, a body and a query alike, of the core and of
 * both modules. The rule itself is tested without a server beside `validated`.
 *
 * @needs-modules chat, projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback } from '@purlay/db';
import { SESSION_COOKIE } from '../../platform/cookies';
import { systemClock } from '../../platform/clock';
import { testDependencies } from '../../testing/doubles';
import { aRoom } from '../../testing/rooms';
import { aSession } from '../../testing/signed-in';
import { createApp } from './app';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const ORIGIN = 'https://purlay.test';
const NUL = '\u0000';

interface Place {
  readonly workspaceId: string;
  readonly channelId: string;
  readonly otherId: string;
}

const SEARCHES: Readonly<Record<string, (place: Place) => string>> = {
  'the guests of a workspace': ({ workspaceId }) => `/api/workspaces/${workspaceId}/guests`,
  'the recipients of an invitation': ({ workspaceId }) =>
    `/api/workspaces/${workspaceId}/invitation-recipients`,
  'the items offered as a reference': ({ workspaceId }) =>
    `/api/workspaces/${workspaceId}/work-item-reference-candidates`,
  'the users of the server': () => '/api/server/users',
  'the accounts of the server': () => '/api/server/accounts',
};

const WORDS: Readonly<Record<string, (place: Place) => readonly [string, string, object]>> = {
  'the note of a report': ({ workspaceId, otherId }) => [
    `/api/workspaces/${workspaceId}/members/${otherId}/report`,
    'note',
    { reason: 'spam', note: `bir${NUL}iki` },
  ],
  'the title of a bookmark': ({ channelId }) => [
    `/api/channels/${channelId}/bookmarks`,
    'title',
    { url: 'https://example.com/', title: `bir${NUL}iki` },
  ],
};

/** What a person who may ask for all of these is answered, each in a transaction of its own: a failed statement ends it. */
const answered = async (
  asked: (place: Place) => readonly [path: string, body?: object],
): Promise<{ status: number; fields: unknown }> => {
  let said: { status: number; fields: unknown } | undefined;
  await withRollback(async (db) => {
    const room = await aRoom(db, ['ayse', 'bora']);
    const [ayse, bora] = [room.members['ayse'], room.members['bora']];
    if (ayse === undefined || bora === undefined) throw new Error('two people');
    await db
      .updateTable('users')
      .set({ is_server_admin: true })
      .where('id', '=', ayse.userId)
      .execute();
    const { token } = await aSession(db, systemClock, ayse.userId, 30);
    const [path, body] = asked({ ...room, otherId: bora.userId });
    const response = await createApp(testDependencies({ database: db })).handle(
      new Request(`${ORIGIN}${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          cookie: `${SESSION_COOKIE}=${token}`,
          origin: ORIGIN,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    const answer = (await response.json()) as { error?: { details?: { fields?: unknown } } };
    said = { status: response.status, fields: answer.error?.details?.fields };
  });
  if (said === undefined) throw new Error('nothing was answered');
  return said;
};

describe('integration: a text with a NUL in it is refused at the door', () => {
  test('the workspace of an inbox, which is asked of the guard before the query is judged, is not found', async () => {
    expect((await answered(() => ['/api/notifications?workspaceId=bir%00iki'])).status).toBe(404);
  });

  test.each(Object.entries(SEARCHES))('the search of %s', async (_what, path) => {
    // The same without it is answered, so it is the NUL that is refused.
    expect((await answered((place) => [`${path(place)}?q=bir`])).status).toBe(200);
    expect(await answered((place) => [`${path(place)}?q=bir%00iki`])).toEqual({
      status: 400,
      fields: { q: expect.stringContaining('NUL') as unknown },
    });
  });

  test.each(Object.entries(WORDS))('%s', async (_what, asked) => {
    let field = '';
    const refused = await answered((place) => {
      const [path, named, body] = asked(place);
      field = named;
      return [path, body];
    });
    expect(refused).toEqual({
      status: 400,
      fields: { [field]: expect.stringContaining('NUL') as unknown },
    });
  });
});
