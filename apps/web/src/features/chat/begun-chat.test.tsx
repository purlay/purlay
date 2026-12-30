/**
 * What was begun in a form of Chat and left by accident is there again (D-520, #2483): each form is left as a person leaves it
 * and opened again, by its own door or by the page going and coming back. That signing out forgets it all is
 * `lib/page-person.ts`'s and is held here once.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import { useState } from 'react';
import type {
  Channel,
  CreateChannelRequest,
  CreateGitHubIssueRequest,
  GitHubIssueOutcome,
  Message,
  SaveSearchRequest,
  SetKnowledgeRequest,
  UpdateChannelRequest,
} from '@purlay/types';
import type { Api } from '../../data/api';
import { ApiError } from '../../data/errors';
import { personLeft } from '../../lib/page-person';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import {
  ALICE,
  BOB,
  IDS,
  WHEN,
  WORKSPACE,
  aChannel,
  aMessage,
  aSession,
  aSignedInApi,
} from '../../testing/fixtures';
import { expectFocusOn } from '../../testing/focus';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import { SessionGate } from '../session/session';
import { WorkspaceScopeProvider } from '../shell/workspace';
import { BookmarkBar } from './bookmarks/bookmark-bar';
import { GitHubFeeds } from './channel/github-feeds';
import { IncomingWebhooks } from './channel/incoming-webhooks';
import { NameAndTopic } from './channel/name-and-topic';
import { OutgoingWebhooks } from './channel/outgoing-webhooks';
import { ReportDialog } from './reports/report-dialog';
import { SavedSearches } from './search/saved-searches';
import { ChannelGroupEditor } from './sidebar/group-dialogs';
import { NewChannelDialog } from './sidebar/new-channel-dialog';
import { GitHubLinkDialog } from './threads/github-link';
import { GitHubWorkPanel } from './threads/github-issue';
import { KnowledgePanel } from './threads/knowledge-panel';

installDom();

type View = Awaited<ReturnType<typeof renderApp>>;

const BACK = 'The draft you closed is back';
const views: View[] = [];
const leave = (view: View): void => {
  view.unmount();
  views.splice(views.indexOf(view), 1);
};
beforeEach(personLeft);
afterEach(() => {
  for (const view of [...views]) leave(view);
});

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

/** A form on a page of its own: leaving the page and showing it again is `leave` and another `show`. */
const show = async (
  form: React.ReactNode,
  { api = {}, slug = 'acme', locale = 'en' }: ShowOptions = {},
): Promise<View> => {
  const view = await renderApp(
    <SessionGate>
      <WorkspaceScopeProvider slug={slug} notFound={null}>
        {form}
      </WorkspaceScopeProvider>
    </SessionGate>,
    { api: aSignedInApi(api), locale },
  );
  views.push(view);
  await settle();
  return view;
};
interface ShowOptions {
  readonly api?: Partial<Api>;
  readonly slug?: string;
  readonly locale?: 'en' | 'tr';
}

const field = (view: View, name: string | RegExp): HTMLInputElement =>
  view.getByLabelText(name) as HTMLInputElement;
const write = (view: View, name: string | RegExp, value: string): void => {
  fireEvent.change(field(view, name), { target: { value } });
};
const press = async (view: View, name: string | RegExp): Promise<void> => {
  await person().click(view.getByRole('button', { name }));
  await settle();
};

const words = (view: View): HTMLInputElement => view.getByRole('textbox') as HTMLInputElement;

/** An answer the test gives when it is time. */
const waiting = <Answer,>(): {
  readonly answer: Promise<Answer>;
  readonly give: (answer: Answer) => Promise<void>;
  readonly refuse: (failure: Error) => Promise<void>;
} => {
  const { promise, resolve, reject } = Promise.withResolvers<Answer>();
  return {
    answer: promise,
    give: async (answer): Promise<void> => {
      resolve(answer);
      await settle();
    },
    refuse: async (failure): Promise<void> => {
      reject(failure);
      await settle();
    },
  };
};
const LOST = new ApiError(500, 'INTERNAL', 'The answer was lost.');

/** The dialog with a door that stays on the page, as the sidebar's does. */
const Door = ({
  children,
}: {
  readonly children: (open: boolean, onOpenChange: (open: boolean) => void) => React.ReactNode;
}): React.JSX.Element => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        onClick={() => {
          setOpen(true);
        }}
      >
        Open it
      </button>
      {children(open, setOpen)}
    </>
  );
};
const escape = async (): Promise<void> => {
  await person().keyboard('{Escape}');
  await settle();
};

