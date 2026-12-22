/**
 * Fikirler's client against the paths, methods and bodies D-450 gives its endpoints. The answers are real shapes, so the
 * schema check of `http.ts` is exercised too: an endpoint wired to the wrong schema, or one that sends its filters elsewhere
 * than the query, fails here.
 */
import { describe, expect, test } from 'bun:test';
import type { ConvertedIdea, ConvertIdeaRequest, Idea, IdeaChange, IdeaNote } from '@purlay/types';
import { anIdea, aDecision } from '../../features/projects/testing/idea-world';
import { item, PROJECT_ID, recordOf } from '../../features/projects/testing/project-world';
import { ApiError } from '../errors';
import { createHttp } from '../http';
import { createIdeasApi } from './ideas';

const WORKSPACE = '0199155c-8100-7b7f-8c11-2a4d3f9e1b70';
const EVENT = '0199155c-8100-7b7f-8c11-2a4d3f9e1b72';

interface Call {
  readonly method: string;
  readonly url: string;
  readonly body: unknown;
}

const harness = (
  answer: unknown,
  status = 200,
): { api: ReturnType<typeof createIdeasApi>; calls: Call[] } => {
  const calls: Call[] = [];
  const fetchFn = ((url: string, init: RequestInit) => {
    calls.push({
      method: String(init.method),
      url,
      body: typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    });
    return Promise.resolve(
      status === 204
        ? new Response(null, { status })
        : new Response(JSON.stringify(answer), { status }),
    );
  }) as unknown as typeof fetch;
  return { api: createIdeasApi(createHttp(fetchFn)), calls };
};

const idea: Idea = anIdea({ title: 'Karanlık tema' });
const ideaUrl = `/api/workspaces/${WORKSPACE}/ideas/${idea.id}`;

