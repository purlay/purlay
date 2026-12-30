/** What a press of Cmd/Ctrl+Z says where the way back of a change breaks off, or has no answer (D-530). */
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { useEffect } from 'react';
import { act, fireEvent } from '@testing-library/react';
import { personLeft } from '../../../lib/page-person';
import { installDom } from '../../../testing/dom';
import { aSignedInApi } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { SessionGate } from '../../session/session';
import { WorkspaceScopeProvider } from '../../shell/workspace';
import { clearToasts, leave, settle } from '../testing/project-world';
import { duringChange, LONGEST_WAIT_MS, type TakeBack } from './last-changes';
import { useUndoKey } from './undo-key';
import { useUndoable } from './undoable';
import { WorkToaster } from './work-toast';

installDom();
beforeEach(() => {
  personLeft();
});
afterEach(async () => {
  await clearToasts();
});

/** A screen with the key, on which `takeBack` is the way back of the change just made, if one is given. */
const screen = async (takeBack?: TakeBack): Promise<Awaited<ReturnType<typeof renderApp>>> => {
  const Probe = (): null => {
    useUndoKey();
    const { keep } = useUndoable();
    useEffect(() => {
      if (takeBack !== undefined) keep('IZM-6 moved', takeBack);
    }, [keep]);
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
  return view;
};
const press = (): void => {
  fireEvent.keyDown(document.body, { key: 'z', metaKey: true });
};
/** Pressed, and the longest wait over with no answer: only that wait is cut short, as the page's own timers draw the toasts. */
const pressedInVain = async (): Promise<void> => {
  const waits: (() => void)[] = [];
  const real = globalThis.setTimeout;
  const timers = spyOn(globalThis, 'setTimeout').mockImplementation(((
    run: () => void,
    ms?: number,
  ) => {
    if (ms !== LONGEST_WAIT_MS) return real(run, ms);
    waits.push(run);
    return real(() => undefined, 0);
  }) as typeof setTimeout);
  try {
    press();
    await settle();
    for (const over of waits) over();
    await settle();
  } finally {
    timers.mockRestore();
  }
  expect(waits).toHaveLength(1);
};

describe('a press of the key that goes wrong', () => {
  test('a way back that breaks off is said, and can be pressed again by its toast', async () => {
    let breaks = true;
    const view = await screen(() =>
      breaks ? Promise.reject(new Error('broke off')) : Promise.resolve('undone'),
    );
    press();
    await settle();
    expect(view.getByText('Not undone: IZM-6 moved')).toBeDefined();
    breaks = false;
    act(() => {
      view.getByRole('button', { name: 'Undo' }).click();
    });
    await settle();
    expect(view.getByText('Undone: IZM-6 moved')).toBeDefined();
    await leave({ view });
  });

  test('an undo that failed is offered again only to whoever made the change', async () => {
    let runs = 0;
    const { promise, reject } = Promise.withResolvers<'undone'>();
    const first = await screen(() => {
      runs += 1;
      return runs === 1 ? promise : Promise.resolve('undone');
    });
    press();
    await settle();
    await leave({ view: first });
    personLeft();
    reject(new Error('broke off'));
    await settle();
    const second = await screen();
    press();
    await settle();
    expect(runs).toBe(1);
    await leave({ view: second });
  });

  test('an Undo that has no answer says that nobody knows of it', async () => {
    const view = await screen(() => new Promise(() => undefined));
    await pressedInVain();
    expect(view.getByText(/not known whether your last change was undone/)).toBeDefined();
    await leave({ view });
  });

  test('a change that has no answer yet is said not to be undone', async () => {
    const view = await screen();
    void duringChange(() => new Promise(() => undefined));
    await pressedInVain();
    expect(view.getByText(/your last change has had no answer yet/)).toBeDefined();
    await leave({ view });
  });
});
