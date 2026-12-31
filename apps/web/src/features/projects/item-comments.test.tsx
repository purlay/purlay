/**
 * An item's comment composer: a person picked after `@` goes in where the caret was, and what is typed right after the pick
 * follows it in order, however fast; the people offered for what was typed put a name that starts with it first, Turkish
 * letters read as Turkish.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { useState } from 'react';
import { act, fireEvent, within } from '@testing-library/react';
import {
  WORK_ITEM_COMMENT_MAX,
  type WorkItemComment,
  type WorkItemCommentPage,
  type WorkspaceMember,
} from '@purlay/types';
import type { Api } from '../../data/api';
import { createActions } from '../../data/actions';
import type { ClientStorage } from '../../data/browser-storage';
import { ApiError } from '../../data/errors';
import { keys } from '../../data/keys';
import { personLeft } from '../../lib/page-person';
import { installDom } from '../../testing/dom';
import { expectFocusOn } from '../../testing/focus';
import { anApi } from '../../testing/fake-api';
import { memoryStorage } from '../../testing/fakes';
import { IDS, NO_PROFILE, WHEN, aSession, aSignedInApi, aUser } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import { giveToWaiting } from '../../ui/ask-for-focus';
import { SessionGate } from '../session/session';
import { WorkspaceScopeProvider } from '../shell/workspace';
import ItemComments, { rankedMembers, useLandedComment } from './item-comments';
import { WorkToaster } from './parts/work-toast';

installDom();

/**
 * The browser's storage, one for each test and the same across its draws: a draw after an unmount is the page drawn again,
 * as after a reload. A comment being written is kept there, so one test's words are not the next one's.
 */
let storage: ReturnType<typeof memoryStorage> = memoryStorage();
afterEach(() => {
  storage = memoryStorage();
  personLeft();
});

/** The Projects toasts live in one store for the whole run: each said here is taken away, so the next file starts with none. */
const clearToasts = async (): Promise<void> => {
  for (const toast of document.querySelectorAll('[aria-live="polite"] > div'))
    fireEvent.keyDown(toast, { key: 'Escape' });
  await settle();
};

const ITEM = '0199155c-9001-7b7f-8c11-2a4d3f9e1b70';
const CAGLA = aUser('cagla', '00000000-0000-4000-8000-0000000000f1');
const DOGANCAN = aUser('dogancan', IDS.me);
const member = (user: typeof CAGLA, displayName: string): WorkspaceMember => ({
  user: { ...user, displayName },
  role: 'member',
  joinedAt: WHEN,
  profile: NO_PROFILE,
});
const MEMBERS: readonly WorkspaceMember[] = [
  member(DOGANCAN, 'Doğancan Yılmaz'),
  member(CAGLA, 'Çağla Demir'),
];

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 5; turn += 1)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
};

/** Lets every frame the page asked for run, as a pause after typing would. */
const frames = async (): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
};

