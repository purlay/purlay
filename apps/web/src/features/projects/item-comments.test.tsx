/**
 * An item's comment composer: a person picked after `@` goes in where the caret was, and what is typed right after the pick
 * follows it in order, however fast; the people offered for what was typed put a name that starts with it first, Turkish
 * letters read as Turkish.
 */
import { describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import type { WorkspaceMember } from '@purlay/types';
import { installDom } from '../../testing/dom';
import { IDS, NO_PROFILE, WHEN, aSignedInApi, aUser } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import { SessionGate } from '../session/session';
import { WorkspaceScopeProvider } from '../shell/workspace';
import ItemComments, { rankedMembers } from './item-comments';
import { WorkToaster } from './parts/work-toast';

installDom();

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
    const field = view.getByRole('combobox', { name: 'Comment' });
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
