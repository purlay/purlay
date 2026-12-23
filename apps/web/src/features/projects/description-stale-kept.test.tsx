/**
 * A description refused as stale each time it is sent, though nobody touched the description: the text the person wrote is kept
 * for the item's next opening, and they are told (#2490). The server here refuses as the API does, for as long as a test says.
 */
import { afterAll, afterEach, describe, expect, mock, test } from 'bun:test';
import { fireEvent, waitFor, within } from '@testing-library/react';
import type { MeResponse, WorkItem } from '@purlay/types';
import { Outlet } from '../../app/outlet';
import type { Api } from '../../data/api';
import { ApiError } from '../../data/errors';
import { installDom } from '../../testing/dom';
import { aSession, aSignedInApi } from '../../testing/fixtures';
import { PlainRichSurface } from '../../testing/plain-rich-surface';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import { Toaster } from '../../ui/toast';
import {
  ITEMS,
  PROJECT,
  PROJECT_ID,
  id,
  leave,
  must,
  recordOf,
  settle,
  tallViewports,
} from './testing/project-world';
import { forgetUnsavedDescriptions } from './unsaved-descriptions';

installDom();
tallViewports();

const realEditor = await import('../content/editing/rich-editor');
await mock.module('../content/editing/rich-editor', () => ({
  ...realEditor,
  RichEditor: PlainRichSurface,
}));
afterAll(async () => {
  await mock.module('../content/editing/rich-editor', () => realEditor);
});

afterEach(forgetUnsavedDescriptions);

const STORED = 'eski';
const MINE = ' İğneli ışık, çöğüş şart';
const KEPT = /Your text is kept/;
const THEIRS = 'onların sözü';

const session = (): MeResponse => ({ ...aSession(), modules: ['chat', 'projects'] });

/** What the server does with a write: takes it, refuses it as stale (the item having moved on), or leaves it unanswered. */
type Mood = 'takes' | 'stale' | 'silent';

/** The project's items as a server holds them, one mood for every write; whoever wrote, no write is over an unseen one. */
const aServer = (): {
  readonly api: Api;
  mood: Mood;
  /** Whether an item can be read. */
  readable: boolean;
  /** Told of each write as it comes. */
  onWrite: () => void;
  /** The descriptions sent, in order. */
  readonly sent: string[];
  readonly bodyOf: (itemId: string) => string;
  readonly theirs: (itemId: string, body: string) => void;
  /** Answers the writes left unanswered, in the mood of now. */
  readonly answer: () => Promise<void>;
} => {
  const items = new Map<string, WorkItem>(
    ITEMS.map((row) => [row.id, { ...recordOf(row), body: STORED, bodyFormat: 'markdown' }]),
  );
  let clock = 0;
  const waiting: (() => void)[] = [];
  const held = (itemId: string): WorkItem => must(items.get(itemId));
  const move = (itemId: string, change: Partial<WorkItem>): WorkItem => {
    clock += 1;
    const moved = {
      ...held(itemId),
      ...change,
      updatedAt: new Date(Date.UTC(2026, 11, 24, 10, 0, clock)).toISOString(),
    };
    items.set(itemId, moved);
    return moved;
  };
  const refused = (): ApiError => new ApiError(409, 'WORK_ITEM_CHANGED', 'changed');
  const api: Partial<Api> = {
    me: () => Promise.resolve(session()),
    project: () => Promise.resolve(PROJECT),
    projects: () => Promise.resolve({ data: [], nextCursor: null }),
    projectSnapshot: () => Promise.resolve({ projectId: PROJECT_ID, items: [...ITEMS] }),
    workItems: () => Promise.resolve({ data: [...items.values()], nextCursor: null }),
    workItem: (_workspace, itemId) =>
      server.readable ? Promise.resolve(held(itemId)) : Promise.reject(new Error('offline')),
    updateWorkItem: async (_workspace, itemId, { expectedUpdatedAt, ...change }) => {
      server.sent.push(change.body ?? '');
      server.onWrite();
      if (server.mood === 'silent')
        await new Promise<void>((resolve) => {
          waiting.push(resolve);
        });
      // Somebody's change of another field lands just before: the item has moved on, its description untouched.
      if (server.mood === 'stale') move(itemId, {});
      if (expectedUpdatedAt !== held(itemId).updatedAt) throw refused();
      return { ...move(itemId, { body: change.body ?? '' }), previousUpdatedBy: null };
    },
    itemComments: () => Promise.resolve({ data: [], nextCursor: null }),
    itemMentions: () => Promise.resolve({ data: [], nextCursor: null }),
    recordMentions: () => Promise.resolve({ data: [], nextCursor: null }),
    itemFollow: () => Promise.resolve({ following: false }),
  };
  const server: ReturnType<typeof aServer> = {
    api: aSignedInApi(api),
    mood: 'stale',
    readable: true,
    onWrite: () => undefined,
    sent: [],
    bodyOf: (itemId) => held(itemId).body,
    theirs: (itemId, body): void => {
      move(itemId, { body });
    },
    answer: async (): Promise<void> => {
      for (const go of waiting.splice(0)) go();
      await settle();
    },
  };
  return server;
};