describe('New channel', () => {
  const form = (
    <Door>
      {(open, onOpenChange) => <NewChannelDialog open={open} onOpenChange={onOpenChange} />}
    </Door>
  );
  const typeName = async (view: View, name: string): Promise<void> => {
    await person().type(field(view, 'Name'), name);
  };
  const isPrivate = (view: View): HTMLInputElement =>
    view.getByRole('checkbox', { name: /Private/ }) as HTMLInputElement;

  test('Escape keeps its name, topic and Private; made, the next one is empty', async () => {
    const asked: CreateChannelRequest[] = [];
    const view = await show(form, {
      api: {
        createChannel: (_, input) => {
          asked.push(input);
          return Promise.resolve(aChannel(IDS.deploys, input.name));
        },
      },
    });
    await press(view, 'Open it');
    expect(view.queryByText(BACK)).toBeNull();
    await typeName(view, 'salaries');
    write(view, 'Topic', 'For the four of us');
    await person().click(isPrivate(view));
    await escape();
    expect(view.queryByRole('dialog')).toBeNull();

    await press(view, 'Open it');
    expect(view.getByText(BACK)).toBeDefined();
    await expectNoAxeViolations(view.getByRole('dialog'));
    expect(field(view, 'Name').value).toBe('salaries');
    expect(isPrivate(view).checked).toBe(true);
    await press(view, 'Create channel');
    expect(asked).toEqual([{ name: 'salaries', topic: 'For the four of us', type: 'private' }]);

    await press(view, 'Open it');
    expect(view.queryByText(BACK)).toBeNull();
    expect(field(view, 'Name').value).toBe('');
    expect(isPrivate(view).checked).toBe(false);
  });

  test('Cancel lets it go, and so does Clear, which leaves the person in Name', async () => {
    const view = await show(form);
    await press(view, 'Open it');
    await typeName(view, 'one');
    await press(view, 'Cancel');
    await press(view, 'Open it');
    expect(field(view, 'Name').value).toBe('');
    await typeName(view, 'two');
    await escape();
    await press(view, 'Open it');
    await press(view, 'Clear');
    expect(field(view, 'Name').value).toBe('');
    expectFocusOn(field(view, 'Name'));
    await escape();
    await press(view, 'Open it');
    expect(field(view, 'Name').value).toBe('');
  });

  test('opened again while the first is being made, it is not closed by that answer and keeps what was written since', async () => {
    const first = waiting<Channel>();
    const view = await show(form, { api: { createChannel: () => first.answer } });
    await press(view, 'Open it');
    await typeName(view, 'first');
    await press(view, 'Create channel');
    await escape();
    await press(view, 'Open it');
    write(view, 'Topic', 'Of the second');
    const at = view.world.history.stack.at(-1);
    await first.give(aChannel(IDS.deploys, 'first'));
    expect(view.getByRole('dialog')).toBeDefined();
    expect(field(view, 'Name').value).toBe('');
    expect(field(view, 'Topic').value).toBe('Of the second');
    expect(view.world.history.stack.at(-1)).toBe(at);
  });

  test('is one workspace’s and one person’s, and gone once they sign out', async () => {
    const other = { ...WORKSPACE, id: IDS.deploys, slug: 'other', name: 'Other' };
    const session = aSession();
    const api = {
      me: () =>
        Promise.resolve({
          ...session,
          memberships: [...session.memberships, { workspace: other, role: 'owner' as const }],
        }),
    } as Partial<Api>;
    const mine = await show(form, { api });
    await press(mine, 'Open it');
    await typeName(mine, 'mine');
    leave(mine);
    const there = await show(form, { api, slug: 'other' });
    await press(there, 'Open it');
    expect(field(there, 'Name').value).toBe('');
    leave(there);
    const again = await show(form, { api });
    await press(again, 'Open it');
    expect(field(again, 'Name').value).toBe('mine');
    leave(again);
    const them = await show(form, {
      api: { me: () => Promise.resolve({ ...session, user: { ...session.user, ...BOB } }) },
    });
    await press(them, 'Open it');
    expect(field(them, 'Name').value).toBe('');
    leave(them);
    personLeft();
    const after = await show(form, { api });
    await press(after, 'Open it');
    expect(field(after, 'Name').value).toBe('');
  });
});

describe('a channel group', () => {
  test('a new one opens again with its name, and after a lost answer is asked for under the same id', async () => {
    const ids: string[] = [];
    const lost = waiting<never>();
    const view = await show(
      <Door>
        {(open, onOpenChange) =>
          open && <ChannelGroupEditor open={open} onOpenChange={onOpenChange} />
        }
      </Door>,
      {
        api: {
          saveChannelGroup: (_, id, name) => {
            ids.push(id);
            return ids.length === 1 ? lost.answer : Promise.resolve({ id, name, collapsed: false });
          },
        },
      },
    );
    await press(view, 'Open it');
    write(view, 'Group name', 'Satış');
    await press(view, 'Create group');
    await escape();
    await lost.refuse(LOST);
    await press(view, 'Open it');
    expect(view.getByText(BACK)).toBeDefined();
    expect(field(view, 'Group name').value).toBe('Satış');
    await press(view, 'Create group');
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(ids[0] ?? '');
    expect(view.queryByRole('dialog')).toBeNull();
    await press(view, 'Open it');
    expect(field(view, 'Group name').value).toBe('');
  });

  test('a name being changed is there again, and says that it was changed meanwhile', async () => {
    const editor = (name: string): React.JSX.Element => (
      <ChannelGroupEditor
        open
        onOpenChange={() => undefined}
        group={{ id: IDS.deploys, name, collapsed: false }}
      />
    );
    const first = await show(editor('Sales'));
    write(first, 'Group name', 'Sales TR');
    leave(first);
    const again = await show(editor('Selling'));
    expect(field(again, 'Group name').value).toBe('Sales TR');
    expect(
      again.getByText(/The draft you closed is back\. Changed meanwhile: Group name/),
    ).toBeDefined();
    await press(again, 'Cancel');
    leave(again);
    const after = await show(editor('Selling'), {
      api: { saveChannelGroup: (_, id, name) => Promise.resolve({ id, name, collapsed: false }) },
    });
    expect(field(after, 'Group name').value).toBe('Selling');
    write(after, 'Group name', 'Satış');
    await press(after, /^(Save|Rename)/);
    leave(after);
    // Saved, it is no draft: a name somebody else gives it since is what is shown.
    const last = await show(editor('Field'));
    expect(field(last, 'Group name').value).toBe('Field');
    expect(last.queryByText(BACK)).toBeNull();
  });
});

