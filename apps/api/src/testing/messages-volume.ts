/**
 * Chat at volume: a workspace of so many messages beside others as large (its `neighbours`), made by SQL in one statement, never
 * through sends, as `projects-volume.ts` makes projects. The neighbours' messages are written between the workspace's own, as
 * they arrive on a server many workspaces share, so a plan that reads other tenants' rows reads them here too: a world of one
 * tenant hides it.
 *
 * Nothing here is what a send does beside the message: no counters, no notifications. The words are Turkish and English, with
 * dotted and dotless letters, and a search for a word that is not among them and is no `term` matches nothing.
 */
import { sql, type Executor } from '@purlay/db';
import { analyzed } from './planner-statistics';
import { aUniqueSlug, aUserRow } from './users';

/** A word written into some of every tenant's messages, beside the ones all of them are made of. */
interface PlantedTerm {
  readonly word: string;
  /** Every how many messages, counted from the oldest. */
  readonly every: number;
  /** Among only this many of the oldest; all of them when absent. */
  readonly amongOldest?: number;
}

export interface MessagesWorldShape {
  /** How many messages each tenant has. */
  readonly messages: number;
  /** How many other tenants of the same size share the table. */
  readonly neighbours?: number;
  /** How many public channels each tenant's messages are spread over. */
  readonly channels?: number;
  readonly terms?: readonly PlantedTerm[];
  /** Every how many messages one is an open question, counted from the oldest; none when absent. */
  readonly questionEvery?: number;
}

export interface MessagesWorld {
  readonly workspaceId: string;
  /** The workspace's owner, a member of its channels and the sender of every message. */
  readonly ownerId: string;
}

/** The oldest message's moment; each one after it is a second younger, whichever tenant's. */
const VOLUME_BEGAN_AT = '2026-06-01T00:00:00Z';

const WORDS = [
  'toplantı',
  'yarın',
  'İstanbul',
  'müşteri',
  'review',
  'deploy',
  'ışık',
  'rapor',
  'release',
  'tamam',
  'görüşme',
  'meeting',
  'Iğdır',
  'bütçe',
  'please',
  'sözleşme',
];

const aTenant = async (executor: Executor, channels: number): Promise<MessagesWorld> => {
  const { userId: ownerId } = await aUserRow(executor, 'volume');
  const { id: workspaceId } = await executor
    .insertInto('workspaces')
    .values({ name: 'Hacim', slug: aUniqueSlug('volume') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await executor
    .insertInto('workspace_members')
    .values({ workspace_id: workspaceId, user_id: ownerId, role: 'owner' })
    .execute();
  const made = await executor
    .insertInto('channels')
    .values(
      Array.from({ length: channels }, (_, index) => ({
        workspace_id: workspaceId,
        name: `kanal-${String(index + 1)}`,
        type: 'public' as const,
      })),
    )
    .returning('id')
    .execute();
  await executor
    .insertInto('channel_members')
    .values(made.map((channel) => ({ channel_id: channel.id, user_id: ownerId })))
    .execute();
  return { workspaceId, ownerId };
};

/** The workspace of `shape`, its neighbours beside it, and the table as vacuum and analyze would leave it. */
export const aMessagesWorld = async (
  executor: Executor,
  { messages, neighbours = 1, channels = 1, terms = [], questionEvery }: MessagesWorldShape,
): Promise<MessagesWorld> => {
  const world = await aTenant(executor, channels);
  const tenants = [world];
  for (let index = 0; index < neighbours; index += 1)
    tenants.push(await aTenant(executor, channels));
  // Written into the index one message at a time, the words take a third of the build; made once after, under a twentieth. The rows
  // are made here and are right, so no foreign key is looked up for them, and no trigger runs for a message nobody sent.
  await executor.transaction().execute(async (seed) => {
    await sql`set local session_replication_role = replica`.execute(seed);
    const {
      rows: [index],
    } = await sql<{ definition: string }>`
      select pg_get_indexdef('idx_messages_search_folded'::regclass) as definition`.execute(seed);
    if (index === undefined) throw new Error("no index of the messages' words");
    await sql`drop index idx_messages_search_folded`.execute(seed);
    await sql`
    with tenants as (
      select workspace_id, owner_id, place,
             (select array_agg(id order by name) from channels where channels.workspace_id = given.workspace_id) as channel_ids
      from unnest(${tenants.map((tenant) => tenant.workspaceId)}::uuid[],
                  ${tenants.map((tenant) => tenant.ownerId)}::uuid[]) with ordinality as given (workspace_id, owner_id, place)
    ), terms as (
      select * from unnest(${terms.map((term) => term.word)}::text[], ${terms.map((term) => term.every)}::int[],
                           ${terms.map((term) => term.amongOldest ?? messages)}::int[]) as term (word, every, among_oldest)
    ), rows as (
      select tenants.*, n, md5(workspace_id::text || n) as hash,
             timestamptz '${sql.raw(VOLUME_BEGAN_AT)}'
               + ((n - 1) * ${sql.lit(tenants.length)} + place) * interval '1 second' as at
      from generate_series(1, ${sql.lit(messages)}) as n cross join tenants
    )
    insert into messages (id, workspace_id, channel_id, sender_id, content, is_question, created_at)
    -- A version 7 id made of the row's own moment, so the order of the ids is the order the messages were written in.
    select (lpad(to_hex((extract(epoch from at) * 1000)::bigint), 12, '0') || '7' || substr(hash, 1, 3) || '8'
              || substr(hash, 4, 15))::uuid,
           workspace_id, channel_ids[1 + n % cardinality(channel_ids)], owner_id,
           concat_ws(' ', '#' || n,
                     (select string_agg((${WORDS}::text[])[1 + get_byte(decode(hash, 'hex'), k) % ${sql.lit(WORDS.length)}], ' ')
                      from generate_series(0, 9) as k),
                     (select string_agg(word, ' ') from terms where n % every = 0 and n <= among_oldest)),
           coalesce(n % ${questionEvery ?? null}::int = 0, false),
           at
    from rows order by at`.execute(seed);
    await sql.raw(index.definition).execute(seed);
  });
  await analyzed(executor, ['messages']);
  return world;
};