interface Opened {
  readonly view: Awaited<ReturnType<typeof renderApp>>;
  readonly panel: HTMLElement;
  readonly field: () => HTMLTextAreaElement;
  /** The focus moved out of the description, which saves it. */
  readonly moveOn: () => Promise<void>;
}

const open = async (api: Api, itemId: string): Promise<Opened> => {
  await Promise.all([import('./project-screen'), import('./opened-item'), import('./item-route')]);
  const view = await renderApp(
    <>
      <Outlet />
      <Toaster dismissLabel="Close" />
    </>,
    { path: `/w/acme/projects/p/${PROJECT_ID}?item=${itemId}`, api },
  );
  await settle();
  const panel = must(view.container.querySelector<HTMLElement>('[data-item-panel]'));
  const standIn = panel.querySelector<HTMLElement>('[data-description-stand-in]');
  if (standIn !== null) fireEvent.focus(standIn);
  const field = (): HTMLTextAreaElement =>
    must(panel.querySelector<HTMLTextAreaElement>('textarea[aria-label="Description"]'));
  await waitFor(field);
  return {
    view,
    panel,
    field,
    moveOn: async (): Promise<void> => {
      await person().click(within(panel).getByRole('textbox', { name: 'Title' }));
      await settle();
      await settle();
    },
  };
};

/** What pressing the toast's Copy puts on the clipboard. */
const copiedFrom = (toast: HTMLElement): string[] => {
  const copied: string[] = [];
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: (text: string): Promise<void> => {
        copied.push(text);
        return Promise.resolve();
      },
    },
  });
  fireEvent.click(within(toast).getByRole('button', { name: 'Copy it' }));
  return copied;
};

const toastsSaying = (words: RegExp): HTMLElement[] =>
  [...document.querySelectorAll<HTMLElement>('[data-work-toasts] [role="alert"]')].filter((each) =>
    words.test(each.textContent),
  );

/** Writes and leaves the description, every try refused as stale, and closes the page's view of it. */
const writeRefused = async (server: ReturnType<typeof aServer>, itemId: string): Promise<void> => {
  const opened = await open(server.api, itemId);
  await person().type(opened.field(), MINE);
  await opened.moveOn();
  await leave({ view: opened.view });
};

/** Leaves with nothing more refused, so no text and no toast of this test is there for the next. */
const done = async (server: ReturnType<typeof aServer>, opened: Opened): Promise<void> => {
  server.mood = 'takes';
  await leave({ view: opened.view });
  await settle();
};

