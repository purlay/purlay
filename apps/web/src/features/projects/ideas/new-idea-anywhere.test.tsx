/**
 * New idea from anywhere on a phone (D-450): chat's header offers it as a filled glyph and the drawer under its band; the sheet it
 * opens saves over the screen it was asked from, which stays, and says so with Open. A guest, and a server without Projects,
 * is offered neither; a wide window's sidebar has no such button.
 */
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import type { CaptureIdeaRequest, Idea } from '@purlay/types';
import { Outlet } from '../../../app/outlet';
import type { Api } from '../../../data/api';
import { closeModuleLayer } from '../../../modules/module-layer';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { IDS, aSignedInApi } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { TOAST_DURATION_MS, Toaster } from '../../../ui/toast';
import { NarrowPortContext, type NarrowPort } from '../../shell/narrow';
import { projects } from '../manifest';
import { meAs, type IdeasViewer } from '../testing/idea-screen-world';
import { anIdea } from '../testing/idea-world';
import { clearToasts, must, settle } from '../testing/project-world';

installDom();

afterEach(async () => {
  closeModuleLayer();
  await clearToasts();
});

const CHANNEL = `/w/acme/c/${IDS.api}`;

/** A window narrower or wider than the drawer's line, for every width asked about. */
const aWindow =
  (narrow: boolean): NarrowPort =>
  () => ({
    matches: narrow,
    addEventListener: (): void => undefined,
    removeEventListener: (): void => undefined,
  });

const open = async (
  options: {
    readonly path?: string;
    readonly viewer?: IdeasViewer | 'noProjects';
    readonly narrow?: boolean;
  } = {},
): Promise<{
  readonly view: Awaited<ReturnType<typeof renderApp>>;
  readonly captures: CaptureIdeaRequest[];
}> => {
  const captures: CaptureIdeaRequest[] = [];
  const saved: Idea[] = [];
  const viewer = options.viewer ?? 'member';
  const over: Partial<Api> = {
    members: () => Promise.resolve([]),
    ideas: () => Promise.resolve({ data: [], nextCursor: null }),
    ideaSummary: () => Promise.resolve({ unseen: 0 }),
    markIdeaSeen: () => Promise.resolve(),
    captureIdea: (_workspace, request) => {
      captures.push(request);
      const made = anIdea({ id: request.id, number: 61, title: request.title });
      saved.push(made);
      return Promise.resolve(made);
    },
    // The saved idea, as its Open reads it.
    idea: (_workspace, ideaId) =>
      Promise.resolve({
        idea: must(saved.find((each) => each.id === ideaId)),
        notes: [],
        events: [],
      }),
  };
  const view = await renderApp(
    <NarrowPortContext.Provider value={aWindow(options.narrow ?? true)}>
      <Outlet />
      {/* The app's own toasts, which the page mounts once (`app.tsx`). */}
      <Toaster dismissLabel="Close" />
    </NarrowPortContext.Provider>,
    {
      path: options.path ?? CHANNEL,
      api: aSignedInApi(
        viewer === 'noProjects'
          ? over
          : { ...over, me: (): ReturnType<Api['me']> => Promise.resolve(meAs(viewer)) },
      ),
    },
  );
  await settle();
  return { view, captures };
};

type View = Awaited<ReturnType<typeof open>>['view'];

const headerOf = (view: View): HTMLElement => view.getByRole('banner');

const drawerOf = async (view: View): Promise<HTMLElement> => {
  fireEvent.click(view.getByRole('button', { name: 'Open navigation' }));
  await settle();
  return view.getByRole('dialog', { name: 'Workspace' });
};

const sheetOf = (view: View): HTMLElement => view.getByRole('dialog', { name: 'New idea' });

const titleOf = (sheet: HTMLElement): HTMLInputElement =>
  within(sheet).getByLabelText<HTMLInputElement>('Title');

const saveTitled = async (sheet: HTMLElement, title: string): Promise<void> => {
  fireEvent.change(titleOf(sheet), { target: { value: title } });
  fireEvent.keyDown(titleOf(sheet), { key: 'Enter' });
  await settle();
};

const lastAddress = (view: View): string => must(view.world.history.stack.at(-1));