describe('the comment composer', () => {
  test('what is typed right after picking a person lands after the name, in order, its first space not doubled', async () => {
    const sent: string[] = [];
    const view = await renderApp(
      <SessionGate>
        <WorkspaceScopeProvider slug="acme" notFound={<p>missing</p>}>
          <ItemComments
            itemId={ITEM}
            members={MEMBERS}
            people={MEMBERS.map((each) => each.user)}
            created={null}
            archived={false}
          />
          <WorkToaster />
        </WorkspaceScopeProvider>
      </SessionGate>,
      {
        api: aSignedInApi({
          itemComments: () => Promise.resolve({ data: [], nextCursor: null }),
          createComment: (_workspace, _item, body) => {
            sent.push(body);
            return Promise.reject(new Error('stop here'));
          },
        }),
      },
    );
    await settle();
    // Typed without a pause: no frame runs between the keys.
    const fast = person();
    const field = view.getByRole('textbox', { name: 'Comment' });
    // A text box that opens a list, as Chat's: a `textarea` may not carry `combobox` (D-110 §8, #3049).
    expect(field.getAttribute('aria-haspopup')).toBe('listbox');
    await fast.type(field, 'Merhaba @ça');
    await fast.keyboard('{Enter} ş');
    // The frame the pick asked for comes only now, after the first keys typed past it.
    await frames();
    await fast.keyboard('una bakar mısınız?');
    expect((field as HTMLTextAreaElement).value).toBe('Merhaba @Çağla Demir şuna bakar mısınız?');
    await fast.keyboard('{Enter}');
    await settle();
    expect(sent).toEqual([`Merhaba <@${CAGLA.id}> şuna bakar mısınız?`]);
    await clearToasts();
  });

  test('the answer to a comment takes no focus from a window opened while it was on its way', async () => {
    const answer = Promise.withResolvers<never>();
    const view = await renderApp(
      <SessionGate>
        <WorkspaceScopeProvider slug="acme" notFound={<p>missing</p>}>
          <ItemComments
            itemId={ITEM}
            members={MEMBERS}
            people={[]}
            created={null}
            archived={false}
          />
          <WorkToaster />
        </WorkspaceScopeProvider>
      </SessionGate>,
      {
        api: aSignedInApi({
          itemComments: () => Promise.resolve({ data: [], nextCursor: null }),
          createComment: async () => await answer.promise,
        }),
      },
    );
    await settle();
    const user = person();
    const box = view.getByRole('textbox', { name: 'Comment' });
    await user.type(box, 'Hello');
    await user.keyboard('{Enter}');
    const over = document.body.appendChild(document.createElement('div'));
    over.setAttribute('role', 'dialog');
    over.dataset['state'] = 'open';
    const field = over.appendChild(document.createElement('input'));
    field.focus();
    await act(async () => {
      answer.reject(new Error('stop here'));
      await settle();
    });
    expectFocusOn(field);
    over.remove();
    act(giveToWaiting);
    expectFocusOn(box);
    await clearToasts();
  });
});

describe('a comment sent', () => {
  test('has the list of what the person follows read again, as whoever comments follows the item (D-532)', async () => {
    const view = await drawComments({
      itemComments: () => Promise.resolve(page([])),
      createComment: () => Promise.resolve(aComment(1, { authorId: DOGANCAN.id })),
    });
    const { client } = view.world;
    const following = keys.myWorkList(IDS.workspace, 'following', 'open');
    client.setQueryData(following, { pages: [], pageParams: [] });
    await person().type(view.getByRole('textbox', { name: 'Comment' }), 'Tamam');
    await person().keyboard('{Enter}');
    await settle();
    expect(client.getQueryState(following)?.isInvalidated).toBe(true);
  });
});

describe('the people offered after @', () => {
  test('a name that starts with what was typed comes first, Turkish letters as Turkish', () => {
    expect(rankedMembers(MEMBERS, 'ça').map((each) => each.user.displayName)).toEqual([
      'Çağla Demir',
      'Doğancan Yılmaz',
    ]);
  });

  test('a surname or a username that starts with it comes before a name that only holds it', () => {
    const many = [
      member(aUser('zeynep', IDS.alice), 'Zeynep Kaçar'),
      member(aUser('dem', IDS.bob), 'Ali Veli'),
      ...MEMBERS,
    ];
    expect(rankedMembers(many, 'dem').map((each) => each.user.displayName)).toEqual([
      'Ali Veli',
      'Çağla Demir',
    ]);
    expect(rankedMembers(many, 'ka').map((each) => each.user.displayName)).toEqual([
      'Zeynep Kaçar',
    ]);
  });

  test('folded letters still match: "cag" finds Çağla, "I" finds a dotted ı', () => {
    expect(rankedMembers(MEMBERS, 'cag').map((each) => each.user.displayName)).toEqual([
      'Çağla Demir',
    ]);
    expect(rankedMembers(MEMBERS, 'yil').map((each) => each.user.displayName)).toEqual([
      'Doğancan Yılmaz',
    ]);
  });

  test('nothing typed yet offers everyone in their order, no more than six', () => {
    const seven = Array.from({ length: 7 }, (_, at) =>
      member(
        aUser(`p${String(at)}`, `00000000-0000-4000-8000-00000000010${String(at)}`),
        `P ${String(at)}`,
      ),
    );
    expect(rankedMembers(seven, '')).toHaveLength(6);
    expect(rankedMembers(seven, '')[0]?.user.displayName).toBe('P 0');
  });
});

