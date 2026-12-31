/**
 * A description refused as stale each time it is sent, though nobody touched the description: the text the person wrote is kept
 * for the item's next opening, and they are told (#2490). The server here refuses as the API does, for as long as a test says.
 */
import { afterAll, afterEach, describe, expect, mock, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { itemKeyOf, WORK_ITEM_BODY_MAX, type MeResponse, type WorkItem } from '@purlay/types';
import { Outlet } from '../../app/outlet';
import type { Api } from '../../data/api';
import { ApiError } from '../../data/errors';
import { keys } from '../../data/keys';
import { installDom } from '../../testing/dom';
import { expectFocusOn } from '../../testing/focus';
import { aSession, aSignedInApi } from '../../testing/fixtures';
import { PlainRichSurface, reachDescription } from '../../testing/plain-rich-surface';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import { Toaster } from '../../ui/toast';
import { useSignOut } from '../shell/sign-out';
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

type Person = 'ayse' | 'mehmet';

/** Two people of the one workspace, either of whom may be signed in on the page. */
const sessionOf = (who: Person): MeResponse => {
  const session: MeResponse = { ...aSession(), modules: ['chat', 'projects'] };
  if (who === 'ayse') return session;
  return {
    ...session,
    user: {
      ...session.user,
      id: '0190a000-0000-7000-8000-0000000000b2',
      username: 'mehmet',
      displayName: 'Mehmet Öz',
      email: 'mehmet@example.test',
    },
  };
};

/** What the server does with a write: takes it, refuses it as stale (the item having moved on), leaves it unanswered, takes it and its answer is lost, is not reached at all, or refuses it for good. */
type Mood = 'takes' | 'stale' | 'silent' | 'lost' | 'unreached' | 'forbidden';

/** The project's items as a server holds them, one mood for every write; whoever wrote, no write is over an unseen one. */
const aServer = (): {
  readonly api: Api;
  mood: Mood;
  /** Whose the browser's session is; `null` once it has ended. */
  who: Person | null;
  /** Whether an item can be read. */
  readable: boolean;
  /** Reads of an item are not answered until this is called: a slow connection. Set by `slowReads`. */
  readonly slowReads: () => () => void;
  /** Told of each write as it comes. */
  onWrite: () => void;
  /** The descriptions sent, in order. */
  readonly sent: string[];
  readonly bodyOf: (itemId: string) => string;
  readonly theirs: (itemId: string, body: string) => void;
  /** The signed-in person's own save from another tab. */
  readonly otherTab: (itemId: string, body: string) => void;
  /** Somebody's change of another field of the item. */
  readonly otherField: (itemId: string) => void;
  /** Answers the writes left unanswered, in the mood of now. */
  readonly answer: () => Promise<void>;
} => {
  const items = new Map<string, WorkItem>(
    ITEMS.map((row) => [row.id, { ...recordOf(row), body: STORED, bodyFormat: 'markdown' }]),
  );
  let clock = 0;
  const waiting: (() => void)[] = [];
  let slow: Promise<unknown> = Promise.resolve();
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
    me: () =>
      server.who === null
        ? Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'Over.'))
        : Promise.resolve(sessionOf(server.who)),
    signOut: () => {
      server.who = null;
      return Promise.resolve();
    },
    project: () => Promise.resolve(PROJECT),
    projects: () => Promise.resolve({ data: [], nextCursor: null }),
    projectSnapshot: () => Promise.resolve({ projectId: PROJECT_ID, items: [...ITEMS] }),
    workItems: () => Promise.resolve({ data: [...items.values()], nextCursor: null }),
    workItem: async (_workspace, itemId) => {
      await slow;
      if (!server.readable) throw new Error('offline');
      return held(itemId);
    },
    updateWorkItem: async (_workspace, itemId, { expectedUpdatedAt, ...change }) => {
      if (server.who === null) throw new ApiError(401, 'UNAUTHENTICATED', 'Over.');
      server.sent.push(change.body ?? '');
      server.onWrite();
      if (server.mood === 'silent')
        await new Promise<void>((resolve) => {
          waiting.push(resolve);
        });
      if (server.mood === 'unreached') throw new TypeError('Failed to fetch');
      if (server.mood === 'forbidden') throw new ApiError(403, 'FORBIDDEN', 'Not yours.');
      // Somebody's change of another field lands just before: the item has moved on, its description untouched.
      if (server.mood === 'stale') move(itemId, {});
      if (expectedUpdatedAt !== held(itemId).updatedAt) throw refused();
      const updatedBy = sessionOf(server.who).user.id;
      const taken = {
        ...move(itemId, { body: change.body ?? '', updatedBy }),
        previousUpdatedBy: null,
      };
      if (server.mood === 'lost') throw new TypeError('Failed to fetch');
      return taken;
    },
    itemComments: () => Promise.resolve({ data: [], nextCursor: null }),
    itemMentions: () => Promise.resolve({ data: [], nextCursor: null }),
    recordMentions: () => Promise.resolve({ data: [], nextCursor: null }),
    itemFollow: () => Promise.resolve({ following: false }),
  };
  const server: ReturnType<typeof aServer> = {
    api: aSignedInApi(api),
    mood: 'stale',
    who: 'ayse',
    readable: true,
    slowReads: () => {
      const held = Promise.withResolvers<undefined>();
      slow = held.promise;
      return () => {
        held.resolve(undefined);
      };
    },
    onWrite: () => undefined,
    sent: [],
    bodyOf: (itemId) => held(itemId).body,
    theirs: (itemId, body): void => {
      move(itemId, { body, updatedBy: sessionOf('mehmet').user.id });
    },
    otherTab: (itemId, body): void => {
      move(itemId, { body, updatedBy: sessionOf('ayse').user.id });
    },
    otherField: (itemId): void => {
      move(itemId, { updatedBy: sessionOf('mehmet').user.id });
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

const itemPath = (itemId: string): string => `/w/acme/projects/p/${PROJECT_ID}?item=${itemId}`;

/** The account menu's way out, without the menu. */
const SignOut = (): React.JSX.Element => {
  const signOut = useSignOut();
  return (
    <button
      type="button"
      onClick={() => {
        signOut('here');
      }}
    >
      Leave the page
    </button>
  );
};

/** What the panel's fields are called. */
const NAMES = {
  en: { description: 'Description', title: 'Title' },
  tr: { description: 'Açıklama', title: 'Başlık' },
} as const;
type Language = keyof typeof NAMES;

const open = async (api: Api, itemId: string, locale: Language = 'en'): Promise<Opened> => {
  await Promise.all([import('./project-screen'), import('./item-route')]);
  const view = await renderApp(
    <>
      <Outlet />
      <Toaster dismissLabel="Close" />
      <SignOut />
    </>,
    { path: itemPath(itemId), api, locale },
  );
  return await opened(view, locale);
};

/** The panel as it stands on the page, its description ready to be written in. */
const opened = async (view: Opened['view'], locale: Language = 'en'): Promise<Opened> => {
  const names = NAMES[locale];
  await settle();
  // The panel's code may land after the turns `settle` waits, on a cold run (#1707).
  const panel = await waitFor(() =>
    must(view.container.querySelector<HTMLElement>('[data-item-panel]')),
  );
  const field = (): HTMLTextAreaElement =>
    must(panel.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${names.description}"]`));
  await reachDescription(panel, names.description);
  return {
    view,
    panel,
    field,
    moveOn: async (): Promise<void> => {
      await person().click(within(panel).getByRole('textbox', { name: names.title }));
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

/** Another page of the same view: the history of these tests tells of a move back, not of a push. */
const go = async ({ view }: Opened, path: string): Promise<void> => {
  await act(async () => {
    view.world.history.push(path);
    view.world.history.push(`${path}&on`);
    view.world.history.back();
    await Promise.resolve();
  });
  await settle();
};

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
    expect(more).toHaveLength(0);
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
    expect(more).toHaveLength(0);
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

/** Somebody signed in on the page as it stands, and at the item: nothing is loaded again. */
const signedInAs = async (
  { view }: Opened,
  server: ReturnType<typeof aServer>,
  who: Person,
  itemId: string,
): Promise<Opened> => {
  server.who = who;
  await act(async () => {
    await view.world.client.invalidateQueries({ queryKey: keys.me });
  });
  await act(async () => {
    view.world.history.push(itemPath(itemId));
    view.world.history.push(`${itemPath(itemId)}&on`);
    view.world.history.back();
    await Promise.resolve();
  });
  return await opened(view);
};

const signedOut = async ({ view }: Opened): Promise<void> => {
  fireEvent.click(view.getByRole('button', { name: 'Leave the page' }));
  await settle();
  expectNothingOffered();
};

/** The session ended elsewhere: the page learns it the next time it asks who is here. */
const sessionEnded = async (
  { view }: Opened,
  server: ReturnType<typeof aServer>,
): Promise<void> => {
  server.who = null;
  await act(async () => {
    await view.world.client.invalidateQueries({ queryKey: keys.me });
  });
  await settle();
  expectNothingOffered();
};

/** Nobody is signed in: nothing on the page shows what was written, or a way to it. */
const expectNothingOffered = (): void => {
  const fields = [...document.querySelectorAll('textarea, input')].map((each) =>
    each instanceof HTMLTextAreaElement || each instanceof HTMLInputElement ? each.value : '',
  );
  expect([document.title, document.body.textContent, ...fields].join('\n')).not.toContain(
    MINE.trim(),
  );
  const offers = [...document.querySelectorAll('button')].filter((each) =>
    ['Copy it', 'Use mine'].includes(each.textContent),
  );
  expect(offers.length).toBe(0);
};

/** How the page comes to be another person's, or nobody's for a while. */
const GOING = {
  'signed out': signedOut,
  'their session ended': sessionEnded,
  'the account changed under the page': () => Promise.resolve(),
} as const;

/** A description written over one somebody else's change took the place of. */
const givenWay = async (server: ReturnType<typeof aServer>): Promise<Opened> => {
  server.mood = 'takes';
  const first = await open(server.api, id(6));
  await person().type(first.field(), MINE);
  server.theirs(id(6), THEIRS);
  await first.moveOn();
  expect(first.field().value).toBe(THEIRS);
  return first;
};

describe('a kept description is for the person who wrote it (#2490)', () => {
  for (const [how, go] of Object.entries(GOING)) {
    test(`${how}: the next person finds what is stored, and sends nothing of theirs`, async () => {
      const server = aServer();
      const first = await open(server.api, id(6));
      await person().type(first.field(), MINE);
      await first.moveOn();
      expect(toastsSaying(KEPT)).toHaveLength(1);
      server.mood = 'takes';
      const tries = server.sent.length;
      await go(first, server);

      const next = await signedInAs(first, server, 'mehmet', id(6));
      expect(next.field().value).toBe(STORED);
      expect(toastsSaying(KEPT)).toHaveLength(0);
      await person().click(next.field());
      await next.moveOn();
      await done(server, next);
      expect(server.sent).toHaveLength(tries);
      expect(server.bodyOf(id(6))).toBe(STORED);
    });

    test(`${how}: what was offered as Use mine goes with them`, async () => {
      const server = aServer();
      server.mood = 'takes';
      const first = await open(server.api, id(6));
      await person().type(first.field(), MINE);
      server.theirs(id(6), THEIRS);
      await first.moveOn();
      expect(first.view.getByRole('button', { name: 'Use mine' })).toBeDefined();
      const tries = server.sent.length;
      await go(first, server);

      const next = await signedInAs(first, server, 'mehmet', id(6));
      // A toast that has gone sinks for a moment, its action already taken off.
      expect(next.view.queryAllByRole('button', { name: 'Use mine' }).length).toBe(0);
      expect(next.field().value).toBe(THEIRS);
      await done(server, next);
      expect(server.sent).toHaveLength(tries);
    });
  }

  test('signed out, it is forgotten: the same person finds what is stored too', async () => {
    const server = aServer();
    const first = await open(server.api, id(6));
    await person().type(first.field(), MINE);
    await first.moveOn();
    server.mood = 'takes';
    await signedOut(first);
    const again = await signedInAs(first, server, 'ayse', id(6));
    expect(again.field().value).toBe(STORED);
    await done(server, again);
  });

  test('signed out, what was offered as Use mine is not offered to the same person again', async () => {
    const server = aServer();
    const first = await givenWay(server);
    await signedOut(first);
    const again = await signedInAs(first, server, 'ayse', id(6));
    expect(again.view.queryAllByRole('button', { name: 'Use mine' }).length).toBe(0);
    await done(server, again);
  });

  test('a text not yet sent goes with them, never out under the next person as the panel changes', async () => {
    const server = aServer();
    server.mood = 'takes';
    const first = await open(server.api, id(6));
    await person().type(first.field(), MINE);
    const next = await signedInAs(first, server, 'mehmet', id(6));
    expect(next.field().value).toBe(STORED);
    await done(server, next);
    expect(server.sent).toEqual([]);
  });

  test('a save whose refusal comes after they left is not sent again, kept or said', async () => {
    const server = aServer();
    server.mood = 'silent';
    const first = await open(server.api, id(6));
    await person().type(first.field(), MINE);
    await first.moveOn();
    expect(server.sent).toHaveLength(1);
    const next = await signedInAs(first, server, 'mehmet', id(6));
    server.mood = 'stale';
    await server.answer();
    expect(server.sent).toHaveLength(1);
    expect(toastsSaying(KEPT)).toHaveLength(0);
    expect(next.field().value).toBe(STORED);
    await done(server, next);
  });
});

describe('a text that gave way to somebody else’s (#2490)', () => {
  test('is offered until they close it', async () => {
    const server = aServer();
    const first = await givenWay(server);
    const offer = must(
      first.view.getByRole('button', { name: 'Use mine' }).closest<HTMLElement>('[data-toast]'),
    );
    fireEvent.click(within(offer).getByRole('button', { name: 'Close' }));
    await settle();
    expect(first.view.queryAllByRole('button', { name: 'Use mine' }).length).toBe(0);
    expect(server.bodyOf(id(6))).toBe(THEIRS);
    await done(server, first);
  });

  test('is offered until they press Save, not when the field is only left', async () => {
    const server = aServer();
    const first = await givenWay(server);
    await person().type(first.field(), ' ve benim');
    await first.moveOn();
    expect(server.bodyOf(id(6))).toBe(`${THEIRS} ve benim`);
    expect(offersIn(first.view)).toHaveLength(1);
    await person().type(first.field(), ' olsun');
    first.view.getByRole('button', { name: 'Use mine' }).focus();
    await settle();
    await person().type(first.field(), ' artık');
    await person().click(within(first.panel).getByRole('button', { name: 'Save' }));
    await settle();
    expect(server.bodyOf(id(6))).toBe(`${THEIRS} ve benim olsun artık`);
    expect(first.view.queryAllByRole('button', { name: 'Use mine' }).length).toBe(0);
    await done(server, first);
  });

  test('leaving the field for the Save button, whose save takes the button away, puts the focus back in the field', async () => {
    const server = aServer();
    server.mood = 'silent';
    const first = await open(server.api, id(6));
    await person().type(first.field(), MINE);
    const save = within(first.panel).getByRole('button', { name: 'Save' });
    act(() => {
      save.focus();
    });
    server.mood = 'takes';
    await server.answer();
    expect(save.isConnected).toBe(false);
    expect(server.bodyOf(id(6))).toBe(STORED + MINE);
    expectFocusOn(first.field());
    await done(server, first);
  });

  test('taken by Save while the focus is on it, it gives the focus back', async () => {
    const server = aServer();
    const first = await givenWay(server);
    await person().type(first.field(), ' ve benim');
    server.mood = 'silent';
    await person().click(within(first.panel).getByRole('button', { name: 'Save' }));
    act(() => {
      first.field().focus();
      first.view.getByRole('button', { name: 'Use mine' }).focus();
    });
    server.mood = 'takes';
    await server.answer();
    expect(offersIn(first.view)).toEqual([]);
    expectFocusOn(first.field());
    await done(server, first);
  });

  test('taken while the field’s save is out, it is in the field, and what was there is offered though that save lands', async () => {
    const server = aServer();
    const first = await givenWay(server);
    await person().type(first.field(), ' başka');
    server.mood = 'silent';
    await first.moveOn();
    fireEvent.click(first.view.getByRole('button', { name: 'Use mine' }));
    expect(first.field().value).toBe(STORED + MINE);
    await first.moveOn();
    server.mood = 'takes';
    await server.answer();
    await settle();
    expect(server.sent).toEqual([STORED + MINE, `${THEIRS} başka`, STORED + MINE]);
    expect(server.bodyOf(id(6))).toBe(STORED + MINE);
    const [offer, ...more] = offersIn(first.view);
    expect(more).toEqual([]);
    expect(offer).toContain('Your other text for the description is kept here.');
    expect(offer).toContain(`“${THEIRS} başka”`);
    // And back again: each time the other one waits.
    fireEvent.click(first.view.getByRole('button', { name: 'Use mine' }));
    await settle();
    expect(first.field().value).toBe(`${THEIRS} başka`);
    expect(server.bodyOf(id(6))).toBe(`${THEIRS} başka`);
    expect(offersIn(first.view)[0]).toContain(`“${STORED}${MINE}”`);
    await done(server, first);
  });

  test('over the limit, Use mine beside another text puts it in the field to be shortened, Copy gives it, and the other is offered', async () => {
    const long = 'ğ'.repeat(WORK_ITEM_BODY_MAX + 1);
    const server = aServer();
    server.mood = 'silent';
    const first = await open(server.api, id(6));
    await person().type(first.field(), MINE);
    await first.moveOn();
    fireEvent.change(first.field(), { target: { value: long } });
    server.theirs(id(6), THEIRS);
    server.mood = 'takes';
    await server.answer();
    await person().type(first.field(), ' başka');
    fireEvent.click(first.view.getByRole('button', { name: 'Use mine' }));
    await settle();
    expect(copiedFrom(must(toastsSaying(/limit|characters/i)[0]))).toEqual([long]);
    expect(first.field().value === long).toBe(true);
    expect(offersIn(first.view)).toHaveLength(1);
    expect(offersIn(first.view)[0]).toContain(`“${THEIRS} başka”`);
    await done(server, first);
  });

  test('is not taken away by a second one: each text is offered', async () => {
    const server = aServer();
    const first = await givenWay(server);
    await person().type(first.field(), ' ikinci');
    server.theirs(id(6), 'yine onların');
    await first.moveOn();
    expect(first.view.getAllByRole('button', { name: 'Use mine' }).length).toBe(2);
    await done(server, first);
  });
});

describe('a session that ends by itself, and the same person signing in again on the page (#2490)', () => {
  test('a kept text is back in the field, and saves', async () => {
    const server = aServer();
    const first = await open(server.api, id(6));
    await person().type(first.field(), MINE);
    await first.moveOn();
    await sessionEnded(first, server);
    // The sign-in screen stood long enough for the page to drop what it had read of who was here.
    first.view.world.client.removeQueries({ queryKey: keys.me });
    server.mood = 'takes';
    const again = await signedInAs(first, server, 'ayse', id(6));
    expect(again.field().value).toBe(STORED + MINE);
    await done(server, again);
    expect(server.bodyOf(id(6))).toBe(STORED + MINE);
  });

  test('a text whose save found the session over is back', async () => {
    const server = aServer();
    server.mood = 'takes';
    const first = await open(server.api, id(6));
    await person().type(first.field(), MINE);
    server.who = null;
    fireEvent.blur(first.field());
    await settle();
    expectNothingOffered();
    const again = await signedInAs(first, server, 'ayse', id(6));
    expect(again.field().value).toBe(STORED + MINE);
    await done(server, again);
  });

  test('a text not yet sent when it ended is back, and was not sent meanwhile', async () => {
    const server = aServer();
    server.mood = 'takes';
    const first = await open(server.api, id(6));
    await person().type(first.field(), MINE);
    await sessionEnded(first, server);
    expect(server.sent).toEqual([]);
    const again = await signedInAs(first, server, 'ayse', id(6));
    expect(again.field().value).toBe(STORED + MINE);
    await done(server, again);
  });

  test('a text that gave way is offered again, and Use mine saves it', async () => {
    const server = aServer();
    const first = await givenWay(server);
    await sessionEnded(first, server);
    first.view.world.client.removeQueries({ queryKey: keys.me });
    const again = await signedInAs(first, server, 'ayse', id(6));
    fireEvent.click(again.view.getByRole('button', { name: 'Use mine' }));
    await settle();
    expect(server.bodyOf(id(6))).toBe(STORED + MINE);
    expect(again.view.queryAllByRole('button', { name: 'Use mine' }).length).toBe(0);
    await done(server, again);
  });
});

/** One taken away is drawn on while it leaves, and is not offered any more. */
const isStanding = (part: Element): boolean => part.closest('.animate-work-toast-out') === null;

/** The offers standing under a button of that name, each as the toast says it. */
const offersIn = (view: Opened['view'], button = 'Use mine'): string[] =>
  view
    .queryAllByRole('button', { name: button })
    .filter(isStanding)
    .map((button) => button.closest('[data-toast]')?.textContent ?? '');

describe('the panel closed and opened again while a description’s save is out (#2490)', () => {
  /** Written, left, and the panel opened anew on the same page before the save has its answer. */
  const reopened = async (server: ReturnType<typeof aServer>): Promise<Opened> => {
    server.mood = 'silent';
    const first = await open(server.api, id(6));
    await person().type(first.field(), MINE);
    await first.moveOn();
    await act(async () => {
      first.view.world.history.push(itemPath(id(5)));
      first.view.world.history.push(itemPath(id(6)));
      first.view.world.history.back();
      await Promise.resolve();
    });
    await settle();
    await act(async () => {
      first.view.world.history.push(itemPath(id(6)));
      first.view.world.history.push(`${itemPath(id(6))}&on`);
      first.view.world.history.back();
      await Promise.resolve();
    });
    const again = await opened(first.view);
    expect(again.field().value).toBe(STORED + MINE);
    return again;
  };

  test('theirs landing between is shown as the toast says, and the text is offered once', async () => {
    const server = aServer();
    const again = await reopened(server);
    server.theirs(id(6), THEIRS);
    server.mood = 'takes';
    await server.answer();
    expect(offersIn(again.view)).toHaveLength(1);
    expect(again.field().value).toBe(THEIRS);
    await again.moveOn();
    expect(offersIn(again.view)).toHaveLength(1);
    expect(server.bodyOf(id(6))).toBe(THEIRS);
    fireEvent.click(again.view.getByRole('button', { name: 'Use mine' }));
    await settle();
    expect(server.bodyOf(id(6))).toBe(STORED + MINE);
    await done(server, again);
  });

  test('what is written in the panel opened again is part of what is offered', async () => {
    const server = aServer();
    const again = await reopened(server);
    await person().type(again.field(), ' ve sonrası');
    server.theirs(id(6), THEIRS);
    server.mood = 'takes';
    await server.answer();
    expect(again.field().value).toBe(THEIRS);
    expect(offersIn(again.view)).toHaveLength(1);
    fireEvent.click(again.view.getByRole('button', { name: 'Use mine' }));
    await settle();
    expect(server.bodyOf(id(6))).toBe(`${STORED}${MINE} ve sonrası`);
    await done(server, again);
  });

  test('their own save is not taken for somebody else’s when another field changed after it', async () => {
    const server = aServer();
    const again = await reopened(server);
    server.mood = 'takes';
    await person().type(again.field(), ' ve sonrası');
    await server.answer();
    server.otherField(id(6));
    await again.moveOn();
    expect(offersIn(again.view)).toEqual([]);
    expect(server.bodyOf(id(6))).toBe(`${STORED}${MINE} ve sonrası`);
    await done(server, again);
  });
});

describe('what a description’s toasts say and hold (#2490)', () => {
  test('a text that landed though its answer was lost is not sent again over what somebody wrote since', async () => {
    const server = aServer();
    server.mood = 'lost';
    const first = await open(server.api, id(6));
    await person().type(first.field(), MINE);
    await first.moveOn();
    expect(server.bodyOf(id(6))).toBe(STORED + MINE);
    await act(async () => {
      await first.view.world.client.invalidateQueries();
    });
    await settle();
    await leave({ view: first.view });
    server.theirs(id(6), THEIRS);
    server.mood = 'takes';
    const tries = server.sent.length;
    const again = await open(server.api, id(6));
    expect(again.field().value).toBe(THEIRS);
    await person().click(again.field());
    await again.moveOn();
    expect(server.sent).toHaveLength(tries);
    expect(offersIn(again.view)).toEqual([]);
    await done(server, again);
  });

  test('a text that landed with its answer lost is their own: Use mine goes over it, and it is what is offered (#2589)', async () => {
    const server = aServer();
    const first = await givenWay(server);
    await person().type(first.field(), ' başka');
    server.mood = 'lost';
    await first.moveOn();
    expect(server.bodyOf(id(6))).toBe(`${THEIRS} başka`);
    server.mood = 'takes';
    fireEvent.click(first.view.getByRole('button', { name: 'Use mine' }));
    await settle();
    await settle();
    expect(server.bodyOf(id(6))).toBe(STORED + MINE);
    expect(first.field().value).toBe(STORED + MINE);
    const [offer, ...more] = offersIn(first.view);
    expect(more).toEqual([]);
    expect(offer).toContain('Your other text for the description is kept here.');
    expect(offer).toContain(`“${THEIRS} başka”`);
    await done(server, first);
  });

  test('a text that never reached the server stays in the field, and saves once it is reached (#2589)', async () => {
    const server = aServer();
    server.mood = 'unreached';
    const first = await open(server.api, id(6));
    await person().type(first.field(), MINE);
    await first.moveOn();
    await act(async () => {
      await first.view.world.client.invalidateQueries();
    });
    await settle();
    expect(server.bodyOf(id(6))).toBe(STORED);
    expect(first.field().value).toBe(STORED + MINE);
    expect(offersIn(first.view)).toEqual([]);
    server.mood = 'takes';
    await person().click(within(first.panel).getByRole('button', { name: 'Save' }));
    await settle();
    expect(server.bodyOf(id(6))).toBe(STORED + MINE);
    await done(server, first);
  });

  test('what they saved in another tab is nobody’s change by name, and stays offered once theirs is used (#2589)', async () => {
    const server = aServer();
    server.mood = 'takes';
    const first = await open(server.api, id(6));
    await person().type(first.field(), MINE);
    server.otherTab(id(6), 'öteki sekmeden');
    await first.moveOn();
    expect(server.bodyOf(id(6))).toBe('öteki sekmeden');
    const [asked] = offersIn(first.view);
    expect(asked).toContain('The description changed while you were editing. Showing the latest.');
    expect(asked).not.toContain(sessionOf('ayse').user.displayName);
    fireEvent.click(first.view.getByRole('button', { name: 'Use mine' }));
    await settle();
    expect(server.bodyOf(id(6))).toBe(STORED + MINE);
    const [offer, ...more] = offersIn(first.view, 'Use this one');
    expect(more).toEqual([]);
    expect(offer).toContain('The description from before yours is kept here.');
    expect(offer).toContain('“öteki sekmeden”');
    await done(server, first);
  });

  test.each([
    { locale: 'en', mine: 'Use mine', before: 'Use this one' },
    { locale: 'tr', mine: 'Benimkini kullan', before: 'Bunu kullan' },
  ] as const)(
    'the one from before theirs is brought back by "$before", and theirs is "$mine" again (#2589)',
    async ({ locale, mine, before }) => {
      const server = aServer();
      server.mood = 'takes';
      const first = await open(server.api, id(6), locale);
      const press = async (name: string): Promise<void> => {
        fireEvent.click(first.view.getByRole('button', { name }));
        await settle();
      };
      await person().type(first.field(), MINE);
      server.otherTab(id(6), 'öteki sekmeden');
      await first.moveOn();
      expect(
        [offersIn(first.view, mine), offersIn(first.view, before)].map((all) => all.length),
      ).toEqual([1, 0]);
      await press(mine);
      expect(
        [offersIn(first.view, mine), offersIn(first.view, before)].map((all) => all.length),
      ).toEqual([0, 1]);
      await press(before);
      expect(first.field().value).toBe('öteki sekmeden');
      expect(server.bodyOf(id(6))).toBe('öteki sekmeden');
      expect(offersIn(first.view, mine).join()).toContain(MINE.trim());
      await done(server, first);
    },
  );

  test('each offer names its item', async () => {
    const server = aServer();
    const first = await givenWay(server);
    const row = must(ITEMS.find((each) => each.id === id(6)));
    const [offer] = offersIn(first.view);
    expect(offer).toContain(`${itemKeyOf(PROJECT.key, row.number)} · ${row.title}`);
    await done(server, first);
  });

  test('Copy gives what is in the field now, not only what was sent', async () => {
    const server = aServer();
    const first = await open(server.api, id(6));
    await person().type(first.field(), MINE);
    await first.moveOn();
    await person().type(first.field(), ' ve sonrası');
    expect(copiedFrom(must(toastsSaying(KEPT)[0]))).toEqual([`${STORED}${MINE} ve sonrası`]);
    await done(server, first);
  });

  test('Use mine refused while something else was being written stays in the field, the other offered: neither is lost', async () => {
    const server = aServer();
    const first = await givenWay(server);
    await person().type(first.field(), ' başka');
    server.mood = 'stale';
    fireEvent.click(first.view.getByRole('button', { name: 'Use mine' }));
    await settle();
    expect(first.field().value).toBe(STORED + MINE);
    expect(offersIn(first.view)).toHaveLength(1);
    expect(offersIn(first.view)[0]).toContain(`“${THEIRS} başka”`);
    server.mood = 'takes';
    await done(server, first);
  });

  test('a text saved by leaving the field is offered once another is chosen over it', async () => {
    const server = aServer();
    const first = await givenWay(server);
    await person().type(first.field(), ' başka');
    await first.moveOn();
    expect(server.bodyOf(id(6))).toBe(`${THEIRS} başka`);
    fireEvent.click(first.view.getByRole('button', { name: 'Use mine' }));
    await settle();
    await person().click(first.field());
    await first.moveOn();
    expect(server.bodyOf(id(6))).toBe(STORED + MINE);
    expect(offersIn(first.view)).toHaveLength(1);
    expect(offersIn(first.view)[0]).toContain(`“${THEIRS} başka”`);
    await done(server, first);
  });

  test('chosen back and forth, one offer stands each time and leaving the field sends nothing', async () => {
    const server = aServer();
    const first = await givenWay(server);
    await person().type(first.field(), ' başka');
    const [mine, other] = [STORED + MINE, `${THEIRS} başka`];
    for (const [chosen, waiting] of [
      [mine, other],
      [other, mine],
      [mine, other],
    ] as const) {
      fireEvent.click(first.view.getByRole('button', { name: 'Use mine' }));
      await settle();
      expect(first.field().value).toBe(chosen);
      expect(server.bodyOf(id(6))).toBe(chosen);
      const sent = server.sent.length;
      await person().click(first.field());
      await first.moveOn();
      expect(server.sent).toHaveLength(sent);
      const [offer, ...more] = offersIn(first.view);
      expect(more).toEqual([]);
      expect(offer).toContain(`“${waiting}”`);
    }
    await done(server, first);
  });

  test('somebody writing again while the other text waits is not written over: choosing it offers it again', async () => {
    const server = aServer();
    const first = await givenWay(server);
    await person().type(first.field(), ' başka');
    await first.moveOn();
    fireEvent.click(first.view.getByRole('button', { name: 'Use mine' }));
    await settle();
    server.theirs(id(6), 'yine onların');
    fireEvent.click(first.view.getByRole('button', { name: 'Use mine' }));
    await settle();
    expect(server.bodyOf(id(6))).toBe('yine onların');
    expect(first.field().value).toBe('yine onların');
    const offers = offersIn(first.view).join('\n');
    expect(offers).toContain(`“${THEIRS} başka”`);
    expect(offers).toContain(`“${STORED}${MINE}”`);
    await done(server, first);
    expect(server.bodyOf(id(6))).toBe('yine onların');
  });

  /** A text Use mine set aside is only closed or chosen: the Save button, pressed before or after, does not take it. */
  test('chosen after Save was pressed over it, written further and set aside again, it outlives that save', async () => {
    const server = aServer();
    const first = await givenWay(server);
    await person().type(first.field(), ' başka');
    server.mood = 'silent';
    await person().click(within(first.panel).getByRole('button', { name: 'Save' }));
    fireEvent.click(first.view.getByRole('button', { name: 'Use mine' }));
    await person().type(first.field(), ' devam');
    fireEvent.click(first.view.getByRole('button', { name: 'Use mine' }));
    server.mood = 'takes';
    await server.answer();
    await settle();
    expect(server.bodyOf(id(6))).toBe(`${THEIRS} başka`);
    const [offer, ...more] = offersIn(first.view);
    expect(more).toEqual([]);
    expect(offer).toContain(`“${STORED}${MINE} devam”`);
    fireEvent.click(first.view.getByRole('button', { name: 'Use mine' }));
    await settle();
    expect(server.bodyOf(id(6))).toBe(`${STORED}${MINE} devam`);
    await done(server, first);
  });

  test('Save pressed after Use mine, while a save is out, keeps the text never sent', async () => {
    const server = aServer();
    const first = await givenWay(server);
    await person().type(first.field(), ' başka');
    server.mood = 'silent';
    await first.moveOn();
    await person().type(first.field(), ' daha');
    fireEvent.click(first.view.getByRole('button', { name: 'Use mine' }));
    await person().click(within(first.panel).getByRole('button', { name: 'Save' }));
    server.mood = 'takes';
    await server.answer();
    await settle();
    expect(server.bodyOf(id(6))).toBe(STORED + MINE);
    const [offer, ...more] = offersIn(first.view);
    expect(more).toEqual([]);
    expect(offer).toContain(`“${THEIRS} başka daha”`);
    await done(server, first);
  });

  test('Save pressed once the chosen text landed, the item not read back yet, keeps the one set aside', async () => {
    const server = aServer();
    const first = await givenWay(server);
    await person().type(first.field(), ' başka');
    server.readable = false;
    fireEvent.click(first.view.getByRole('button', { name: 'Use mine' }));
    await settle();
    expect(server.bodyOf(id(6))).toBe(STORED + MINE);
    await person().click(within(first.panel).getByRole('button', { name: 'Save' }));
    await settle();
    const [offer, ...more] = offersIn(first.view);
    expect(more).toEqual([]);
    expect(offer).toContain(`“${THEIRS} başka”`);
    server.readable = true;
    await done(server, first);
  });

  test('a text refused for good is still offered once a later save of theirs lands', async () => {
    const server = aServer();
    server.mood = 'forbidden';
    const first = await open(server.api, id(6));
    await person().type(first.field(), MINE);
    await person().click(within(first.panel).getByRole('button', { name: 'Save' }));
    await settle();
    // The right to edit comes back on the same page.
    server.mood = 'takes';
    await person().type(first.field(), ' sonra');
    await person().click(within(first.panel).getByRole('button', { name: 'Save' }));
    await settle();
    expect(server.bodyOf(id(6))).toBe(`${STORED} sonra`);
    const [toast, ...more] = toastsSaying(/You can’t change this description any more/);
    expect(more).toHaveLength(0);
    expect(copiedFrom(must(toast))).toEqual([STORED + MINE]);
    await done(server, first);
  });

  test('the same words refused twice are said once', async () => {
    const server = aServer();
    server.mood = 'forbidden';
    const first = await open(server.api, id(6));
    for (let time = 0; time < 2; time += 1) {
      fireEvent.change(first.field(), { target: { value: STORED + MINE } });
      await person().click(within(first.panel).getByRole('button', { name: 'Save' }));
      await settle();
    }
    expect(server.sent).toHaveLength(2);
    const said = toastsSaying(/You can’t change this description any more/);
    expect(said.filter(isStanding)).toHaveLength(1);
    await done(server, first);
  });

  test('a save that landed while the panel was shut is what the item opens on, before it is read again', async () => {
    const server = aServer();
    server.mood = 'silent';
    const first = await open(server.api, id(6));
    await person().type(first.field(), MINE);
    await first.moveOn();
    await go(first, itemPath(id(5)));
    expect((await opened(first.view)).field().value).toBe(STORED);
    server.mood = 'takes';
    await server.answer();
    const read = server.slowReads();
    await go(first, itemPath(id(6)));
    const again = await opened(first.view);
    await person().type(again.field(), ' ve sonrası');
    read();
    await settle();
    await again.moveOn();
    // Written on from what they saved: nobody else's change, and nothing of it lost.
    expect(offersIn(again.view)).toEqual([]);
    expect(server.bodyOf(id(6))).toBe(`${STORED}${MINE} ve sonrası`);
    await done(server, again);
  });

  test('a text of theirs saved once and offered again is kept by Save, though Use mine finds it offered already', async () => {
    const server = aServer();
    const first = await givenWay(server);
    await person().type(first.field(), ' başka');
    await first.moveOn();
    const saved = `${THEIRS} başka`;
    const readAgain = async (): Promise<void> => {
      await act(async () => {
        await first.view.world.client.invalidateQueries();
      });
      await settle();
    };
    server.theirs(id(6), 'yine onların');
    await readAgain();
    // The same words again, and somebody else is first: offered as theirs taking their place.
    await person().clear(first.field());
    await person().type(first.field(), saved);
    server.theirs(id(6), 'bir daha onların');
    await first.moveOn();
    expect(offersIn(first.view)).toHaveLength(2);
    // Choosing the one written first, whose save over this text is the last that landed.
    const oldest = first.view
      .getAllByRole('button', { name: 'Use mine' })
      .find((button) => button.closest('[data-toast]')?.textContent.includes(MINE.trim()));
    fireEvent.click(must(oldest));
    await settle();
    await person().type(first.field(), ' ek');
    await person().click(within(first.panel).getByRole('button', { name: 'Save' }));
    await settle();
    expect(offersIn(first.view).join('\n')).toContain(`“${saved}”`);
    await done(server, first);
  });

  test('a text set aside, then typed again by hand and saved by shutting the panel, is offered no more', async () => {
    const server = aServer();
    const first = await givenWay(server);
    await person().type(first.field(), ' başka');
    fireEvent.click(first.view.getByRole('button', { name: 'Use mine' }));
    await settle();
    expect(offersIn(first.view)).toHaveLength(1);
    fireEvent.change(first.field(), { target: { value: `${THEIRS} başka` } });
    await go(first, itemPath(id(5)));
    expect(server.bodyOf(id(6))).toBe(`${THEIRS} başka`);
    expect(offersIn(first.view).filter((each) => each.includes(`“${THEIRS} başka”`))).toEqual([]);
    await done(server, first);
  });

  test('the session found over by the chosen text’s save, both are there for the same person again', async () => {
    const server = aServer();
    const first = await givenWay(server);
    await person().type(first.field(), ' başka');
    server.who = null;
    fireEvent.click(first.view.getByRole('button', { name: 'Use mine' }));
    await settle();
    await sessionEnded(first, server);
    expectNothingOffered();
    first.view.world.client.removeQueries({ queryKey: keys.me });
    const again = await signedInAs(first, server, 'ayse', id(6));
    expect(again.field().value).toBe(STORED + MINE);
    const [offer, ...more] = offersIn(again.view);
    expect(more).toEqual([]);
    expect(offer).toContain(`“${THEIRS} başka”`);
    await done(server, again);
    expect(server.bodyOf(id(6))).toBe(STORED + MINE);
  });

  test('a text refused for good is offered to be copied again after the session ended and came back', async () => {
    const server = aServer();
    const first = await givenWay(server);
    server.mood = 'forbidden';
    fireEvent.click(first.view.getByRole('button', { name: 'Use mine' }));
    await settle();
    await sessionEnded(first, server);
    expectNothingOffered();
    first.view.world.client.removeQueries({ queryKey: keys.me });
    await signedInAs(first, server, 'ayse', id(6));
    const [toast, ...more] = toastsSaying(/You can’t change this description any more/);
    expect(more).toHaveLength(0);
    expect(copiedFrom(must(toast))).toEqual([STORED + MINE]);
  });

  test('a button of one of two offers is described by that offer’s words', async () => {
    const server = aServer();
    const first = await givenWay(server);
    await person().type(first.field(), ' ikinci');
    server.theirs(id(6), 'yine onların');
    await first.moveOn();
    const described = (name: string): string[] =>
      first.view
        .getAllByRole('button', { name })
        .map(
          (button) =>
            document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent ??
            '',
        );
    for (const name of ['Use mine', 'Close']) {
      const [one, two] = described(name).filter((words) => words !== '');
      expect(one).toContain(`“${STORED}${MINE}”`);
      expect(two).toContain(`“${THEIRS} ikinci”`);
    }
    await done(server, first);
  });

  test('a text of marks alone is shown as written, not called empty', async () => {
    const server = aServer();
    const first = await givenWay(server);
    await person().click(first.field());
    fireEvent.change(first.field(), { target: { value: '---' } });
    server.theirs(id(6), 'yine onların');
    await first.moveOn();
    expect(offersIn(first.view).at(-1)).toContain('“---”');
    await done(server, first);
  });

  test('two offers of one item say how each begins, without the marks of its writing and cut at the end', async () => {
    const server = aServer();
    const first = await givenWay(server);
    await person().click(first.field());
    fireEvent.change(first.field(), {
      target: { value: `**Şişli** _kapısı_ ${'ölçü alındı, '.repeat(9)}` },
    });
    server.theirs(id(6), 'yine onların');
    await first.moveOn();
    const [one, two] = offersIn(first.view);
    expect(one).toContain(`“${STORED}${MINE}”`);
    expect(two).toContain(`“Şişli kapısı${' ölçü alındı,'.repeat(3)} ölçü…”`);
    await done(server, first);
  });

  test('two that begin alike say where they part, the earlier one anew as the later comes, and back as it is closed (#2590)', async () => {
    const server = aServer();
    const first = await givenWay(server);
    const shared = `Şube ${'ölçü alındı, '.repeat(8)}sonra`;
    const offerNext = async (tail: string): Promise<void> => {
      await person().click(first.field());
      fireEvent.change(first.field(), { target: { value: `${shared} ${tail}` } });
      server.theirs(id(6), `onların ${tail}`);
      await first.moveOn();
    };
    await offerNext('Iğdır dosyalandı');
    const begins = `“Şube${' ölçü alındı,'.repeat(3)} ölçü alındı…”`;
    expect(offersIn(first.view).at(-1)).toContain(begins);
    await offerNext('imzalandı');
    const [, one, two] = offersIn(first.view);
    expect(offersIn(first.view)).toHaveLength(3);
    expect(one).toContain('“…Iğdır dosyalandı”');
    expect(two).toContain('“…imzalandı”');
    // The button says the same words to a screen reader.
    const describedBy = first.view
      .getAllByRole('button', { name: 'Use mine' })
      .at(-1)
      ?.getAttribute('aria-describedby');
    expect(document.getElementById(describedBy ?? '')?.textContent).toContain('“…imzalandı”');
    fireEvent.click(
      must(
        first.view
          .getAllByRole('button', { name: 'Close' })
          .find((button) => button.closest('[data-toast]')?.textContent.includes('imzalandı')),
      ),
    );
    await settle();
    expect(offersIn(first.view)).toHaveLength(2);
    expect(offersIn(first.view).at(-1)).toContain(begins);
    await done(server, first);
  });

  test('set aside while its save was out, and that refused for good, its offer turns from Use mine to Copy', async () => {
    const server = aServer();
    const first = await givenWay(server);
    await person().type(first.field(), ' başka');
    server.mood = 'silent';
    await first.moveOn();
    fireEvent.click(first.view.getByRole('button', { name: 'Use mine' }));
    await settle();
    expect(offersIn(first.view)).toHaveLength(1);
    server.mood = 'forbidden';
    await server.answer();
    await settle();
    expect(offersIn(first.view)).toHaveLength(0);
    const kept = toastsSaying(/You can’t change this description any more/);
    expect(kept.some(({ textContent }) => textContent.includes(`“${THEIRS} başka”`))).toBe(true);
    await done(server, first);
  });

  test('an offer of a text of one long word shows its beginning, and one of no text says so', async () => {
    const server = aServer();
    const first = await givenWay(server);
    for (const [text, said] of [
      ['ğü'.repeat(60), `“${'ğü'.repeat(30)}…”`],
      ['', 'An empty description'],
    ] as const) {
      await person().click(first.field());
      fireEvent.change(first.field(), { target: { value: text } });
      server.theirs(id(6), `onların ${said}`);
      await first.moveOn();
      expect(offersIn(first.view).at(-1)).toContain(said);
    }
    await done(server, first);
  });

  test('refused for good, the text is still offered, to be copied as often as they like, until it is closed', async () => {
    const server = aServer();
    const first = await givenWay(server);
    server.mood = 'forbidden';
    fireEvent.click(first.view.getByRole('button', { name: 'Use mine' }));
    await settle();
    expect(first.view.queryAllByRole('button', { name: 'Use mine' })).toHaveLength(0);
    expect(first.field().value).toBe(THEIRS);
    const refused = /You can’t change this description any more/;
    const [toast, ...more] = toastsSaying(refused);
    expect(more).toHaveLength(0);
    expect(must(toast).textContent).toContain(`“${STORED}${MINE}”`);
    expect(copiedFrom(must(toast))).toEqual([STORED + MINE]);
    await settle();
    const again = must(toastsSaying(refused).at(-1));
    expect(copiedFrom(again)).toEqual([STORED + MINE]);
    await settle();
    fireEvent.click(
      within(must(toastsSaying(refused).at(-1))).getByRole('button', { name: 'Close' }),
    );
    await waitFor(() => {
      expect(toastsSaying(refused)).toHaveLength(0);
    });
    await done(server, first);
  });
});
