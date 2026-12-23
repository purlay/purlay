/**
 * The workspace's front door (design §6.10): chat's where the workspace has chat, else the first product door of the
 * registry, else the core's notice. Through the real frame, over the strict fake, so a request for what a module the server
 * does not run would answer fails by its name.
 */
import { describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import type { ModuleId } from '@purlay/types';
import { Outlet } from '../../app/outlet';
import { installDom } from '../../testing/dom';
import { anApi } from '../../testing/fake-api';
import { IDS, aSession, someChannels, someMembers } from '../../testing/fixtures';
import { readModuleCode } from '../../testing/module-code';
import { renderApp } from '../../testing/render';

installDom();

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 5; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const open = async (
  modules: readonly ModuleId[],
): Promise<Awaited<ReturnType<typeof renderApp>>> => {
  const view = await renderApp(<Outlet />, {
    path: '/w/acme',
    api: anApi({
      me: () => Promise.resolve({ ...aSession(), modules: [...modules] }),
      members: () => Promise.resolve(someMembers()),
      channels: () => Promise.resolve(someChannels()),
      quietHours: () => Promise.resolve({ quietHours: null, timeZone: null }),
      projectOverview: () => Promise.resolve({ rows: [], noProjectCount: 0, myOpenCount: 0 }),
    }),
  });
  await settle();
  return view;
};

describe('the workspace’s front door', () => {
  test('without chat, the first product’s door: Projects’ Overview, in place of the bare address', async () => {
    // The address it is opened at names no module to read first.
    await readModuleCode('/w/acme/projects');
    const view = await open(['projects']);
    expect(view.world.history.stack).toEqual(['/w/acme/projects']);
    expect(view.getByRole('heading', { level: 1, name: 'Overview' })).toBeDefined();
  });

  test('with chat and projects, the channel, as before', async () => {
    const view = await open(['chat', 'projects']);
    expect(view.world.history.stack.at(-1)).toBe(`/w/acme/c/${IDS.api}`);
  });

  test('with no module, the core’s notice', async () => {
    const view = await open([]);
    expect(view.world.history.stack).toEqual(['/w/acme']);
    expect(view.getByRole('heading', { level: 1, name: 'Your workspace' })).toBeDefined();
  });
});