const commentId = (n: number): string =>
  `0199155c-${(0x9500 + n).toString(16)}-7b7f-8c11-2a4d3f9e1b70`;
const aComment = (n: number, over: Partial<WorkItemComment> = {}): WorkItemComment => ({
  id: commentId(n),
  itemId: ITEM,
  kind: 'comment',
  authorId: CAGLA.id,
  body: `Yorum ${String(n)}`,
  createdAt: '2026-11-30T10:00:00.000Z',
  editedAt: null,
  ...over,
});

/** The comments of an item, with the endpoints a test answers; any it does not refuses by name. */
const drawComments = async (
  over: Partial<Api> = {},
  created: Parameters<typeof ItemComments>[0]['created'] = null,
  archived = false,
  kept: ClientStorage | null = storage,
): Promise<Awaited<ReturnType<typeof renderApp>>> => {
  const view = await renderApp(
    <SessionGate>
      <WorkspaceScopeProvider slug="acme" notFound={<p>missing</p>}>
        <ItemComments
          itemId={ITEM}
          members={MEMBERS}
          people={MEMBERS.map((each) => each.user)}
          created={created}
          archived={archived}
        />
        <WorkToaster />
      </WorkspaceScopeProvider>
    </SessionGate>,
    { api: aSignedInApi(over), storage: kept },
  );
  await settle();
  return view;
};

const page = (data: WorkItemComment[], nextCursor: string | null = null): WorkItemCommentPage => ({
  data,
  nextCursor,
});

