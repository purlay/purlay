/**
 * The search looks through the newest messages of the channels the caller can see and leaves out of them what the caller may not
 * read after (#2242). So what it answers must not depend on how many it left out: here every page is compared with a plain model
 * of the rules, worked out in this file from the rows and not by any of the product's own statements, over messages drawn at
 * random, three to five times as many as the search looks through first.
 *
 * On a cloned database, so the world is built once and thrown away.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  sql,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  type ClonedDatabase,
  type Executor,
} from '@purlay/db';
import type { SearchQuery } from '@purlay/types';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { analyzed } from '../../../testing/planner-statistics';
import { aUniqueSlug, aUserRow } from '../../../testing/users';
import { visibleChannelIds } from '../channels/guard';
import { searchIn } from './search';

const MESSAGES = 24_000;
const CHANNELS = 60;
/** The first of them are public and hold two messages in three. */
const PUBLIC_CHANNELS = 6;
const BEGAN_AT = Date.parse('2026-06-01T00:00:00.000Z');
/** The moment of the message `part` of the way from the oldest to the newest. */
const momentAt = (part: number): Date => new Date(BEGAN_AT + Math.round(MESSAGES * part) * 1000);

interface Row {
  readonly id: string;
  readonly channel: string;
  readonly author: string | null;
  readonly at: Date;
  readonly content: string;
  readonly note: string;
  readonly answer: string | null;
  readonly parent: string | null;
  readonly replies: number;
  readonly question: boolean;
  readonly resolved: boolean;
  readonly deleted: boolean;
}

interface Reader {
  readonly userId: string;
  /** From when they may read each channel they see. */
  readonly readsFrom: ReadonlyMap<string, Date>;
  readonly blocks: ReadonlySet<string>;
  readonly hid: ReadonlySet<string>;
}

let cloned: ClonedDatabase;
let workspaceId: string;
let channels: readonly string[];
let newestFirst: readonly Row[];
let byId: ReadonlyMap<string, Row>;
let author: string;
const readers: Record<string, Reader> = {};

const readerCalled = (name: string): Reader => {
  const reader = readers[name];
  if (reader === undefined) throw new Error(`no reader ${name}`);
  return reader;
};

const channelAt = (index: number): string => {
  const id = channels[index];
  if (id === undefined) throw new Error(`no channel ${String(index)}`);
  return id;
};