describe('the answer to a press of an earlier opening does not close the one that is written in now', () => {
  test('a group', async () => {
    const saved = waiting<{ id: string; name: string; collapsed: boolean }>();
    const view = await show(
      <Door>
        {(open, onOpenChange) =>
          open && <ChannelGroupEditor open={open} onOpenChange={onOpenChange} />
        }
      </Door>,
      { api: { saveChannelGroup: () => saved.answer } },
    );
    await press(view, 'Open it');
    write(view, 'Group name', 'Satış');
    await press(view, 'Create group');
    await escape();
    await press(view, 'Open it');
    write(view, 'Group name', 'Depo');
    await saved.give({ id: IDS.deploys, name: 'Satış', collapsed: false });
    expect(field(view, 'Group name').value).toBe('Depo');
  });

  test('a report; Cancel lets its words go', async () => {
    const sent = waiting<{ id: string; createdAt: string }>();
    const view = await show(
      <Door>
        {(open, onOpenChange) => (
          <ReportDialog
            subject={{ person: BOB, message: aMessage(2) }}
            open={open}
            onOpenChange={onOpenChange}
          />
        )}
      </Door>,
      { api: { reportMessage: () => sent.answer } },
    );
    await press(view, 'Open it');
    await person().selectOptions(field(view, 'What is wrong?'), 'harassment');
    await press(view, 'Send report');
    await escape();
    await press(view, 'Open it');
    fireEvent.change(words(view), { target: { value: 'Another' } });
    await sent.give({ id: IDS.api, createdAt: WHEN });
    expect(words(view).value).toBe('Another');
    await press(view, 'Cancel');
    await press(view, 'Open it');
    expect(words(view).value).toBe('');
  });

  test('a bookmark', async () => {
    const added = waiting<Awaited<ReturnType<Api['addBookmark']>>>();
    const view = await show(<BookmarkBar channel={aChannel(IDS.api, 'any')} />, {
      api: { bookmarks: () => Promise.resolve([]), addBookmark: () => added.answer },
    });
    await press(view, 'Add a bookmark');
    write(view, 'Address', 'docs.example.com');
    await person().click(
      within(view.getByRole('dialog')).getByRole('button', { name: 'Add a bookmark' }),
    );
    await settle();
    await escape();
    await press(view, 'Add a bookmark');
    write(view, 'Address', 'other.example.com');
    await added.give({
      id: IDS.deploys,
      channelId: IDS.api,
      url: 'https://docs.example.com/',
      title: 'docs.example.com',
      createdAt: WHEN,
      createdBy: ALICE,
    } as never);
    expect(field(view, 'Address').value).toBe('other.example.com');
  });
});

test('a bookmark’s address and name are the channel’s, and a refused one stays', async () => {
  const api: Partial<Api> = {
    bookmarks: () => Promise.resolve([]),
    addBookmark: () => Promise.reject(LOST),
  };
  const bar = (id: string): React.JSX.Element => <BookmarkBar channel={aChannel(id, 'any')} />;
  const view = await show(bar(IDS.api), { api });
  const open = async (at: View): Promise<void> => {
    await person().click(at.getByRole('button', { name: 'Add a bookmark' }));
    await settle();
  };
  await open(view);
  write(view, 'Address', 'docs.example.com');
  write(view, /^Name/, 'Belgeler');
  await person().click(
    within(view.getByRole('dialog')).getByRole('button', { name: 'Add a bookmark' }),
  );
  await settle();
  await escape();
  await open(view);
  expect(view.getByText(BACK)).toBeDefined();
  expect(field(view, 'Address').value).toBe('docs.example.com');
  expect(field(view, /^Name/).value).toBe('Belgeler');
  leave(view);
  const other = await show(bar(IDS.deploys), { api });
  await open(other);
  expect(field(other, 'Address').value).toBe('');
  leave(other);
  const again = await show(bar(IDS.api), { api });
  await open(again);
  await press(again, 'Cancel');
  await open(again);
  expect(field(again, 'Address').value).toBe('');
});

test('a report keeps its reason beside its note, is about one message or one person, and a reason alone is no draft', async () => {
  const report = (
    subject: React.ComponentProps<typeof ReportDialog>['subject'],
  ): React.JSX.Element => (
    <Door>
      {(open, onOpenChange) => (
        <ReportDialog subject={subject} open={open} onOpenChange={onOpenChange} />
      )}
    </Door>
  );
  const about = { person: BOB, message: aMessage(2) };
  const view = await show(report(about));
  await press(view, 'Open it');
  await person().selectOptions(field(view, 'What is wrong?'), 'harassment');
  await escape();
  await press(view, 'Open it');
  expect(view.queryByText(BACK)).toBeNull();
  await person().selectOptions(field(view, 'What is wrong?'), 'harassment');
  fireEvent.change(view.getByRole('textbox'), { target: { value: 'Third time' } });
  await escape();
  leave(view);
  const person2 = await show(report({ person: BOB }));
  await press(person2, 'Open it');
  expect(words(person2).value).toBe('');
  leave(person2);
  const again = await show(report(about), {
    api: { reportMessage: () => Promise.resolve({ id: IDS.api, createdAt: WHEN }) },
  });
  await press(again, 'Open it');
  expect(again.getByText(BACK)).toBeDefined();
  expect(field(again, 'What is wrong?').value).toBe('harassment');
  expect(words(again).value).toBe('Third time');
  await press(again, 'Send report');
  await press(again, 'Open it');
  expect(words(again).value).toBe('');
  expect(field(again, 'What is wrong?').value).toBe('');
  fireEvent.change(words(again), { target: { value: 'Yanlış' } });
  await escape();
  await press(again, 'Open it');
  await press(again, 'Clear');
  expect(words(again).value).toBe('');
  expectFocusOn(field(again, 'What is wrong?'));
});

test('a bookmark’s address with a password in it is not kept, in either field, and is asked for again', async () => {
  const bar = <BookmarkBar channel={aChannel(IDS.api, 'api')} />;
  const api: Partial<Api> = { bookmarks: () => Promise.resolve([]) };
  const open = async (at: View): Promise<void> => {
    await person().click(at.getByRole('button', { name: 'Add a bookmark' }));
    await settle();
  };
  const view = await show(bar, { api });
  await open(view);
  write(view, 'Address', 'https://ayse:s3cret@docs.example.com');
  write(view, /^Name/, 'Belgeler https://ayse:s3cret@docs.example.com');
  await escape();
  await open(view);
  expect(field(view, 'Address').value).toBe('');
  expect(field(view, /^Name/).value).toBe('');
  expect(
    view.getByText(`${BACK}. Enter again, as secrets are not kept: Address and Name`),
  ).toBeDefined();
  write(view, 'Address', 'https://docs.example.com/@ayse');
  write(view, /^Name/, 'Belgeler');
  await escape();
  await open(view);
  expect(field(view, 'Address').value).toBe('https://docs.example.com/@ayse');
  expect(view.getByText(BACK)).toBeDefined();
});