describe('the comments', () => {
  test('a reference in a comment is the item’s chip, among its mentions and links; one it may not see is “Unavailable”', async () => {
    const target = '0199155c-9001-7b7f-8c11-2a4d3f9e1b71';
    const gone = '0199155c-9001-7b7f-8c11-2a4d3f9e1b72';
    const asked: (readonly string[])[] = [];
    const view = await drawComments({
      me: () => Promise.resolve({ ...aSession(), modules: ['chat', 'projects'] }),
      itemComments: () =>
        Promise.resolve(
          page([
            aComment(1, {
              body: `<@${DOGANCAN.id}> bak [WEB-12](purlay:item/${target}) ve [HR-4](purlay:item/${gone}): https://example.test/x`,
            }),
          ]),
        ),
      referencedItems: (_workspace, ids) => {
        asked.push(ids);
        return Promise.resolve([
          {
            id: target,
            key: 'WEB-12',
            title: 'Girişi düzelt',
            state: 'open',
            statusName: 'Sürüyor',
            statusTone: 'blue',
            statusGlyph: 'half',
            assigneeId: null,
            dueOn: null,
            projectId: null,
            projectName: null,
            archived: false,
          },
        ]);
      },
    });
    const list = within(view.getByRole('list', { name: 'Comments' }));
    expect(asked).toEqual([[target, gone]]);
    expect(list.getByRole('link', { name: 'WEB-12, Girişi düzelt, Sürüyor' })).toBeDefined();
    expect(list.getByText('@Doğancan Yılmaz')).toBeDefined();
    expect(list.getByRole('link', { name: 'https://example.test/x' })).toBeDefined();
    const unavailable = view.container.querySelector('[data-item-reference="unavailable"]');
    expect(unavailable?.textContent).toBe('HR-4 Unavailable');
    // Never the address written out.
    expect(view.container.textContent).not.toContain('purlay:item');
    // A comment that holds a chip reads in the 24px line; one that holds none keeps its own.
    expect(unavailable?.closest('p')?.className).toContain('text-prose');
  });

  test('are listed oldest first after the making, mentions as names, links as links, a former member said as one', async () => {
    const view = await drawComments(
      {
        itemComments: () =>
          Promise.resolve(
            page([
              aComment(1, {
                body: `<@${DOGANCAN.id}> bak: https://example.test/teklif.pdf.`,
                editedAt: '2026-11-30T11:00:00.000Z',
              }),
              aComment(2, {
                authorId: '00000000-0000-4000-8000-0000000000f9',
                body: 'Eski <@00000000-0000-4000-8000-0000000000f9>',
              }),
              aComment(3, { authorId: null, body: 'Silinmiş hesap' }),
            ]),
          ),
      },
      { by: DOGANCAN.id, isByRepeat: false, at: '2026-11-19T09:00:00.000Z' },
    );
    const list = within(view.getByRole('list', { name: 'Comments' }));
    const rows = list.getAllByRole('listitem');
    expect(rows[0]?.textContent).toBe('Doğancan Yılmaz created this item · Nov 19');
    expect(list.getByText('@Doğancan Yılmaz')).toBeDefined();
    expect(
      list.getByRole('link', { name: 'https://example.test/teklif.pdf' }).getAttribute('href'),
    ).toBe('https://example.test/teklif.pdf');
    expect(list.getByText('edited')).toBeDefined();
    expect(list.getAllByText('a former member')).toHaveLength(1);
    expect(list.getByText('@a former member')).toBeDefined();
    expect(list.getByText('A deleted account')).toBeDefined();
  });

  test('one a repeat made names nobody, though it is its setter’s', async () => {
    const view = await drawComments(
      { itemComments: () => Promise.resolve(page([])) },
      { by: DOGANCAN.id, isByRepeat: true, at: '2026-11-19T09:00:00.000Z' },
    );
    expect(view.getByText('Created by a repeat · Nov 19')).toBeDefined();
    expect(view.queryByText(/created this item/)).toBeNull();
  });

  test('a page at a time: Show more reads the next', async () => {
    const view = await drawComments({
      itemComments: (_workspace, _item, after) =>
        Promise.resolve(
          after === undefined
            ? page([aComment(1)], commentId(1))
            : page([aComment(2, { body: 'İkinci sayfa' })]),
        ),
    });
    await person().click(view.getByRole('button', { name: 'Show more comments' }));
    await settle();
    expect(view.getByText('İkinci sayfa')).toBeDefined();
    expect(view.queryByRole('button', { name: 'Show more comments' })).toBeNull();
  });

  test('that could not be read are said so, and Retry reads them again', async () => {
    let calls = 0;
    const view = await drawComments({
      itemComments: () => {
        calls += 1;
        return calls === 1
          ? Promise.reject(new ApiError(0, 'NETWORK', 'offline'))
          : Promise.resolve(page([aComment(1, { body: 'Geldi' })]));
      },
    });
    expect(view.getByRole('alert').textContent).toMatch(/^The comments could not be loaded\./);
    await person().click(view.getByRole('button', { name: 'Retry' }));
    await settle();
    expect(view.getByText('Geldi')).toBeDefined();
  });

  test('the person’s own comment is edited in place, its mentions kept; Escape leaves it as it was', async () => {
    const saved: string[] = [];
    const view = await drawComments({
      itemComments: () =>
        Promise.resolve(page([aComment(1, { authorId: DOGANCAN.id, body: `<@${CAGLA.id}> bak` })])),
      updateComment: (_workspace, _comment, body) => {
        saved.push(body);
        return Promise.resolve(aComment(1, { authorId: DOGANCAN.id, body }));
      },
    });
    await person().click(view.getByRole('button', { name: /^Edit the comment of/ }));
    const field = within(view.container).getByRole<HTMLTextAreaElement>('textbox', {
      name: 'Edit your comment',
    });
    expect(field.value).toBe('@Çağla Demir bak');
    await person().click(field);
    await person().keyboard('{Escape}');
    expect(view.queryByRole('textbox', { name: 'Edit your comment' })).toBeNull();
    await person().click(view.getByRole('button', { name: /^Edit the comment of/ }));
    await person().type(view.getByRole('textbox', { name: 'Edit your comment' }), ' lütfen');
    await person().click(view.getByRole('button', { name: 'Save' }));
    await settle();
    expect(saved).toEqual([`<@${CAGLA.id}> bak lütfen`]);
  });

  test('a comment is deleted after asking; a failed delete or edit is said', async () => {
    const deleted: string[] = [];
    const view = await drawComments({
      itemComments: () => Promise.resolve(page([aComment(1, { authorId: DOGANCAN.id })])),
      deleteComment: (_workspace, comment) => {
        deleted.push(comment);
        return Promise.reject(new ApiError(0, 'NETWORK', 'offline'));
      },
      updateComment: () => Promise.reject(new ApiError(0, 'NETWORK', 'offline')),
    });
    await person().click(view.getByRole('button', { name: /^Delete the comment of/ }));
    const ask = within(view.getByRole('dialog', { name: 'Delete this comment?' }));
    await person().click(ask.getByRole('button', { name: 'Delete' }));
    await settle();
    expect(deleted).toEqual([commentId(1)]);
    expect(view.getByText(/^The comment was not deleted\./)).toBeDefined();
    await person().click(view.getByRole('button', { name: /^Edit the comment of/ }));
    await person().type(view.getByRole('textbox', { name: 'Edit your comment' }), '!');
    await person().click(view.getByRole('button', { name: 'Save' }));
    await settle();
    expect(view.getByText(/^The comment was not saved\./)).toBeDefined();
    await clearToasts();
  });

  test('a refusal of the person’s right says so, never that the comment is gone', async () => {
    const view = await drawComments({
      itemComments: () => Promise.resolve(page([aComment(1, { authorId: DOGANCAN.id })])),
      deleteComment: () => Promise.reject(new ApiError(403, 'FORBIDDEN', 'no')),
    });
    await person().click(view.getByRole('button', { name: /^Delete the comment of/ }));
    const ask = within(view.getByRole('dialog', { name: 'Delete this comment?' }));
    await person().click(ask.getByRole('button', { name: 'Delete' }));
    await settle();
    expect(view.getByText(/You don’t have permission to do this here\./)).toBeDefined();
    expect(view.queryByText(/no longer available/)).toBeNull();
    await clearToasts();
  });

  test('in an archived project they are read, and none is written, changed or deleted', async () => {
    const view = await drawComments(
      { itemComments: () => Promise.resolve(page([aComment(1, { authorId: DOGANCAN.id })])) },
      null,
      true,
    );
    expect(view.getAllByRole('listitem').length).toBeGreaterThan(0);
    expect(view.queryByRole('button', { name: /^Delete the comment of/ })).toBeNull();
    expect(view.queryByRole('button', { name: /^Edit the comment of/ })).toBeNull();
    expect(view.queryByRole('textbox', { name: /comment/i })).toBeNull();
  });
});

