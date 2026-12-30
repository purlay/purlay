/** The Undo of a view's delete pressed too late, and the page left while it is offered; the bar's tests hold the rest. */
import { afterEach, describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { aSignedInApi } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { SessionGate } from '../../session/session';
import { WorkspaceScopeProvider } from '../../shell/workspace';
import { WorkToaster } from '../parts/work-toast';
import { clearToasts, leave, must, settle } from '../testing/project-world';
import { useDeleteView } from './use-delete-view';

installDom();
afterEach(async () => {
  await clearToasts();
});

interface Deleted {
  readonly view: Awaited<ReturnType<typeof renderApp>>;
  readonly sent: readonly (boolean | undefined)[];
  readonly failures: readonly unknown[];
  readonly undo: () => Promise<void>;
}

/** A view deleted from its menu, its delete held; `isSent` is whether it was already on its way when Undo is pressed. */
const deleted = async (isSent: boolean): Promise<Deleted> => {
  const sent: (boolean | undefined)[] = [];
  const failures: unknown[] = [];
  const hook: { remove?: ReturnType<typeof useDeleteView> } = {};
  const Probe = (): null => {
    hook.remove = useDeleteView(
      {
        removeLater: () => ({
          undo: (): boolean => !isSent,
          send: (leaving): Promise<void> => {
            sent.push(leaving);
            return leaving === true ? Promise.reject(new Error('gone')) : Promise.resolve();
          },
        }),
      },
      (failure) => failures.push(failure),
    );
    return null;
  };
  const view = await renderApp(
    <SessionGate>
      <WorkspaceScopeProvider slug="acme" notFound={null}>
        <Probe />
        <WorkToaster />
      </WorkspaceScopeProvider>
    </SessionGate>,
    { path: '/w/acme/projects', api: aSignedInApi() },
  );
  await settle();
  act(() => {
    must(hook.remove)({ id: 'view-1', name: 'Bu hafta' });
  });
  await settle();
  const undo = async (): Promise<void> => {
    act(() => {
      view.getByRole('button', { name: 'Undo' }).click();
    });
    await settle();
  };
  return { view, sent, failures, undo };
};

describe('a view deleted from its menu', () => {
  test('Undo in time brings it back, and says so', async () => {
    const { view, undo } = await deleted(false);
    await undo();
    expect(view.getByText(/^Undone: .*Bu hafta/)).toBeDefined();
    await leave({ view });
  });

  test('Undo once its delete is on its way says that the view is gone', async () => {
    const { view, undo } = await deleted(true);
    await undo();
    expect(view.getByText('Bu hafta was not put back: it is no longer there')).toBeDefined();
    expect(view.queryByText(/^Undone/) === null).toBe(true);
    await leave({ view });
  });

  test('the page left while Undo is offered sends the delete once, its refusal said to nobody', async () => {
    const { view, sent, failures } = await deleted(false);
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
      window.dispatchEvent(new Event('pagehide'));
    });
    await settle();
    expect(sent).toEqual([true]);
    expect(failures).toEqual([]);
    await leave({ view });
  });
});
