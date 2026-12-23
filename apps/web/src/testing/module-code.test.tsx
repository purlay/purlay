/**
 * `renderApp` reads the modules' code before it draws an address in a workspace. The frame with Projects alone was looked at
 * after four turns, and asked for nothing of Projects when the code came later; here it lands late on purpose.
 */
import { expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import { installDom } from './dom';
import { landLate } from './land-late';

installDom();

await landLate(require.resolve('../features/projects/no-project-screen'));
await landLate(require.resolve('../features/projects/projects-sidebar'));
await landLate(require.resolve('../features/projects/rail-counts'));

const { Outlet } = await import('../app/outlet');
const { anApi } = await import('./fake-api');
const { aSession, someMembers } = await import('./fixtures');
const { renderApp } = await import('./render');

test('a workspace is drawn with its modules’ code in, even when that code lands late', async () => {
  const view = await renderApp(<Outlet />, {
    path: '/w/acme/projects',
    api: anApi({
      me: () => Promise.resolve({ ...aSession(), modules: ['projects'] }),
      members: () => Promise.resolve(someMembers()),
      quietHours: () => Promise.resolve({ quietHours: null, timeZone: null }),
      projectOverview: () => Promise.resolve({ rows: [], noProjectCount: 3, myOpenCount: 0 }),
    }),
  });
  for (let turn = 0; turn < 4; turn += 1)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  expect(view.getByRole('heading', { level: 1, name: 'Overview' })).toBeDefined();
});