const theMessages = async (db: Executor, authors: readonly string[]): Promise<void> => {
  // The hash decides everything, so the world is the same on every run. The first author writes six in ten messages.
  await sql`
    with drawn as (
      select n, md5('search window ' || n) as hash, ${new Date(BEGAN_AT)}::timestamptz + n * interval '1 second' as at
      from generate_series(1, ${sql.lit(MESSAGES)}) as n
    ), dice as (
      select *, get_byte(decode(hash, 'hex'), 0) as place, get_byte(decode(hash, 'hex'), 1) as who,
             get_byte(decode(hash, 'hex'), 2) as fate, get_byte(decode(hash, 'hex'), 3) as thread
      from drawn
    )
    insert into messages (id, workspace_id, channel_id, sender_id, content, created_at, edited_at, deleted_at,
                          decision_note, is_question, thread_reply_count, resolved_at, resolved_by)
    select (lpad(to_hex((extract(epoch from at) * 1000)::bigint), 12, '0') || '7' || substr(hash, 1, 3) || '8'
              || substr(hash, 4, 15))::uuid,
           ${workspaceId},
           (${channels}::uuid[])[case when place < 170 then 1 + place % ${sql.lit(PUBLIC_CHANNELS)}
             else 1 + ${sql.lit(PUBLIC_CHANNELS)} + (n * 7) % ${sql.lit(CHANNELS - PUBLIC_CHANNELS)} end],
           (${authors}::uuid[])[case when who < 154 then 1 else 2 + who % ${sql.lit(authors.length - 1)} end],
           concat_ws(' ', 'Mesaj ' || n, case when n % 3 = 0 then 'Toplantı' end, case when n % 101 = 0 then 'bütçe' end,
                     case when n % 2503 = 0 then 'nadirkelime' end, case when n < 4000 and n % 20 = 0 then 'ESKİDEN' end),
           at,
           case when fate between 10 and 20 then at + interval '1 minute' end,
           case when fate < 10 then at + interval '1 hour' end,
           case when n % 997 = 0 then 'nadirkelime diye karar verildi' else '' end,
           thread < 20, case when thread < 30 then 1 else 0 end,
           case when thread < 10 then at + interval '1 day' end,
           case when thread < 10 then (${authors}::uuid[])[1] end
    from dice order by at`.execute(db);
  // Every fortieth message answers the nearest thread before it in its channel, and some of those answers were accepted.
  await sql`
    update messages set parent_id = thread.id, is_question = false, decision_note = '', thread_reply_count = 0,
                        resolved_at = null, resolved_by = null
    from messages as reply
    cross join lateral (
      select id from messages as root
      where root.channel_id = reply.channel_id and root.id < reply.id and root.thread_reply_count > 0
      order by root.id desc limit 1
    ) as thread
    where messages.id = reply.id and reply.thread_reply_count = 0 and extract(epoch from reply.created_at)::bigint % 40 = 0`.execute(
    db,
  );
  await sql`
    update messages set accepted_answer_id = (select id from messages as reply where reply.parent_id = messages.id order by id limit 1)
    where is_question`.execute(db);
};

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  const { db } = cloned;
  const people: Record<string, string> = {};
  for (const name of ['owner', 'few', 'guest', 'blocker', 'busy', 'second', 'third'])
    people[name] = (await aUserRow(db, name)).userId;
  const person = (name: string): string => people[name] ?? '';
  author = person('second');
  ({ id: workspaceId } = await db
    .insertInto('workspaces')
    .values({ name: 'Pencere', slug: aUniqueSlug('window') })
    .returning('id')
    .executeTakeFirstOrThrow());
  await db
    .insertInto('workspace_members')
    .values(
      Object.entries(people).map(([name, user_id]) => ({
        workspace_id: workspaceId,
        user_id,
        role: name === 'owner' ? ('owner' as const) : ('member' as const),
      })),
    )
    .execute();
  channels = (
    await db
      .insertInto('channels')
      .values(
        Array.from({ length: CHANNELS }, (_, index) => ({
          workspace_id: workspaceId,
          name: `kanal-${String(index)}`,
          type: index < PUBLIC_CHANNELS ? ('public' as const) : ('private' as const),
        })),
      )
      .returning('id')
      .execute()
  ).map((channel) => channel.id);
  await theMessages(db, [person('busy'), person('second'), person('third'), person('owner')]);

  const joined = async (name: string, at: ReadonlyMap<string, Date>): Promise<void> => {
    await db
      .insertInto('channel_members')
      .values(
        [...at].map(([channel_id, joined_at]) => ({
          channel_id,
          user_id: person(name),
          joined_at,
        })),
      )
      .execute();
  };
  const always = new Date(0);
  const since = (indexes: readonly number[], at = always): [string, Date][] =>
    indexes.map((index) => [channelAt(index), at]);
  const everyPublic = since(Array.from({ length: PUBLIC_CHANNELS }, (_, index) => index));
  const all = new Map(since(Array.from({ length: CHANNELS }, (_, index) => index)));
  await joined('owner', all);
  await joined('blocker', all);
  // In two private channels of fifty-four, beside the public ones.
  const few = since([PUBLIC_CHANNELS + 3, CHANNELS - 1]);
  await joined('few', new Map(few));
  // Let into two of their channels late: most of what is newest there is not theirs to read, and older words elsewhere are.
  const guestSince = momentAt(0.05);
  const lately = momentAt(0.97);
  const guest = new Map([
    ...since([0], guestSince),
    ...since([1, 2], lately),
    ...since([PUBLIC_CHANNELS + 1], guestSince),
  ]);
  await joined('guest', guest);
  await db
    .updateTable('workspace_members')
    .set({ access_kind: 'guest', guest_since: guestSince, guest_modules: ['chat'] })
    .where('workspace_id', '=', workspaceId)
    .where('user_id', '=', person('guest'))
    .execute();
  await db
    .insertInto('person_blocks')
    .values({ user_id: person('blocker'), blocked_user_id: person('busy') })
    .execute();
  await sql`
    insert into hidden_messages (user_id, message_id, channel_id, workspace_id)
    select ${person('owner')}, id, channel_id, workspace_id from messages
    where extract(epoch from created_at)::bigint % 7 = 0`.execute(db);

  const { rows } = await sql<Row>`
    select messages.id, messages.channel_id as channel, messages.sender_id as author, messages.created_at as at, messages.content,
           messages.decision_note as note, messages.accepted_answer_id as answer, messages.parent_id as parent,
           messages.thread_reply_count as replies, messages.is_question as question,
           messages.resolved_at is not null as resolved, messages.deleted_at is not null as deleted
    from messages where messages.workspace_id = ${workspaceId}`.execute(db);
  newestFirst = rows.toSorted((a, b) => (a.id < b.id ? 1 : -1));
  byId = new Map(rows.map((row) => [row.id, row]));
  const hid = new Set(
    (
      await db
        .selectFrom('hidden_messages')
        .select('message_id')
        .where('workspace_id', '=', workspaceId)
        .execute()
    ).map((row) => row.message_id),
  );
  const nobody = new Set<string>();
  readers['the owner, who hid some'] = {
    userId: person('owner'),
    readsFrom: all,
    blocks: nobody,
    hid,
  };
  readers['a member of few channels'] = {
    userId: person('few'),
    readsFrom: new Map([...everyPublic, ...few]),
    blocks: nobody,
    hid: nobody,
  };
  readers['a guest let into some channels late'] = {
    userId: person('guest'),
    readsFrom: guest,
    blocks: nobody,
    hid: nobody,
  };
  readers['somebody who blocks the busiest author'] = {
    userId: person('blocker'),
    readsFrom: all,
    blocks: new Set([person('busy')]),
    hid: nobody,
  };
  await analyzed(db, ['messages', 'channels', 'channel_members', 'workspace_members']);
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