describe('a channel’s name and topic', () => {
  test('come back with what was changed meanwhile said, and only what the person changed is sent', async () => {
    const sent: UpdateChannelRequest[] = [];
    const channel = aChannel(IDS.api, 'api', { topic: 'Old' });
    const view = await show(<NameAndTopic channel={channel} />);
    write(view, 'Topic', 'Mine');
    leave(view);
    const renamed = { ...channel, name: 'api-v2', topic: 'Theirs' };
    const again = await show(<NameAndTopic channel={renamed} />, {
      api: {
        updateChannel: (_, input) => {
          sent.push(input);
          return Promise.resolve({ ...renamed, topic: input.topic ?? null });
        },
      },
    });
    expect(field(again, 'Name').value).toBe('api-v2');
    expect(field(again, 'Topic').value).toBe('Mine');
    expect(again.getByText(/Changed meanwhile: Topic/)).toBeDefined();
    await press(again, 'Save');
    expect(sent).toEqual([{ topic: 'Mine' }]);
    leave(again);
    const after = await show(<NameAndTopic channel={{ ...renamed, topic: 'Mine' }} />);
    expect(after.queryByText(BACK)).toBeNull();
  });

  test('Clear shows what is saved', async () => {
    const channel = aChannel(IDS.api, 'api', { topic: 'Old' });
    const view = await show(<NameAndTopic channel={channel} />);
    write(view, 'Topic', 'Mine');
    leave(view);
    const again = await show(<NameAndTopic channel={channel} />);
    await press(again, 'Clear');
    expect(field(again, 'Topic').value).toBe('Old');
    expectFocusOn(field(again, 'Name'));
    leave(again);
    const after = await show(<NameAndTopic channel={channel} />);
    expect(field(after, 'Topic').value).toBe('Old');
  });
});

describe('a thread’s question and decision', () => {
  const kept = {
    version: 3,
    isQuestion: true,
    assigneeId: null,
    acceptedAnswer: null,
    decisionNote: 'Old note',
    decisionUrl: null,
  };
  const summary = { replyCount: 1, lastReplyAt: WHEN, resolvedAt: null, resolvedBy: null };
  const root = (knowledge: Partial<typeof kept> = {}): Message =>
    aMessage(1, { thread: { ...summary, knowledge: { ...kept, ...knowledge } } });
  const answer = aMessage(2, { content: 'Four seconds.' });
  const panel = (message: Message, replies: readonly Message[] = [answer]): React.JSX.Element => (
    <KnowledgePanel root={message} replies={replies} member />
  );
  const api: Partial<Api> = {
    channelMembers: () => Promise.resolve([{ user: ALICE, joinedAt: WHEN }]),
  };

  test('come back over what is saved now, name what was changed meanwhile, and are sent over it', async () => {
    const sent: SetKnowledgeRequest[] = [];
    const view = await show(panel(root()), { api });
    await press(view, 'Edit decision');
    write(view, 'Decision note', 'My note');
    leave(view);
    const now = root({
      version: 4,
      decisionNote: 'Their note',
      decisionUrl: 'https://a.test/' as never,
    });
    const again = await show(panel(now), {
      api: {
        ...api,
        setKnowledge: (_, input) => {
          sent.push(input);
          return Promise.resolve(now);
        },
      },
    });
    await press(again, 'Edit decision');
    expect(field(again, 'Decision note').value).toBe('My note');
    expect(field(again, 'Related link').value).toBe('https://a.test/');
    expect(again.getByText(/back\. Changed meanwhile: Decision note/)).toBeDefined();
    await press(again, 'Save decision');
    expect(sent).toEqual([
      {
        version: 4,
        isQuestion: true,
        assigneeId: null,
        acceptedAnswerId: null,
        decisionNote: 'My note',
        decisionUrl: 'https://a.test/',
      },
    ]);
    await press(again, 'Edit decision');
    expect(again.queryByText(BACK)).toBeNull();
  });

  test('a link with a password in it is not kept, and is asked for again', async () => {
    const view = await show(panel(root()), { api });
    await press(view, 'Edit decision');
    write(view, 'Related link', 'https://ayse:s3cret@docs.example.com');
    leave(view);
    const again = await show(panel(root()), { api });
    await press(again, 'Edit decision');
    expect(field(again, 'Related link').value).toBe('');
    expect(
      again.getByText(`${BACK}. Enter again, as secrets are not kept: Related link`),
    ).toBeDefined();
  });

  test('an answer chosen and deleted since is neither shown nor sent; Cancel lets the rest go', async () => {
    const sent: SetKnowledgeRequest[] = [];
    const view = await show(panel(root()), { api });
    await press(view, 'Edit decision');
    await person().selectOptions(field(view, 'Selected answer'), answer.id);
    write(view, 'Decision note', 'My note');
    leave(view);
    const gone = [{ ...answer, deletedAt: WHEN }];
    const again = await show(panel(root(), gone), {
      api: {
        ...api,
        setKnowledge: (_, input) => {
          sent.push(input);
          return Promise.reject(LOST);
        },
      },
    });
    await press(again, 'Edit decision');
    expect(field(again, 'Selected answer').value).toBe('');
    await press(again, 'Save decision');
    expect(sent.map((each) => each.acceptedAnswerId)).toEqual([null]);
    expect(field(again, 'Decision note').value).toBe('My note');
    await press(again, 'Cancel');
    await press(again, 'Edit decision');
    expect(field(again, 'Decision note').value).toBe('Old note');
  });
});