describe('writing a comment', () => {
  const draw = (): Promise<Awaited<ReturnType<typeof renderApp>>> =>
    drawComments({ itemComments: () => Promise.resolve(page([])) });

  test('the arrows walk the people offered, Tab picks one, and they are kept as chips while named', async () => {
    const view = await draw();
    const field = within(view.container).getByRole<HTMLTextAreaElement>('textbox', {
      name: 'Comment',
    });
    await person().type(field, '@');
    const options = (): string[] =>
      view.getAllByRole('option').map((each) => each.getAttribute('aria-selected') ?? '');
    expect(options()).toEqual(['true', 'false']);
    await person().keyboard('{ArrowDown}');
    expect(options()).toEqual(['false', 'true']);
    await person().keyboard('{ArrowUp}{ArrowUp}');
    expect(options()).toEqual(['false', 'true']);
    await person().keyboard('{Tab}');
    expect(field.value).toBe('@Çağla Demir ');
    expect(
      within(view.getByRole('list', { name: 'People to mention' })).getByText('@Çağla Demir'),
    ).toBeDefined();
  });

  test('Escape closes the people offered and keeps the words; a click picks one', async () => {
    const view = await draw();
    const field = within(view.container).getByRole<HTMLTextAreaElement>('textbox', {
      name: 'Comment',
    });
    await person().type(field, 'Selam @do');
    await person().keyboard('{Escape}');
    expect(view.queryByRole('listbox')).toBeNull();
    expect(field.value).toBe('Selam @do');
    await person().type(field, 'ğ');
    fireEvent.mouseDown(view.getByRole('option', { name: /Doğancan Yılmaz/ }));
    await settle();
    expect(field.value).toBe('Selam @Doğancan Yılmaz ');
  });

  test('Mention writes an @ where the caret is, a space before it after a word', async () => {
    const view = await draw();
    const field = within(view.container).getByRole<HTMLTextAreaElement>('textbox', {
      name: 'Comment',
    });
    await person().type(field, 'Selam');
    await person().click(view.getByRole('button', { name: 'Mention' }));
    await settle();
    expect(field.value).toBe('Selam @');
    expect(view.getByRole('listbox', { name: 'People to mention' })).toBeDefined();
  });

  test('a comment of only spaces, or too long, is said as it is typed and cannot be sent', async () => {
    const sent: string[] = [];
    // A comment already at the longest, edited: the way a long text reaches the field in a DOM where a paste does not
    // reach React's onChange.
    const view = await drawComments({
      itemComments: () =>
        Promise.resolve(
          page([aComment(1, { authorId: DOGANCAN.id, body: 'a'.repeat(WORK_ITEM_COMMENT_MAX) })]),
        ),
      createComment: (_workspace, _item, body) => {
        sent.push(body);
        return Promise.reject(new Error('not sent'));
      },
      updateComment: (_workspace, _comment, body) => {
        sent.push(body);
        return Promise.reject(new Error('not sent'));
      },
    });
    const field = within(view.container).getByRole<HTMLTextAreaElement>('textbox', {
      name: 'Comment',
    });
    await person().type(field, '   ');
    expect(view.getByRole('alert').textContent).toBe(
      'This comment is only spaces. Write something people can see.',
    );
    await person().keyboard('{Enter}');
    await person().click(view.getByRole('button', { name: /^Edit the comment of/ }));
    const editing = view.getByRole('textbox', { name: 'Edit your comment' });
    await person().type(editing, 'b');
    const said = editing.getAttribute('aria-describedby')?.split(' ').at(-1) ?? '';
    expect(document.getElementById(said)?.textContent).toBe(
      `A comment is at most ${WORK_ITEM_COMMENT_MAX.toLocaleString('en')} characters; this one has ${(WORK_ITEM_COMMENT_MAX + 1).toLocaleString('en')}.`,
    );
    await person().keyboard('{Enter}');
    expect(sent).toEqual([]);
  });
});