describe('a description refused as stale every time it is sent (#2490)', () => {
  test('stays in the field, is said with a way to copy it, and is there at the next opening, where it saves', async () => {
    const server = aServer();
    const first = await open(server.api, id(6));
    await person().type(first.field(), MINE);
    await first.moveOn();
    expect(server.sent).toHaveLength(3);
    expect(first.field().value).toBe(STORED + MINE);
    const [toast, ...more] = toastsSaying(KEPT);
    expect(more).toEqual([]);
    expect(copiedFrom(must(toast))).toEqual([STORED + MINE]);
    await leave({ view: first.view });

    server.mood = 'takes';
    const again = await open(server.api, id(6));
    expect(again.field().value).toBe(STORED + MINE);
    await person().click(within(again.panel).getByRole('button', { name: 'Save' }));
    await settle();
    expect(server.bodyOf(id(6))).toBe(STORED + MINE);
    await done(server, again);
  });

  test('is kept as well when the item cannot be read back to say whose the change was', async () => {
    const server = aServer();
    const first = await open(server.api, id(5));
    await person().type(first.field(), MINE);
    server.readable = false;
    await first.moveOn();
    expect(server.sent).toHaveLength(1);
    expect(first.field().value).toBe(STORED + MINE);
    expect(toastsSaying(KEPT)).toHaveLength(1);
    await leave({ view: first.view });

    // The panel draws a description only for an item it can read.
    server.readable = true;
    const again = await open(server.api, id(5));
    expect(again.field().value).toBe(STORED + MINE);
    await done(server, again);
  });

  test('never goes over a description somebody wrote after it was kept: theirs stands, and Use mine is offered', async () => {
    const server = aServer();
    await writeRefused(server, id(6));
    server.theirs(id(6), THEIRS);
    server.mood = 'takes';
    const again = await open(server.api, id(6));
    expect(again.field().value).toBe(STORED + MINE);
    await person().click(again.field());
    await again.moveOn();
    expect(server.bodyOf(id(6))).toBe(THEIRS);
    expect(again.field().value).toBe(THEIRS);
    await person().click(again.view.getByRole('button', { name: 'Use mine' }));
    await settle();
    expect(server.bodyOf(id(6))).toBe(STORED + MINE);
    await done(server, again);
  });

  test('two items keep a text each', async () => {
    const server = aServer();
    await writeRefused(server, id(5));
    const other = await open(server.api, id(6));
    expect(other.field().value).toBe(STORED);
    await person().type(other.field(), ' öteki');
    await other.moveOn();
    await leave({ view: other.view });
    server.mood = 'takes';
    const first = await open(server.api, id(5));
    expect(first.field().value).toBe(STORED + MINE);
    await done(server, first);
    const second = await open(server.api, id(6));
    expect(second.field().value).toBe(`${STORED} öteki`);
    await done(server, second);
    expect([server.bodyOf(id(5)), server.bodyOf(id(6))]).toEqual([
      STORED + MINE,
      `${STORED} öteki`,
    ]);
  });

  test('put back to what is stored, it is undone: neither sent nor there at the next opening', async () => {
    const server = aServer();
    await writeRefused(server, id(6));
    server.mood = 'takes';
    const tries = server.sent.length;
    const again = await open(server.api, id(6));
    fireEvent.change(again.field(), { target: { value: STORED } });
    await leave({ view: again.view });
    const last = await open(server.api, id(6));
    expect(last.field().value).toBe(STORED);
    await done(server, last);
    expect(server.sent).toHaveLength(tries);
  });
});

describe('a description whose save is out (#2490)', () => {
  test('is there when the item is closed and opened again before the answer', async () => {
    const server = aServer();
    server.mood = 'silent';
    const first = await open(server.api, id(6));
    await person().type(first.field(), MINE);
    await first.moveOn();
    await leave({ view: first.view });
    const again = await open(server.api, id(6));
    expect(again.field().value).toBe(STORED + MINE);
    server.mood = 'stale';
    await server.answer();
    expect(again.field().value).toBe(STORED + MINE);
    await done(server, again);
    expect(server.bodyOf(id(6))).toBe(STORED + MINE);
  });

  test('written further meanwhile, only the later text is kept and said', async () => {
    const server = aServer();
    server.mood = 'silent';
    const opened = await open(server.api, id(6));
    await person().type(opened.field(), MINE);
    await person().click(within(opened.panel).getByRole('button', { name: 'Save' }));
    await person().type(opened.field(), ' ve sonrası');
    await opened.moveOn();
    server.mood = 'stale';
    await server.answer();
    await settle();
    const [toast, ...more] = toastsSaying(KEPT);
    expect(more).toEqual([]);
    expect(copiedFrom(must(toast))).toEqual([`${STORED}${MINE} ve sonrası`]);
    await done(server, opened);
  });

  test('written further meanwhile and theirs landing between, Use mine sends all of it', async () => {
    const server = aServer();
    server.mood = 'silent';
    const opened = await open(server.api, id(6));
    await person().type(opened.field(), MINE);
    await person().click(within(opened.panel).getByRole('button', { name: 'Save' }));
    await person().type(opened.field(), ' ve sonrası');
    server.theirs(id(6), THEIRS);
    server.mood = 'takes';
    await server.answer();
    expect(server.bodyOf(id(6))).toBe(THEIRS);
    await person().click(opened.view.getByRole('button', { name: 'Use mine' }));
    await settle();
    expect(server.bodyOf(id(6))).toBe(`${STORED}${MINE} ve sonrası`);
    await done(server, opened);
  });

  test('refused after Use mine, it is back in the field, as the toast says', async () => {
    const server = aServer();
    server.mood = 'silent';
    const opened = await open(server.api, id(6));
    await person().type(opened.field(), MINE);
    await opened.moveOn();
    server.theirs(id(6), THEIRS);
    server.mood = 'takes';
    await server.answer();
    expect(opened.field().value).toBe(THEIRS);
    server.mood = 'stale';
    await person().click(opened.view.getByRole('button', { name: 'Use mine' }));
    await settle();
    expect(toastsSaying(KEPT)).toHaveLength(1);
    expect(opened.field().value).toBe(STORED + MINE);
    expect(server.bodyOf(id(6))).toBe(THEIRS);
    await done(server, opened);
  });
});