test('an owner who has left the channel is neither shown nor sent, saved or chosen, and is to be chosen again', async () => {
  const sent: SetKnowledgeRequest[] = [];
  const knowledge = {
    version: 3,
    isQuestion: true,
    assigneeId: null as string | null,
    acceptedAnswer: null,
    decisionNote: '',
    decisionUrl: null,
  };
  const panel = (owner: string | null, replies: readonly Message[] = []): React.JSX.Element => (
    <KnowledgePanel
      root={aMessage(1, {
        thread: {
          replyCount: 1,
          lastReplyAt: WHEN,
          resolvedAt: null,
          resolvedBy: null,
          knowledge: { ...knowledge, assigneeId: owner },
        },
      })}
      replies={replies}
      member
    />
  );
  const api = (members: readonly (typeof ALICE)[]): Partial<Api> => ({
    channelMembers: (): ReturnType<Api['channelMembers']> =>
      Promise.resolve(members.map((user) => ({ user, joinedAt: WHEN }))),
    setKnowledge: (_, input): ReturnType<Api['setKnowledge']> => {
      sent.push(input);
      return Promise.reject(LOST);
    },
  });
  const answer = aMessage(2, { content: 'Four seconds.' });
  const view = await show(panel(ALICE.id, [answer]), { api: api([ALICE, BOB]) });
  await press(view, /decision/i);
  await person().selectOptions(field(view, 'Responsible person'), BOB.id);
  await person().selectOptions(field(view, 'Selected answer'), answer.id);
  leave(view);
  const again = await show(panel(ALICE.id), { api: api([ALICE]) });
  await press(again, /decision/i);
  expect(field(again, 'Responsible person').value).toBe(ALICE.id);
  expect(
    again.getByText(`${BACK}. Choose again: Responsible person and Selected answer`),
  ).toBeDefined();
  await press(again, 'Save decision');
  leave(again);
  // The one saved has left too.
  const later = await show(panel(ALICE.id), { api: api([]) });
  await press(later, /decision/i);
  expect(field(later, 'Responsible person').value).toBe('');
  await press(later, 'Save decision');
  expect(sent.map(({ assigneeId }) => assigneeId)).toEqual([ALICE.id, null]);
});

