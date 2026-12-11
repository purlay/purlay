/**
 * The one request behind every chip on the screen (D-391): what is asked in one turn is asked together, each id once, at
 * most a resolve's worth at a time, and an id the answer leaves out is one the reader may not see.
 */
import { describe, expect, test } from 'bun:test';
import { ITEM_REFERENCES_RESOLVE_MAX, type ReferencedItem } from '@purlay/types';
import { referenceBatch } from './reference-batch';

const WORKSPACE = '00000000-0000-4000-8000-0000000000a1';
const OTHER = '00000000-0000-4000-8000-0000000000a2';
const idOf = (n: number): string => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

const anItem = (id: string): ReferencedItem => ({
  id,
  key: 'WEB-12',
  title: 'Fix login',
  state: 'open',
  statusName: 'In progress',
  statusTone: 'blue',
  statusGlyph: 'half',
  assigneeId: null,
  dueOn: null,
  projectId: null,
  projectName: null,
  archived: false,
});

/** A resolve that answers every id it is asked but those named absent, and records each ask. */
interface Server {
  readonly asked: { workspaceId: string; ids: readonly string[] }[];
  readonly resolve: (workspaceId: string, ids: readonly string[]) => Promise<ReferencedItem[]>;
}

const aServer = (absent: ReadonlySet<string> = new Set()): Server => {
  const asked: { workspaceId: string; ids: readonly string[] }[] = [];
  const resolve = (workspaceId: string, ids: readonly string[]): Promise<ReferencedItem[]> => {
    asked.push({ workspaceId, ids });
    return Promise.resolve(ids.filter((id) => !absent.has(id)).map(anItem));
  };
  return { asked, resolve };
};

/** One turn of the event loop: the batch's flush runs after what was asked in this one. */
const nextTurn = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

describe('a reference batch', () => {
  test('what is asked in one turn is one request, each id once, in the order first asked', async () => {
    const server = aServer();
    const batch = referenceBatch(server.resolve);
    const answers = Promise.all([
      batch.load(WORKSPACE, idOf(1)),
      batch.load(WORKSPACE, idOf(2)),
      batch.load(WORKSPACE, idOf(1)),
    ]);
    const [first, second, again] = await answers;
    expect(server.asked).toEqual([{ workspaceId: WORKSPACE, ids: [idOf(1), idOf(2)] }]);
    expect(first?.id).toBe(idOf(1));
    expect(second?.id).toBe(idOf(2));
    expect(again).toEqual(first);
  });

  test('an id the answer leaves out is null: deleted, of another workspace or not the reader’s are one answer', async () => {
    const server = aServer(new Set([idOf(2)]));
    const batch = referenceBatch(server.resolve);
    const [seen, absent] = await Promise.all([
      batch.load(WORKSPACE, idOf(1)),
      batch.load(WORKSPACE, idOf(2)),
    ]);
    expect(seen?.id).toBe(idOf(1));
    expect(absent).toBeNull();
  });

  test('past a resolve’s worth the ids are split into requests of at most that many, none dropped', async () => {
    const server = aServer();
    const batch = referenceBatch(server.resolve);
    const count = ITEM_REFERENCES_RESOLVE_MAX + 50;
    const answers = await Promise.all(
      Array.from({ length: count }, (_, n) => batch.load(WORKSPACE, idOf(n + 1))),
    );
    expect(server.asked.map((ask) => ask.ids.length)).toEqual([ITEM_REFERENCES_RESOLVE_MAX, 50]);
    expect(answers.every((item, n) => item?.id === idOf(n + 1))).toBe(true);
  });

  test('each workspace is its own request', async () => {
    const server = aServer();
    const batch = referenceBatch(server.resolve);
    await Promise.all([batch.load(WORKSPACE, idOf(1)), batch.load(OTHER, idOf(2))]);
    expect(server.asked).toEqual([
      { workspaceId: WORKSPACE, ids: [idOf(1)] },
      { workspaceId: OTHER, ids: [idOf(2)] },
    ]);
  });

  test('what is asked in a later turn is a request of its own', async () => {
    const server = aServer();
    const batch = referenceBatch(server.resolve);
    await batch.load(WORKSPACE, idOf(1));
    await nextTurn();
    await batch.load(WORKSPACE, idOf(2));
    expect(server.asked.map((ask) => ask.ids)).toEqual([[idOf(1)], [idOf(2)]]);
  });

  test('a failed request fails every id it asked, and the next ask asks again', async () => {
    const failure = new Error('offline');
    let fail = true;
    const asked: (readonly string[])[] = [];
    const batch = referenceBatch((_workspaceId, ids) => {
      asked.push(ids);
      return fail ? Promise.reject(failure) : Promise.resolve(ids.map(anItem));
    });
    const results = await Promise.allSettled([
      batch.load(WORKSPACE, idOf(1)),
      batch.load(WORKSPACE, idOf(2)),
    ]);
    expect(results.map((result) => result.status)).toEqual(['rejected', 'rejected']);
    fail = false;
    expect((await batch.load(WORKSPACE, idOf(1)))?.id).toBe(idOf(1));
    expect(asked).toEqual([[idOf(1), idOf(2)], [idOf(1)]]);
  });
});