describe('a comment being written (r2 M2)', () => {
  test('is kept, its mentions too, when the comments go and come back, and is sent as written; once sent it is gone', async () => {
    const sent: string[] = [];
    const api: Partial<Api> = {
      itemComments: () => Promise.resolve(page([])),
      createComment: (_workspace, _item, body) => {
        sent.push(body);
        return Promise.resolve(aComment(1, { body }));
      },
    };
    const first = await drawComments(api);
    await person().type(
      first.getByRole('textbox', { name: 'Comment' }),
      'Işıl, listeyi cuma öğlene kadar paylaşır mısın? @ça',
    );
    await person().keyboard('{Tab}');
    first.unmount();

    const again = await drawComments(api);
    const field = again.getByRole('textbox', { name: 'Comment' }) as HTMLTextAreaElement;
    expect(field.value).toBe('Işıl, listeyi cuma öğlene kadar paylaşır mısın? @Çağla Demir ');
    expect(
      within(again.getByRole('list', { name: 'People to mention' })).getByText('@Çağla Demir'),
    ).toBeDefined();
    await person().type(field, '{Enter}');
    await settle();
    expect(sent).toEqual([`Işıl, listeyi cuma öğlene kadar paylaşır mısın? <@${CAGLA.id}>`]);
    again.unmount();

    const after = await drawComments(api);
    expect((after.getByRole('textbox', { name: 'Comment' }) as HTMLTextAreaElement).value).toBe(
      '',
    );
    after.unmount();
  });

  test('a reload keeps it, mentions and Turkish letters too; signing out forgets it', async () => {
    const api: Partial<Api> = { itemComments: () => Promise.resolve(page([])) };
    const first = await drawComments(api);
    await person().type(
      first.getByRole('textbox', { name: 'Comment' }),
      'Çarşamba ğüşıöç notu @ça',
    );
    await person().keyboard('{Tab}');
    first.unmount();
    // A reload: the page's memory is gone, the browser's storage is not.
    personLeft();

    const reloaded = await drawComments(api);
    expect((reloaded.getByRole('textbox', { name: 'Comment' }) as HTMLTextAreaElement).value).toBe(
      'Çarşamba ğüşıöç notu @Çağla Demir ',
    );
    expect(
      within(reloaded.getByRole('list', { name: 'People to mention' })).getByText('@Çağla Demir'),
    ).toBeDefined();
    await createActions(
      anApi({ signOut: () => Promise.resolve() }),
      reloaded.world.client,
      storage,
    ).signOut();
    reloaded.unmount();
    expect(Object.keys(storage.data).filter((key) => key.startsWith('purlay.comment.'))).toEqual(
      [],
    );

    const next = await drawComments(api);
    expect((next.getByRole('textbox', { name: 'Comment' }) as HTMLTextAreaElement).value).toBe('');
    next.unmount();
  });

  test('once sent, it is gone from the browser too', async () => {
    const api: Partial<Api> = {
      itemComments: () => Promise.resolve(page([])),
      createComment: (_workspace, _item, body) => Promise.resolve(aComment(1, { body })),
    };
    const view = await drawComments(api);
    await person().type(view.getByRole('textbox', { name: 'Comment' }), 'Tamam');
    expect(Object.keys(storage.data).some((key) => key.startsWith('purlay.comment.'))).toBe(true);
    await person().keyboard('{Enter}');
    await settle();
    expect(Object.keys(storage.data).some((key) => key.startsWith('purlay.comment.'))).toBe(false);
    view.unmount();
  });

  test('with no storage, or storage that refuses, it is still kept for the page’s life', async () => {
    const api: Partial<Api> = { itemComments: () => Promise.resolve(page([])) };
    const refusing: ClientStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
      key: () => null,
      length: 0,
    };
    for (const kept of [null, refusing]) {
      const first = await drawComments(api, null, false, kept);
      await person().type(first.getByRole('textbox', { name: 'Comment' }), 'Yarın ara');
      first.unmount();
      const again = await drawComments(api, null, false, kept);
      expect((again.getByRole('textbox', { name: 'Comment' }) as HTMLTextAreaElement).value).toBe(
        'Yarın ara',
      );
      again.unmount();
      personLeft();
    }
  });

  test('what the browser holds that is not a draft is no draft', async () => {
    storage.setItem(`purlay.comment.${IDS.me}.${ITEM}`, '{"text":3}');
    const view = await drawComments({ itemComments: () => Promise.resolve(page([])) });
    expect((view.getByRole('textbox', { name: 'Comment' }) as HTMLTextAreaElement).value).toBe('');
    view.unmount();
  });

  test('a send that fails keeps it for the next time', async () => {
    const api: Partial<Api> = {
      itemComments: () => Promise.resolve(page([])),
      createComment: () => Promise.reject(new ApiError(0, 'NETWORK', 'offline')),
    };
    const first = await drawComments(api);
    await person().type(first.getByRole('textbox', { name: 'Comment' }), 'Çok önemli{Enter}');
    await settle();
    await clearToasts();
    first.unmount();
    const again = await drawComments(api);
    expect((again.getByRole('textbox', { name: 'Comment' }) as HTMLTextAreaElement).value).toBe(
      'Çok önemli',
    );
    again.unmount();
  });
});