describe('GitHub work of a thread', () => {
  const root = aMessage(1, {
    content: 'How should the retry back off?',
    thread: { replyCount: 0, lastReplyAt: null, resolvedAt: null, resolvedBy: null },
  });
  const github: Partial<Api> = {
    githubApp: () =>
      Promise.resolve({
        available: true,
        installation: {
          accountLogin: 'acme',
          accountType: 'Organization',
          suspended: false,
          connectedAt: WHEN,
        },
        authorization: { login: 'ayse-dev' },
      }),
    githubRepositories: () =>
      Promise.resolve({ repositories: [{ id: 77, fullName: 'acme/api', private: true }] }),
  };
  const panel = <GitHubWorkPanel root={root} member channelIsPublic={false} />;
  const tick = (view: View): HTMLInputElement => view.getByRole('checkbox') as HTMLInputElement;

  test('an issue’s words come back, the tick that lets them out is asked for again, and a request GitHub did not answer goes under its id', async () => {
    const sent: CreateGitHubIssueRequest[] = [];
    const refused: GitHubIssueOutcome = { status: 'refused', reason: 'not-created' };
    const answers: GitHubIssueOutcome[] = [{ status: 'unknown' }, refused, { status: 'unknown' }];
    const api: Partial<Api> = {
      ...github,
      createGitHubIssue: (_, input) => {
        sent.push(input);
        return Promise.resolve(answers.shift() ?? refused);
      },
    };
    const view = await show(panel, { api });
    await press(view, 'Create GitHub issue…');
    write(view, 'Title', 'Back off with jitter');
    await person().click(tick(view));
    await escape();
    await press(view, 'Create GitHub issue…');
    expect(field(view, 'Title').value).toBe('Back off with jitter');
    expect(tick(view).checked).toBe(false);
    expect(view.getByText(/back\. Choose again: /)).toBeDefined();
    expect(view.getByRole('button', { name: 'Create issue' }).hasAttribute('disabled')).toBe(true);
    await person().click(tick(view));
    await press(view, 'Create issue');
    leave(view);

    const again = await show(panel, { api });
    await press(again, 'Create GitHub issue…');
    expect(field(again, 'Title').disabled).toBe(true);
    expect(again.queryByText(/The draft you closed is back/)).toBeNull();
    await press(again, 'Check again');
    expect(sent).toHaveLength(2);
    expect(sent[1]?.clientRequestId).toBe(sent[0]?.clientRequestId ?? '');
    expect(sent[1]?.copyPrivateText).toBe(true);
    // Known at last, and refused: other words are another request.
    write(again, 'Title', 'Other words');
    await person().click(tick(again));
    await press(again, 'Create issue');
    expect(sent[2]?.title).toBe('Other words');
    expect(sent[2]?.clientRequestId).not.toBe(sent[0]?.clientRequestId ?? '');
    leave(again);

    const later = await show(panel, { api });
    await press(later, 'Create GitHub issue…');
    await press(later, 'Check again');
    expect(sent).toHaveLength(4);
    expect(sent[3]?.clientRequestId).toBe(sent[2]?.clientRequestId ?? '');
  });

  /** A server that holds each id with the words it first had, as ours does. */
  const holding = (
    answer: (input: CreateGitHubIssueRequest, times: number) => GitHubIssueOutcome | Error,
  ): { readonly api: Partial<Api>; readonly sent: CreateGitHubIssueRequest[] } => {
    const sent: CreateGitHubIssueRequest[] = [];
    const held = new Map<string, string>();
    return {
      sent,
      api: {
        ...github,
        createGitHubIssue: (_, input): ReturnType<Api['createGitHubIssue']> => {
          sent.push(input);
          const words = JSON.stringify(input);
          if ((held.get(input.clientRequestId) ?? words) !== words)
            return Promise.reject(new ApiError(409, 'GITHUB_REQUEST_CONFLICT', 'Other words.'));
          held.set(input.clientRequestId, words);
          const outcome = answer(input, sent.length);
          return outcome instanceof Error ? Promise.reject(outcome) : Promise.resolve(outcome);
        },
      },
    };
  };
  const open = (message = root): React.JSX.Element => (
    <GitHubWorkPanel root={message} member channelIsPublic />
  );
  const decided = {
    ...root,
    thread: {
      ...root.thread,
      knowledge: {
        version: 1,
        isQuestion: true,
        assigneeId: null,
        acceptedAnswer: null,
        decisionNote: 'Decided since',
        decisionUrl: null,
      },
    },
  } as Message;

  test('an issue refused for good, closed and corrected is another request; the same words after that too', async () => {
    const { api, sent } = holding(() => ({ status: 'refused', reason: 'not-created' }));
    const view = await show(open(), { api });
    await press(view, 'Create GitHub issue…');
    write(view, 'Title', 'Bad');
    await press(view, 'Create issue');
    for (const title of ['Good', 'Good']) {
      await escape();
      await press(view, 'Create GitHub issue…');
      write(view, 'Title', title);
      await press(view, 'Create issue');
      expect(view.queryByText(/Other words/)).toBeNull();
    }
    expect(sent.map(({ title }) => title)).toEqual(['Bad', 'Good', 'Good']);
    expect(new Set(sent.map(({ clientRequestId }) => clientRequestId)).size).toBe(3);
  });

  for (const [what, outcome, again] of [
    ['GitHub has not answered', { status: 'unknown' }, 'Check again'],
    ['whose answer was lost', LOST, 'Create issue'],
  ] as const)
    test(`a request ${what} is sent again as it was, though a decision was saved since`, async () => {
      const { api, sent } = holding(() => outcome);
      const view = await show(open(), { api });
      await press(view, 'Create GitHub issue…');
      await press(view, 'Create issue');
      leave(view);
      const later = await show(open(decided), { api });
      await press(later, 'Create GitHub issue…');
      expect(field(later, 'Description').value).not.toContain('Decided since');
      await press(later, again);
      expect(sent).toHaveLength(2);
      expect(sent[1]).toEqual(sent[0]);
    });

  test('an id this server holds for another request is given up: the next press is one of its own', async () => {
    let times = 0;
    const { api, sent } = holding(() => {
      times += 1;
      return times === 1
        ? new ApiError(409, 'GITHUB_REQUEST_CONFLICT', 'Taken.')
        : { status: 'refused', reason: 'not-created' };
    });
    const view = await show(open(), { api });
    await press(view, 'Create GitHub issue…');
    await press(view, 'Create issue');
    await press(view, /Create issue|Try again/);
    expect(sent[1]?.title).toBe(sent[0]?.title ?? '');
    expect(sent[1]?.clientRequestId).not.toBe(sent[0]?.clientRequestId ?? '');
  });

  test('after a lost answer, other words are another request, and the first ones put back the first', async () => {
    const { api, sent } = holding(() => LOST);
    const view = await show(open(), { api });
    await press(view, 'Create GitHub issue…');
    for (const title of ['Bir', 'İki', 'Bir']) {
      write(view, 'Title', title);
      await press(view, /Create issue|Try again/);
    }
    const [first, second, third] = sent.map(({ clientRequestId }) => clientRequestId);
    expect(second).not.toBe(first ?? '');
    // The last request sent is the one that is held: "Bir" is asked for a second time as another.
    expect(third).not.toBe(second ?? '');
    write(view, 'Title', 'Üç');
    write(view, 'Title', 'Bir');
    await press(view, /Create issue|Try again/);
    expect(sent[3]?.clientRequestId).toBe(third ?? '');
  });

  test('a repository that is not offered any more is to be chosen again, and Clear gives the first', async () => {
    const two = [
      { id: 77, fullName: 'acme/api', private: true },
      { id: 78, fullName: 'acme/web', private: true },
    ];
    const offering = (repositories: typeof two): Partial<Api> => ({
      ...github,
      githubRepositories: (): ReturnType<Api['githubRepositories']> =>
        Promise.resolve({ repositories }),
    });
    const view = await show(open(), { api: offering(two) });
    await press(view, 'Create GitHub issue…');
    await person().selectOptions(field(view, 'Repository'), '78');
    write(view, 'Title', 'Mine');
    leave(view);
    const again = await show(open(), { api: offering(two.slice(0, 1)) });
    await press(again, 'Create GitHub issue…');
    const isOff = (): boolean =>
      again.getByRole('button', { name: 'Create issue' }).hasAttribute('disabled');
    expect(field(again, 'Repository').value).toBe('');
    expect(again.getByText(`${BACK}. Choose again: Repository`)).toBeDefined();
    expect(isOff()).toBe(true);
    expect(again.queryByRole('region', { name: 'What will be created' })).toBeNull();
    await press(again, 'Clear');
    expect(field(again, 'Repository').value).toBe('77');
    expect(field(again, 'Title').value).toBe('How should the retry back off?');
    expect(isOff()).toBe(false);
  });

  test('Cancel lets an issue’s words go', async () => {
    const view = await show(open(), { api: github });
    await press(view, 'Create GitHub issue…');
    write(view, 'Title', 'Mine');
    await press(view, 'Cancel');
    await press(view, 'Create GitHub issue…');
    expect(field(view, 'Title').value).toBe('How should the retry back off?');
  });

  test('a created issue leaves nothing behind', async () => {
    const link = {
      id: IDS.api,
      repository: 'acme/api',
      kind: 'issue',
      number: 12,
      title: 'Mine',
      state: 'open',
      origin: 'created',
      url: 'https://github.com/acme/api/issues/12',
    } as const;
    const view = await show(panel, {
      api: { ...github, createGitHubIssue: () => Promise.resolve({ status: 'created', link }) },
    });
    await press(view, 'Create GitHub issue…');
    write(view, 'Title', 'Mine');
    await person().click(tick(view));
    await press(view, 'Create issue');
    expect(field(view, 'Title').value).toBe('Mine');
    await escape();
    await press(view, 'Create GitHub issue…');
    expect(field(view, 'Title').value).toBe('How should the retry back off?');
    expect(view.queryByText(BACK)).toBeNull();
  });

  test('an address being linked comes back; Cancel lets it go', async () => {
    const link = (
      <Door>
        {(open, onOpenChange) =>
          open && (
            <GitHubLinkDialog
              rootId={root.id}
              channelId={root.channelId}
              onClose={() => {
                onOpenChange(false);
              }}
            />
          )
        }
      </Door>
    );
    const view = await show(link, { api: github });
    await press(view, 'Open it');
    const address = (): HTMLInputElement => view.getByRole('textbox') as HTMLInputElement;
    fireEvent.change(address(), { target: { value: 'https://github.com/acme/api/issues/1' } });
    await escape();
    await press(view, 'Open it');
    expect(view.getByText(BACK)).toBeDefined();
    expect(address().value).toBe('https://github.com/acme/api/issues/1');
    await press(view, 'Cancel');
    await press(view, 'Open it');
    expect(address().value).toBe('');
    fireEvent.change(address(), { target: { value: 'https://github.com/acme/api/issues/2' } });
    await escape();
    await press(view, 'Open it');
    await press(view, 'Clear');
    expect(address().value).toBe('');
    expectFocusOn(address());
    fireEvent.change(address(), {
      target: { value: 'https://ghp_s3cret@github.com/acme/api/issues/2' },
    });
    await escape();
    await press(view, 'Open it');
    expect(address().value).toBe('');
    expect(view.getByText(/^The draft you closed is back\. Enter again, as secrets/)).toBeDefined();
  });
});