/** The words of this world have no letter but İ and ı that a plain lower case would leave apart. */
const folded = (text: string): string => text.replace(/[İıI]/gu, 'i').toLowerCase();

const mayRead = (reader: Reader, row: Row): boolean => {
  const from = reader.readsFrom.get(row.channel);
  return (
    from !== undefined &&
    row.at >= from &&
    !row.deleted &&
    !reader.hid.has(row.id) &&
    (row.author === null || !reader.blocks.has(row.author))
  );
};

/** Every id the rules give `reader` for `query`, newest first, with no page cut. */
const expected = (reader: Reader, query: SearchQuery): string[] => {
  const words = folded(query.q);
  const has = (text: string): boolean => folded(text).includes(words);
  const asked = (row: Row): boolean => {
    const thread = row.parent === null ? row : (byId.get(row.parent) ?? row);
    const resolved = thread.resolved || row.resolved;
    if (query.channelId !== undefined && row.channel !== query.channelId) return false;
    if (query.senderId !== undefined && row.author !== query.senderId) return false;
    if (query.since !== undefined && row.at < new Date(query.since)) return false;
    if (query.until !== undefined && row.at >= new Date(query.until)) return false;
    if (query.status === 'resolved') return resolved;
    if (query.status === 'open') return !resolved && (thread.question || thread.replies > 0);
    return true;
  };
  return newestFirst
    .filter((row) => {
      if (!asked(row) || !mayRead(reader, row)) return false;
      const answer = row.answer === null ? undefined : byId.get(row.answer);
      return (
        has(row.content) ||
        has(row.note) ||
        (answer !== undefined && mayRead(reader, answer) && has(answer.content))
      );
    })
    .map((row) => row.id);
};