describe('a comment an address points at (D-395)', () => {
  const scrolled: Element[] = [];
  let original: PropertyDescriptor | undefined;
  const at = (n: number): string => `/w/acme/projects/none?item=${ITEM}&comment=${commentId(n)}`;

  const drawAt = async (
    path: string,
    over: Partial<Api>,
  ): Promise<Awaited<ReturnType<typeof renderApp>>> => {
    scrolled.length = 0;
    original = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true,
      value: function (this: Element): void {
        scrolled.push(this);
      },
    });
    const view = await renderApp(
      <SessionGate>
        <WorkspaceScopeProvider slug="acme" notFound={<p>missing</p>}>
          <ItemComments
            itemId={ITEM}
            members={MEMBERS}
            people={MEMBERS.map((each) => each.user)}
            created={null}
            archived={false}
          />
        </WorkspaceScopeProvider>
      </SessionGate>,
      { api: aSignedInApi(over), storage, path },
    );
    await settle();
    return view;
  };

  afterEach(() => {
    if (original === undefined) Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    else Object.defineProperty(Element.prototype, 'scrollIntoView', original);
  });

  test('is scrolled to and marked once the pages that hold it are read, and the address drops the comment', async () => {
    const asked: (string | undefined)[] = [];
    const view = await drawAt(at(3), {
      itemComments: (_workspace, _item, after) => {
        asked.push(after);
        return Promise.resolve(
          after === undefined
            ? page([aComment(1), aComment(2)], 'next')
            : page([aComment(3)], null),
        );
      },
    });
    expect(asked).toEqual([undefined, 'next']);
    const target = view.container.querySelector(`#comment-${commentId(3)}`);
    expect(target).not.toBeNull();
    expect(scrolled).toHaveLength(1);
    expect(scrolled[0]).toBe(target ?? undefined);
    expect(target?.hasAttribute('data-landed')).toBe(true);
    expect(
      view.container.querySelector(`#comment-${commentId(1)}`)?.hasAttribute('data-landed'),
    ).toBe(false);
    expect(view.world.history.stack.at(-1)).toBe(`/w/acme/projects/none?item=${ITEM}`);
  });

  test('a comment that is gone is no error: nothing is marked and the address drops it', async () => {
    const view = await drawAt(at(9), {
      itemComments: () => Promise.resolve(page([aComment(1)], null)),
    });
    expect(scrolled).toHaveLength(0);
    expect(view.container.querySelector('[data-landed]')).toBeNull();
    expect(view.world.history.stack.at(-1)).toBe(`/w/acme/projects/none?item=${ITEM}`);
  });

  test('while the pages are read again behind what was cached it waits: the comment may be in the answer', async () => {
    const pages = {
      isPending: false,
      isFetching: true,
      hasNextPage: false,
      fetchNextPage: (): Promise<never> => Promise.reject(new Error('no more pages')),
    };
    let answer: () => void = () => undefined;
    const Probe = (): React.JSX.Element => {
      const [fresh, setFresh] = useState(false);
      answer = (): void => {
        setFresh(true);
      };
      const landed = useLandedComment(fresh ? [aComment(3)] : [aComment(1)], {
        ...pages,
        isFetching: !fresh,
      });
      return <p data-testid="landed">{landed ?? 'none'}</p>;
    };
    scrolled.length = 0;
    const view = await renderApp(<Probe />, { api: aSignedInApi({}), path: at(3) });
    await settle();
    // Cached comments with a read behind them: the address keeps its comment.
    expect(view.world.history.stack.at(-1)).toBe(at(3));
    act(() => {
      answer();
    });
    await settle();
    expect(view.getByTestId('landed').textContent).toBe(commentId(3));
    expect(view.world.history.stack.at(-1)).toBe(`/w/acme/projects/none?item=${ITEM}`);
  });
});