describe('what a channel hears from and tells', () => {
  const channel = aChannel(IDS.api, 'api');
  const none: Partial<Api> = {
    incomingWebhooks: () => Promise.resolve([]),
    outgoingWebhooks: () => Promise.resolve([]),
    githubFeeds: () => Promise.resolve([]),
  };

  for (const [what, label, form] of [
    ['its topic', 'Topic', (of: Channel): React.JSX.Element => <NameAndTopic channel={of} />],
    [
      'an outgoing webhook',
      'Webhook name',
      (of: Channel): React.JSX.Element => <OutgoingWebhooks channelId={of.id} />,
    ],
    [
      'an incoming webhook',
      'Posts as',
      (of: Channel): React.JSX.Element => <IncomingWebhooks channel={of} />,
    ],
    ['a feed', 'Repository', (of: Channel): React.JSX.Element => <GitHubFeeds channel={of} />],
  ] as const)
    test(`${what} begun in one channel is not in another`, async () => {
      const view = await show(form(channel), { api: none });
      write(view, label, 'Mine');
      leave(view);
      const other = await show(form(aChannel(IDS.deploys, 'deploys')), { api: none });
      expect(field(other, label).value).toBe('');
      expect(other.queryByText(BACK)).toBeNull();
      leave(other);
      const again = await show(form(channel), { api: none });
      expect(field(again, label).value).toBe('Mine');
    });

  test('an outgoing webhook and a feed that were made leave nothing for the next', async () => {
    const forms = (
      <>
        <OutgoingWebhooks channelId={channel.id} />
        <GitHubFeeds channel={channel} />
      </>
    );
    const view = await show(forms, {
      api: {
        ...none,
        createOutgoingWebhook: () =>
          Promise.resolve({ webhook: { id: IDS.deploys }, secret: 's' } as never),
        connectGitHubFeed: () =>
          Promise.resolve({ feed: { id: IDS.deploys }, secret: 's' } as never),
      },
    });
    write(view, 'Webhook name', 'CI');
    write(view, 'Destination HTTPS URL', 'https://hooks.example.com/a');
    await person().click(view.getByLabelText('Thread resolved'));
    write(view, 'Repository', 'acme/api');
    for (const label of ['Webhook name', 'Repository']) {
      const made = field(view, label).form;
      if (made === null) throw new Error('no form');
      fireEvent.submit(made);
      await settle();
    }
    leave(view);
    const after = await show(forms, { api: none });
    expect(field(after, 'Webhook name').value).toBe('');
    expect(field(after, 'Repository').value).toBe('');
    expect(after.queryByText(BACK)).toBeNull();
  });

  test('an outgoing webhook keeps its name and events; its address never, and says so in both languages', async () => {
    const api: Partial<Api> = { outgoingWebhooks: () => Promise.resolve([]) };
    const form = <OutgoingWebhooks channelId={channel.id} />;
    const view = await show(form, { api });
    write(view, 'Webhook name', 'CI');
    write(view, 'Destination HTTPS URL', 'https://hooks.example.com/T0/s3cret');
    await person().click(view.getByLabelText('Thread resolved'));
    leave(view);
    const again = await show(form, { api });
    expect(field(again, 'Webhook name').value).toBe('CI');
    expect(field(again, 'Destination HTTPS URL').value).toBe('');
    expect(field(again, 'Thread resolved').checked).toBe(true);
    expect(
      again.getByText(`${BACK}. Enter again, as secrets are not kept: Destination HTTPS URL`),
    ).toBeDefined();
    write(again, 'Destination HTTPS URL', 'https://hooks.example.com/again');
    expect(again.getByText(BACK)).toBeDefined();
    leave(again);
    const turkish = await show(form, { api, locale: 'tr' });
    expect(
      turkish.getByText(
        'Kapattığınız taslak geri geldi. Yeniden yazın, gizli bilgi saklanmaz: Hedef HTTPS adresi',
      ),
    ).toBeDefined();
    await press(turkish, 'Temizle');
    leave(turkish);
    const after = await show(form, { api });
    expect(field(after, 'Webhook name').value).toBe('');
  });

  test('an address pasted into a name or a repository is not kept, for it may hold a token, and is asked for again', async () => {
    const api: Partial<Api> = {
      outgoingWebhooks: () => Promise.resolve([]),
      incomingWebhooks: () => Promise.resolve([]),
      githubFeeds: () => Promise.resolve([]),
    };
    const forms = (
      <>
        <OutgoingWebhooks channelId={channel.id} />
        <IncomingWebhooks channel={channel} />
        <GitHubFeeds channel={channel} />
      </>
    );
    const labels = ['Webhook name', 'Posts as', 'Repository'];
    const view = await show(forms, { api });
    for (const label of labels) write(view, label, 'https://hooks.example.com/T0/s3cret');
    leave(view);
    const again = await show(forms, { api });
    for (const label of labels) {
      expect(field(again, label).value).toBe('');
      expect(
        again.getByText(`${BACK}. Enter again, as secrets are not kept: ${label}`),
      ).toBeDefined();
    }
    // Typed again and taken out again, it is asked for no more.
    write(again, 'Repository', 'acme/api');
    write(again, 'Repository', '');
    leave(again);
    const last = await show(forms, { api });
    expect(last.queryByText(/not kept: Repository$/)).toBeNull();
    expect(last.getByText(/not kept: Posts as$/)).toBeDefined();
  });

  test('an incoming webhook’s name and a feed’s repository come back; made, neither does', async () => {
    const api: Partial<Api> = {
      incomingWebhooks: () => Promise.resolve([]),
      githubFeeds: () => Promise.resolve([]),
    };
    const forms = (
      <>
        <IncomingWebhooks channel={channel} />
        <GitHubFeeds channel={channel} />
      </>
    );
    const view = await show(forms, { api });
    write(view, 'Posts as', 'Grafana');
    write(view, 'Repository', 'acme/api');
    leave(view);
    const again = await show(forms, {
      api: {
        ...api,
        createIncomingWebhook: () =>
          Promise.resolve({
            webhook: {
              id: IDS.deploys,
              channelId: channel.id,
              name: 'Grafana',
              createdBy: ALICE,
              createdAt: WHEN,
              lastUsedAt: null,
            },
            path: '/api/webhooks/incoming/x/y',
          }),
      },
    });
    expect(again.getAllByText(BACK)).toHaveLength(2);
    expect(field(again, 'Repository').value).toBe('acme/api');
    await press(again, 'Make webhook');
    await press(again, 'Done');
    leave(again);
    const after = await show(forms, { api });
    expect(field(after, 'Posts as').value).toBe('');
    expect(field(after, 'Repository').value).toBe('acme/api');
    await press(after, 'Clear');
    expect(field(after, 'Repository').value).toBe('');
    expectFocusOn(field(after, 'Repository'));
    write(after, 'Posts as', 'Nagios');
    leave(after);
    const last = await show(forms, { api });
    await press(last, 'Clear');
    expect(field(last, 'Posts as').value).toBe('');
    expectFocusOn(field(last, 'Posts as'));
  });
});

