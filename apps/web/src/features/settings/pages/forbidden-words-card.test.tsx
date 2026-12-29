/** The words a workspace does not allow (D-480), on General: who is shown them, what is sent, and what each answer says. */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import type { BoundFunctions, queries } from '@testing-library/react';
import type { ChangeForbiddenWordsRequest, UserRole } from '@purlay/types';
import { Outlet } from '../../../app/outlet';
import type { Api } from '../../../data/api';
import { ApiError } from '../../../data/errors';
import { personLeft } from '../../../lib/page-person';
import { expectNoAxeViolations } from '../../../testing/axe';
import { installDom } from '../../../testing/dom';
import { WORKSPACE, aSession, aSignedInApi } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';

installDom();
// What is begun in one test is nobody's in the next.
afterEach(personLeft);

type View = Awaited<ReturnType<typeof renderApp>>;

const settle = async (): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

const open = async (api: Partial<Api>, role: UserRole = 'owner'): Promise<View> => {
  const session = aSession();
  const view = await renderApp(<Outlet />, {
    path: '/w/acme/settings/general',
    api: aSignedInApi({
      me: () =>
        Promise.resolve({
          ...session,
          memberships: session.memberships.map((each) => ({ ...each, role })),
        }),
      archivedChannels: () => Promise.resolve([]),
      ...api,
    }),
  });
  await view.findByRole('heading', { level: 1, name: 'General' });
  await settle();
  return view;
};

const cardOf = (view: View): BoundFunctions<typeof queries> =>
  within(view.getByRole('region', { name: 'Forbidden words' }));

const listed = (view: View): string[] =>
  cardOf(view)
    .queryAllByRole('listitem')
    .map((item) => item.textContent);

describe('the forbidden words', () => {
  test('several are added at once, parted by commas, and one is taken off by its own button', async () => {
    const sent: [string, ChangeForbiddenWordsRequest][] = [];
    let words = ['darn'];
    const view = await open(
      {
        forbiddenWords: () => Promise.resolve({ words }),
        changeForbiddenWords: (workspaceId, change) => {
          sent.push([workspaceId, change]);
          words = [...words, ...(change.add ?? [])].filter(
            (word) => change.remove?.includes(word) !== true,
          );
          return Promise.resolve({ words });
        },
      },
      'admin',
    );
    const card = cardOf(view);
    expect(listed(view)).toEqual(['darn']);
    await expectNoAxeViolations(view.getByRole('region', { name: 'Forbidden words' }));
    const field = card.getByLabelText<HTMLInputElement>('Words to add');
    await person().type(field, ' heck, son of a gun ,,heck{Enter}');
    await settle();
    expect(listed(view)).toEqual(['darn', 'heck', 'son of a gun']);
    expect(field.value).toBe('');
    expect(card.getByRole('status').textContent).toBe('Saved.');
    await person().click(card.getByRole('button', { name: 'Allow “darn”' }));
    await settle();
    expect(listed(view)).toEqual(['heck', 'son of a gun']);
    expect(card.getByRole('status').textContent).toBe('“darn” is allowed again.');
    expect(sent).toEqual([
      [WORKSPACE.id, { add: ['heck', 'son of a gun'] }],
      [WORKSPACE.id, { remove: ['darn'] }],
    ]);
    view.unmount();
  });

  test('an empty list says so and offers the starter list in one press', async () => {
    const sent: ChangeForbiddenWordsRequest[] = [];
    const view = await open({
      changeForbiddenWords: (_workspaceId, change) => {
        sent.push(change);
        return Promise.resolve({ words: ['darn', 'heck'] });
      },
    });
    expect(cardOf(view).getByText('No word is forbidden.')).toBeDefined();
    expect(cardOf(view).getByRole('button', { name: 'Add' })).toHaveProperty('disabled', true);
    await person().click(cardOf(view).getByRole('button', { name: 'Add the starter list' }));
    await settle();
    expect(sent).toEqual([{ starter: true }]);
    expect(listed(view)).toEqual(['darn', 'heck']);
    expect(cardOf(view).getByRole('status').textContent).toContain('now holds 2 words');
    view.unmount();
  });

  test('a refused change says why, and what was typed stays', async () => {
    let refusal = new ApiError(400, 'VALIDATION_FAILED', 'no');
    const view = await open({ changeForbiddenWords: () => Promise.reject(refusal) });
    const field = cardOf(view).getByLabelText<HTMLInputElement>('Words to add');
    await person().type(field, 'x{Enter}');
    await settle();
    expect(cardOf(view).getByRole('alert').textContent).toContain('two letters or more');
    refusal = new ApiError(409, 'FORBIDDEN_WORDS_LIMIT', 'full');
    await person().type(field, 'y{Enter}');
    await settle();
    expect(cardOf(view).getByRole('alert').textContent).toBe(
      'The list was not changed. That is as many words as the list holds. Take some off first.',
    );
    expect(field.value).toBe('xy');
    view.unmount();
  });

  test('an entry longer than one may be is said before anything is sent, and a full list takes no more', async () => {
    const view = await open({});
    // The limit is reached by a paste, one event, and crossed by a key.
    await person().click(cardOf(view).getByLabelText('Words to add'));
    await person().paste('x'.repeat(64));
    await person().keyboard('x{Enter}');
    expect(cardOf(view).getByRole('alert').textContent).toContain('64 characters at most');
    view.unmount();
    const words = Array.from({ length: 500 }, (_, at) => `word ${String(at)}`);
    const full = await open({ forbiddenWords: () => Promise.resolve({ words }) });
    expect(cardOf(full).getByLabelText('Words to add')).toHaveProperty('disabled', true);
    expect(cardOf(full).getByText('The list holds 500 words, and is full.')).toBeDefined();
    full.unmount();
  });

  test('a list that could not be read says so and is asked for again', async () => {
    let down = true;
    const view = await open({
      forbiddenWords: () =>
        down
          ? Promise.reject(new ApiError(403, 'FORBIDDEN', 'no'))
          : Promise.resolve({ words: ['darn'] }),
    });
    await view.findByRole('button', { name: 'Retry' });
    down = false;
    await person().click(cardOf(view).getByRole('button', { name: 'Retry' }));
    await settle();
    expect(listed(view)).toEqual(['darn']);
    view.unmount();
  });
});