describe('the ideas endpoints', () => {
  test('a list is read from the workspace’s path with its view, order and filters in the query, and decoded', async () => {
    const list = harness({ data: [idea], nextCursor: null });
    expect(
      await list.api.ideas(WORKSPACE, {
        view: 'awaiting',
        sort: 'votes',
        kind: 'bug',
        source: 'chat',
        limit: 50,
      }),
    ).toEqual({ data: [idea], nextCursor: null });
    expect(list.calls).toEqual([
      {
        method: 'GET',
        url: `/api/workspaces/${WORKSPACE}/ideas?view=awaiting&sort=votes&kind=bug&source=chat&limit=50`,
        body: undefined,
      },
    ]);
  });

  test('the idea a work item came from is asked by the item’s id, and is the page’s one idea or none', async () => {
    const found = harness({ data: [idea], nextCursor: null });
    expect(await found.api.ideaOfWorkItem(WORKSPACE, EVENT)).toEqual(idea);
    expect(found.calls).toEqual([
      {
        method: 'GET',
        url: `/api/workspaces/${WORKSPACE}/ideas?workItemId=${EVENT}`,
        body: undefined,
      },
    ]);
    expect(
      await harness({ data: [], nextCursor: null }).api.ideaOfWorkItem(WORKSPACE, EVENT),
    ).toBeNull();
  });

  test('one idea is read by its id or its key with its notes and history', async () => {
    const note: IdeaNote = {
      id: EVENT,
      ideaId: idea.id,
      authorId: null,
      body: 'Not',
      createdAt: '2026-12-19T09:00:00.000Z',
      editedAt: null,
    };
    const detail = harness({ idea, notes: [note], events: [] });
    expect(await detail.api.idea(WORKSPACE, 'F-59')).toEqual({ idea, notes: [note], events: [] });
    expect(detail.calls).toEqual([
      { method: 'GET', url: `/api/workspaces/${WORKSPACE}/ideas/F-59`, body: undefined },
    ]);
  });

  test('what the rail counts is read from the summary path', async () => {
    const summary = harness({ unseen: 3 });
    expect(await summary.api.ideaSummary(WORKSPACE)).toEqual({ unseen: 3 });
    expect(summary.calls).toEqual([
      { method: 'GET', url: `/api/workspaces/${WORKSPACE}/ideas/summary`, body: undefined },
    ]);
  });

  test('a capture is posted under the client’s own id and answers the idea it made', async () => {
    const request = {
      id: idea.id,
      title: idea.title,
      source: 'web',
      detail: { kind: 'idea' },
    } as const;
    const capture = harness(idea);
    expect(await capture.api.captureIdea(WORKSPACE, request)).toEqual(idea);
    expect(capture.calls).toEqual([
      { method: 'POST', url: `/api/workspaces/${WORKSPACE}/ideas`, body: request },
    ]);
  });

  test('a vote and a follow are put and taken back with DELETE, and opening an idea marks it seen', async () => {
    const sent = harness(null, 204);
    await sent.api.voteIdea(WORKSPACE, idea.id);
    await sent.api.unvoteIdea(WORKSPACE, idea.id);
    await sent.api.followIdea(WORKSPACE, idea.id);
    await sent.api.unfollowIdea(WORKSPACE, idea.id);
    await sent.api.markIdeaSeen(WORKSPACE, idea.id);
    expect(sent.calls).toEqual([
      { method: 'PUT', url: `${ideaUrl}/vote`, body: undefined },
      { method: 'DELETE', url: `${ideaUrl}/vote`, body: undefined },
      { method: 'PUT', url: `${ideaUrl}/follow`, body: undefined },
      { method: 'DELETE', url: `${ideaUrl}/follow`, body: undefined },
      { method: 'PUT', url: `${ideaUrl}/seen`, body: undefined },
    ]);
  });

  test('a note is posted under its own id and answers the note', async () => {
    const note: IdeaNote = {
      id: EVENT,
      ideaId: idea.id,
      authorId: null,
      body: 'Yarın bakalım',
      createdAt: '2026-12-19T09:00:00.000Z',
      editedAt: null,
    };
    const added = harness(note);
    expect(await added.api.addIdeaNote(WORKSPACE, idea.id, { id: EVENT, body: note.body })).toEqual(
      note,
    );
    expect(added.calls).toEqual([
      { method: 'POST', url: `${ideaUrl}/notes`, body: { id: EVENT, body: note.body } },
    ]);
  });

  test('a score is put whole and answers the idea', async () => {
    const scored = harness(idea);
    expect(
      await scored.api.scoreIdea(WORKSPACE, idea.id, { impact: 3, effort: 1, confidence: 2 }),
    ).toEqual(idea);
    expect(scored.calls).toEqual([
      {
        method: 'PUT',
        url: `${ideaUrl}/score`,
        body: { impact: 3, effort: 1, confidence: 2 },
      },
    ]);
  });

  test('a decision and a reconsider answer the idea with the event that wrote the change', async () => {
    const change: IdeaChange = {
      idea: { ...idea, state: { status: 'decided', decision: aDecision('no') } },
      eventId: EVENT,
    };
    const decided = harness(change);
    const request = { value: 'no', reason: 'Şimdilik değil', basedOn: null } as const;
    expect(await decided.api.decideIdea(WORKSPACE, idea.id, request)).toEqual(change);
    expect(await decided.api.reconsiderIdea(WORKSPACE, idea.id)).toEqual(change);
    expect(decided.calls).toEqual([
      { method: 'POST', url: `${ideaUrl}/decision`, body: request },
      { method: 'POST', url: `${ideaUrl}/reconsider`, body: undefined },
    ]);
  });

  test('an Undo names the event it takes back', async () => {
    const undone = harness(idea);
    expect(await undone.api.undoIdea(WORKSPACE, idea.id, EVENT)).toEqual(idea);
    expect(undone.calls).toEqual([
      { method: 'POST', url: `${ideaUrl}/undo`, body: { eventId: EVENT } },
    ]);
  });

  test('a convert is posted under its own id with its shape and sub-items, and its work decoded', async () => {
    const work = recordOf(item(41, { title: idea.title }));
    const converted: ConvertedIdea = {
      idea: {
        ...idea,
        works: [{ itemId: work.id, state: 'open', started: false, finishedAt: null }],
      },
      eventId: EVENT,
      items: [work],
    };
    const made = harness(converted, 201);
    const request: ConvertIdeaRequest = {
      id: EVENT,
      projectId: PROJECT_ID,
      shape: 'epic',
      children: [{ title: 'Şema' }],
    };
    expect(await made.api.convertIdea(WORKSPACE, idea.id, request)).toEqual(converted);
    expect(made.calls).toEqual([{ method: 'POST', url: `${ideaUrl}/convert`, body: request }]);
  });

  test('the idea a chat message became is read by the message, and none is null (D-460)', async () => {
    const message = '0199155c-8100-7b7f-8c11-2a4d3f9e1b73';
    const found = harness({ data: [idea], nextCursor: null });
    expect(await found.api.ideaOfMessage(WORKSPACE, message)).toEqual(idea);
    expect(found.calls).toEqual([
      {
        method: 'GET',
        url: `/api/workspaces/${WORKSPACE}/ideas?messageId=${message}`,
        body: undefined,
      },
    ]);
    const none = harness({ data: [], nextCursor: null });
    expect(await none.api.ideaOfMessage(WORKSPACE, message)).toBeNull();
  });

  test('a chat message becomes an idea through chat’s door, with its id and title (D-460)', async () => {
    const message = '0199155c-8100-7b7f-8c11-2a4d3f9e1b73';
    const made = harness(idea, 201);
    const request = { id: idea.id, title: 'Karanlık tema' };
    expect(await made.api.ideaFromMessage(message, request)).toEqual(idea);
    expect(made.calls).toEqual([
      { method: 'POST', url: `/api/messages/${message}/idea`, body: request },
    ]);
  });

  test('an idea is changed by PATCH and taken away by DELETE at its own path', async () => {
    const changed = harness(idea);
    const request = { title: 'Karanlık tema' };
    expect(await changed.api.updateIdea(WORKSPACE, idea.id, request)).toEqual(idea);
    expect(changed.calls).toEqual([{ method: 'PATCH', url: ideaUrl, body: request }]);
    const gone = harness(null, 204);
    await gone.api.deleteIdea(WORKSPACE, idea.id);
    expect(gone.calls).toEqual([{ method: 'DELETE', url: ideaUrl, body: undefined }]);
  });

  test('an answer of another shape is refused, and a refusal of the server is an ApiError with its code', async () => {
    const odd = await harness({ data: [{ id: 'not-an-id' }], nextCursor: null })
      .api.ideas(WORKSPACE, { view: 'awaiting' })
      .then(
        () => 'taken',
        () => 'refused',
      );
    expect(odd).toBe('refused');
    const refused = harness(
      { error: { code: 'IDEA_DECIDERS_ONLY', message: 'no', details: {} } },
      403,
    );
    const failure = await refused.api
      .decideIdea(WORKSPACE, idea.id, { value: 'do', basedOn: null })
      .then(
        () => undefined,
        (error: unknown) => error,
      );
    expect(failure).toBeInstanceOf(ApiError);
    expect((failure as ApiError).code).toBe('IDEA_DECIDERS_ONLY');
    expect((failure as ApiError).status).toBe(403);
  });
});