const WALKED_PAGES = 6;

/** Pages from the newest on, and from places all over the list, each as the model cuts it. Gives how many there were to find. */
const samePages = async (reader: Reader, query: SearchQuery, limit: number): Promise<number> => {
  const { db } = cloned;
  const context = await requireWorkspaceMembership(db, reader.userId, workspaceId);
  const visible = await visibleChannelIds(db, context);
  const all = expected(reader, query);
  const starts = Array.from({ length: WALKED_PAGES }, (_, page) => page * limit);
  for (const part of [0.25, 0.5, 0.75, 0.95]) starts.push(Math.floor(all.length * part));
  starts.push(Math.max(0, all.length - limit), all.length);
  for (const start of new Set(starts.filter((each) => each <= all.length))) {
    const before = all[start - 1];
    const page = await searchIn(db, context, visible, {
      ...query,
      limit,
      ...(before === undefined ? {} : { before }),
    });
    const wanted = all.slice(start, start + limit);
    expect({
      from: start,
      ids: page.data.map((message) => message.id),
      nextCursor: page.nextCursor,
    }).toEqual({
      from: start,
      ids: wanted,
      nextCursor: start + limit < all.length ? (wanted.at(-1) ?? null) : null,
    });
  }
  return all.length;
};

/** What the search looks through first (`NEWEST_LOOKED_THROUGH`). */
const LOOKED_THROUGH = 5000;

describe('integration: what the caller may not read never ends a search', () => {
  test('of the newest a guest and a person who blocks somebody may not read many, and may read older ones', () => {
    for (const name of [
      'a guest let into some channels late',
      'somebody who blocks the busiest author',
    ]) {
      const reader = readerCalled(name);
      const there = newestFirst.filter((row) => reader.readsFrom.has(row.channel) && !row.deleted);
      const readable = (rows: readonly Row[]): number =>
        rows.filter((row) => mayRead(reader, row)).length;
      expect(readable(there.slice(0, LOOKED_THROUGH))).toBeLessThan(LOOKED_THROUGH / 2);
      expect(readable(there.slice(LOOKED_THROUGH))).toBeGreaterThan(500);
    }
  });

  describe.each([
    'the owner, who hid some',
    'a member of few channels',
    'a guest let into some channels late',
    'somebody who blocks the busiest author',
  ])('%s', (name) => {
    test.each<[string, () => SearchQuery]>([
      ['a common word', (): SearchQuery => ({ q: 'toplantı' })],
      ['a word now and then', (): SearchQuery => ({ q: 'bütçe' })],
      ['a rare word, in words, notes and answers', (): SearchQuery => ({ q: 'nadirkelime' })],
      ['a word only old messages hold', (): SearchQuery => ({ q: 'eskiden' })],
      ['in one channel', (): SearchQuery => ({ q: 'toplantı', channelId: channelAt(0) })],
      ['by one author', (): SearchQuery => ({ q: 'toplantı', senderId: author })],
      [
        'between two moments',
        (): SearchQuery => ({
          q: 'toplantı',
          since: momentAt(0.15).toISOString(),
          until: momentAt(0.6).toISOString(),
        }),
      ],
      ['in open threads', (): SearchQuery => ({ q: 'toplantı', status: 'open' })],
      ['in resolved threads', (): SearchQuery => ({ q: 'toplantı', status: 'resolved' })],
    ])('%s: the pages the rules give', async (_, query) => {
      expect(await samePages(readerCalled(name), query(), 20)).toBeGreaterThan(0);
    });

    test('a word nobody wrote: nothing', async () => {
      expect(await samePages(readerCalled(name), { q: 'zzqx' }, 20)).toBe(0);
    });
  });
});
