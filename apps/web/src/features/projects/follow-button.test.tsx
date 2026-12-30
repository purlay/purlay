/**
 * Follow on an item's panel: it says whether the person follows the item, a press changes it and says the answer, and a
 * failure is said in a toast while the button keeps what the server holds.
 */
import { describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { ApiError } from '../../data/errors';
import { keys } from '../../data/keys';
import { installDom } from '../../testing/dom';
import { IDS, aSignedInApi } from '../../testing/fixtures';
import { expectFocusOn } from '../../testing/focus';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import { SessionGate } from '../session/session';
import { WorkspaceScopeProvider } from '../shell/workspace';
import { FollowButton } from './follow-button';
import { WorkToaster } from './parts/work-toast';
import { clearToasts } from './testing/project-world';

installDom();

const ITEM = '0199155c-9001-7b7f-8c11-2a4d3f9e1b70';

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 6; turn += 1)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
};

const draw = async (
  setItemFollow: (following: boolean) => Promise<{ following: boolean }>,
): Promise<{ view: Awaited<ReturnType<typeof renderApp>>; asked: boolean[] }> => {
  const asked: boolean[] = [];
  const view = await renderApp(
    <SessionGate>
      <WorkspaceScopeProvider slug="acme" notFound={<p>missing</p>}>
        <FollowButton itemId={ITEM} />
        <WorkToaster />
      </WorkspaceScopeProvider>
    </SessionGate>,
    {
      api: aSignedInApi({
        itemFollow: () => Promise.resolve({ following: false }),
        setItemFollow: (_workspace, _item, following) => {
          asked.push(following);
          return setItemFollow(following);
        },
      }),
    },
  );
  await settle();
  return { view, asked };
};

describe('Follow', () => {
  test('a press follows the item, and a second stops following it', async () => {
    const { view, asked } = await draw((following) => Promise.resolve({ following }));
    const button = view.getByRole('button', { name: 'Follow' });
    expect(button.getAttribute('aria-pressed')).toBe('false');
    await person().click(button);
    await settle();
    const now = view.getByRole('button', { name: 'Following' });
    expect(now.getAttribute('aria-pressed')).toBe('true');
    await person().click(now);
    await settle();
    expect(view.getByRole('button', { name: 'Follow' })).toBeDefined();
    expect(asked).toEqual([true, false]);
  });

  test('a press has the list of what the person follows read again, and no other of their lists (D-532)', async () => {
    const { view } = await draw((following) => Promise.resolve({ following }));
    const { client } = view.world;
    const following = keys.myWorkList(IDS.workspace, 'following', 'open');
    const made = keys.myWorkList(IDS.workspace, 'made', 'open');
    for (const key of [following, made]) client.setQueryData(key, { pages: [], pageParams: [] });
    await person().click(view.getByRole('button', { name: 'Follow' }));
    await settle();
    expect(client.getQueryState(following)?.isInvalidated).toBe(true);
    expect(client.getQueryState(made)?.isInvalidated).toBe(false);
    await clearToasts();
  });

  test('a failure is said, and the button keeps what the server holds', async () => {
    const { view } = await draw(() => Promise.reject(new ApiError(0, 'NETWORK', 'offline')));
    await person().click(view.getByRole('button', { name: 'Follow' }));
    await settle();
    const toast = view.getByText(/^Following was not changed\./);
    expect(toast).toBeDefined();
    expect(view.getByRole('button', { name: 'Follow' }).getAttribute('aria-pressed')).toBe('false');
    // The Projects toasts live in one store for the whole run: this one is taken away.
    fireEvent.keyDown(toast.closest('[aria-live="polite"] > div') ?? toast, { key: 'Escape' });
    await settle();
  });
});

describe('Follow on its way', () => {
  test('keeps the focus, and a second press asks nothing', async () => {
    let answer: () => void = () => undefined;
    const { view, asked } = await draw(
      (following) =>
        new Promise((resolve): void => {
          answer = (): void => {
            resolve({ following });
          };
        }),
    );
    const button = view.getByRole('button', { name: 'Follow' });
    await person().click(button);
    await settle();
    expect(button.getAttribute('aria-disabled')).toBe('true');
    await person().click(button);
    expectFocusOn(button);
    expect(asked).toEqual([true]);
    answer();
    await settle();
    expectFocusOn(view.getByRole('button', { name: 'Following' }));
    await clearToasts();
  });
});
