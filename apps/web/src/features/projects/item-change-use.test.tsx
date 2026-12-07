/**
 * What `useChange` and `refusedFields` do for a person: a refused change says why in a toast, the same change asked again and
 * accepted takes that toast back, a form that says it in place leaves the toast out, and the list is read again either way.
 */
import { describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import { ApiError } from '../../data/errors';
import { installDom } from '../../testing/dom';
import { aSignedInApi } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import { Toaster } from '../../ui/toast';
import { SessionGate } from '../session/session';
import { WorkspaceScopeProvider } from '../shell/workspace';
import { refusedFields, useChange } from './item-change';

installDom();

type View = Awaited<ReturnType<typeof renderApp>>;

const OFFLINE = new ApiError(0, 'NETWORK', 'offline');
const INVALID = new ApiError(422, 'VALIDATION_FAILED', 'invalid', { body: 'bad' });

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 5; turn += 1)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
};

const open = async (
  outcomes: readonly (ApiError | null)[],
  saidInPlace?: (failure: unknown) => boolean,
): Promise<View> => {
  let asked = 0;
  const Probe = (): React.JSX.Element => {
    const change = useChange();
    return (
      <button
        type="button"
        onClick={() => {
          const outcome = outcomes[asked++] ?? null;
          void change(
            () => (outcome === null ? Promise.resolve() : Promise.reject(outcome)),
            'Not deleted.',
            saidInPlace,
          );
        }}
      >
        Ask
      </button>
    );
  };
  const view = await renderApp(
    <SessionGate>
      <WorkspaceScopeProvider slug="acme" notFound={<p>missing</p>}>
        <Probe />
        <Toaster dismissLabel="Close" />
      </WorkspaceScopeProvider>
    </SessionGate>,
    { api: aSignedInApi() },
  );
  await settle();
  return view;
};

const said = (view: View): string[] =>
  [...view.baseElement.querySelectorAll('[role="status"], [role="alert"]')]
    .map((each) => each.textContent)
    .filter((text) => text.includes('Not deleted.'));

describe('a change that may be refused', () => {
  test('says why in a toast, and takes the toast back when the same change is accepted on the next ask', async () => {
    const view = await open([OFFLINE, null]);
    const ask = within(view.baseElement).getByRole('button', { name: 'Ask' });
    await person().click(ask);
    await settle();
    expect(said(view)).toHaveLength(1);
    expect(said(view).join()).toContain('Check your connection and try again.');
    await person().click(ask);
    await settle();
    expect(said(view)).toEqual([]);
  });

  test('leaves the toast out when the form that asked says it in place', async () => {
    const view = await open([INVALID], (failure) => refusedFields(failure).length > 0);
    await person().click(within(view.baseElement).getByRole('button', { name: 'Ask' }));
    await settle();
    expect(said(view)).toEqual([]);
  });

  test('still says a failure the form did not take for its own', async () => {
    const view = await open([OFFLINE], () => false);
    await person().click(within(view.baseElement).getByRole('button', { name: 'Ask' }));
    await settle();
    expect(said(view)).toHaveLength(1);
  });
});

describe('the fields a refusal names', () => {
  test('are the title and body the server named, title first, and none for any other failure', () => {
    expect(
      refusedFields(
        new ApiError(422, 'VALIDATION_FAILED', 'x', { body: 'b', title: 't', other: 'o' }),
      ),
    ).toEqual(['title', 'body']);
    expect(refusedFields(INVALID)).toEqual(['body']);
    expect(refusedFields(OFFLINE)).toEqual([]);
    expect(refusedFields(new Error('boom'))).toEqual([]);
  });
});