describe('chat’s phone header', () => {
  test('offers New idea, whose sheet saves over chat, which stays, and says so with Open', async () => {
    const { view, captures } = await open();
    const button = within(headerOf(view)).getByRole('button', { name: 'New idea' });
    fireEvent.click(button);
    await settle();
    expectFocusOn(titleOf(sheetOf(view)));
    await saveTitled(sheetOf(view), 'Kanal başlığında arama');
    expect(captures).toHaveLength(1);
    expect(captures[0]).toMatchObject({ title: 'Kanal başlığında arama', source: 'phone' });
    expect(view.queryByRole('dialog', { name: 'New idea' })).toBeNull();
    expect(lastAddress(view)).toContain(`/c/${IDS.api}`);
    expect(view.getByText('F-61 added to Ideas')).toBeTruthy();
    // Its Open waits longer than a plain line, as on a Projects screen.
    act(() => {
      view.world.timers.advance(TOAST_DURATION_MS);
    });
    fireEvent.click(view.getByRole('button', { name: 'Open' }));
    await settle();
    expect(lastAddress(view)).toContain(`/projects/ideas?idea=${must(captures[0]).id}`);
  });

  test('gives the focus back to its button when the sheet is closed unsaved', async () => {
    const { view, captures } = await open();
    const button = within(headerOf(view)).getByRole('button', { name: 'New idea' });
    // A press as a browser makes it, which gives the button the focus the sheet then gives back.
    await person().click(button);
    await settle();
    fireEvent.keyDown(titleOf(sheetOf(view)), { key: 'Escape' });
    await settle();
    expect(view.queryByRole('dialog', { name: 'New idea' })).toBeNull();
    expectFocusOn(button);
    expect(captures).toEqual([]);
  });

  test('a press whose chunk does not come says so and keeps the focus on the button', async () => {
    const load = spyOn(projects.phoneCreate, 'load').mockImplementation(() =>
      Promise.reject(new Error('the chunk did not come')),
    );
    try {
      const { view } = await open();
      const button = within(headerOf(view)).getByRole('button', { name: 'New idea' });
      await person().click(button);
      await settle();
      expect(view.queryByRole('dialog', { name: 'New idea' })).toBeNull();
      expect(view.getByText('It did not open. Check your connection and try again.')).toBeTruthy();
      expectFocusOn(button);
    } finally {
      load.mockRestore();
    }
  });
});

test('a second press while the chunk is on its way asks for it once', async () => {
  const real = projects.phoneCreate.load;
  let asks = 0;
  const load = spyOn(projects.phoneCreate, 'load').mockImplementation(() => {
    asks += 1;
    return real();
  });
  try {
    const { view } = await open();
    const button = within(headerOf(view)).getByRole('button', { name: 'New idea' });
    fireEvent.click(button);
    fireEvent.click(button);
    await settle();
    expect(asks).toBe(1);
    expect(view.getAllByRole('dialog', { name: 'New idea' })).toHaveLength(1);
  } finally {
    load.mockRestore();
  }
});

describe('the phone drawer', () => {
  test('offers New idea, which closes it and opens the sheet; closed, the focus is on the toggle', async () => {
    const { view } = await open();
    const drawer = await drawerOf(view);
    fireEvent.click(within(drawer).getByRole('button', { name: 'New idea' }));
    await settle();
    expect(view.queryByRole('dialog', { name: 'Workspace' })).toBeNull();
    expectFocusOn(titleOf(sheetOf(view)));
    fireEvent.keyDown(titleOf(sheetOf(view)), { key: 'Escape' });
    await settle();
    expectFocusOn(view.getByRole('button', { name: 'Open navigation' }));
  });

  test('a press whose chunk does not come says so, the focus on the toggle', async () => {
    const load = spyOn(projects.phoneCreate, 'load').mockImplementation(() =>
      Promise.reject(new Error('the chunk did not come')),
    );
    try {
      const { view } = await open();
      const drawer = await drawerOf(view);
      fireEvent.click(within(drawer).getByRole('button', { name: 'New idea' }));
      await settle();
      expect(view.queryByRole('dialog')).toBeNull();
      expect(view.getByText('It did not open. Check your connection and try again.')).toBeTruthy();
      expectFocusOn(view.getByRole('button', { name: 'Open navigation' }));
    } finally {
      load.mockRestore();
    }
  });

  test('on a Projects screen too, whose own toast says the saved idea', async () => {
    const { view, captures } = await open({ path: '/w/acme/projects' });
    const drawer = await drawerOf(view);
    fireEvent.click(within(drawer).getByRole('button', { name: 'New idea' }));
    await settle();
    await saveTitled(sheetOf(view), 'Pano sütun genişliği');
    expect(captures).toHaveLength(1);
    expect(lastAddress(view)).toMatch(/\/projects$/);
    expect(view.getByText('F-61 added to Ideas')).toBeTruthy();
  });
});

describe('who is offered it', () => {
  test('a guest is offered neither the header’s nor the drawer’s', async () => {
    const { view } = await open({ viewer: 'guest' });
    expect(within(headerOf(view)).queryByRole('button', { name: 'New idea' })).toBeNull();
    const drawer = await drawerOf(view);
    expect(within(drawer).queryByRole('button', { name: 'New idea' })).toBeNull();
  });

  test('a server without Projects offers neither', async () => {
    const { view } = await open({ viewer: 'noProjects' });
    expect(within(headerOf(view)).queryByRole('button', { name: 'New idea' })).toBeNull();
    const drawer = await drawerOf(view);
    expect(within(drawer).queryByRole('button', { name: 'New idea' })).toBeNull();
  });

  test('a wide window’s sidebar has no such button', async () => {
    const { view } = await open({ narrow: false });
    const sidebar = view.getByRole('complementary', { name: 'Workspace' });
    expect(within(sidebar).queryByRole('button', { name: 'New idea' })).toBeNull();
  });
});