test('a search’s name comes back; saved again after a lost answer it is the same one, and another search never goes over it', async () => {
  const sent: { readonly id: string; readonly input: SaveSearchRequest }[] = [];
  const api: Partial<Api> = {
    savedSearches: () => Promise.resolve({ data: [], nextCursor: null }),
    saveSearch: (_, id, input) => {
      sent.push({ id, input });
      return sent.length < 3
        ? Promise.reject(LOST)
        : Promise.resolve({ id, ...input, createdAt: WHEN });
    },
  };
  const searches = (q: string): React.JSX.Element => <SavedSearches criteria={{ q }} active />;
  const open = async (q: string): Promise<View> => {
    const view = await show(searches(q), { api });
    await press(view, 'Saved searches');
    return view;
  };
  const view = await open('retry');
  write(view, 'Search name', 'Retries');
  await press(view, 'Save this search');
  leave(view);
  const same = await open('retry');
  expect(field(same, 'Search name').value).toBe('Retries');
  await press(same, 'Save this search');
  expect(same.getByRole('alert')).toBeDefined();
  leave(same);
  const other = await open('quota');
  await press(other, 'Save this search');
  const [first, second, third] = sent;
  expect(second?.id).toBe(first?.id ?? '');
  expect(third?.id).not.toBe(first?.id ?? '');
  expect(field(other, 'Search name').value).toBe('');
  // Saved: the same search under another name is another one.
  write(other, 'Search name', 'Quotas');
  await press(other, 'Save this search');
  expect(sent[3]?.id).not.toBe(third?.id ?? '');
  write(other, 'Search name', 'Yanlış');
  leave(other);
  const last = await open('quota');
  await press(last, 'Clear');
  expect(field(last, 'Search name').value).toBe('');
  expectFocusOn(field(last, 'Search name'));
});

test('Clear lets go why a search was not saved too', async () => {
  const api: Partial<Api> = {
    savedSearches: () => Promise.resolve({ data: [], nextCursor: null }),
    saveSearch: () => Promise.reject(LOST),
  };
  const searches = <SavedSearches criteria={{ q: 'retry' }} active />;
  const first = await show(searches, { api });
  await press(first, 'Saved searches');
  write(first, 'Search name', 'Retries');
  leave(first);
  const again = await show(searches, { api });
  await press(again, 'Saved searches');
  await press(again, 'Save this search');
  expect(again.getByRole('alert')).toBeDefined();
  await press(again, 'Clear');
  expect(again.queryAllByRole('alert').length).toBe(0);
});
