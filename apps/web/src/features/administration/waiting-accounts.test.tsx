/** The count of accounts waiting on the console's pages (D-560). */
import { describe, expect, setSystemTime, test } from 'bun:test';
import { STALE_AFTER_MS } from '../../app/query-client';
import { waitFor, within } from '@testing-library/react';
import type { ServerUser } from '@purlay/types';
import type { Api } from '../../data/api';
import { installDom } from '../../testing/dom';
import { aSession } from '../../testing/fixtures';
import { person } from '../../testing/user';
import { ADMIN_USER, adminJson, renderAdministration } from '../../testing/administration';

installDom();

const ONE = '1 account is waiting for approval';
const applicant: ServerUser = {
  ...ADMIN_USER,
  id: '00000000-0000-4000-8000-0000000000a3',
  admissionState: 'pending',
};
const administrator =
  (waitingAccounts?: number): Api['me'] =>
  () =>
    Promise.resolve({
      ...aSession(),
      isServerAdmin: true,
      ...(waitingAccounts === undefined ? {} : { waitingAccounts }),
    });

describe('accounts waiting, on every page of the console', () => {
  test.each(['overview', 'workspaces', 'users', 'audit'])('%s says how many', async (section) => {
    const view = await renderAdministration(section, undefined, {
      api: { me: administrator(3) },
    });
    // The Users entry, and the closed sections' button on a phone (hidden by the style alone).
    const marks = await view.findAllByRole('img', {
      name: '3 accounts are waiting for approval',
    });
    expect(marks).toHaveLength(2);
    expect(view.getByRole('link', { name: /Users and administrators/ }).textContent).toContain('3');
  });

  test.each([0, undefined])('nothing is marked where the server says %p', async (waiting) => {
    const view = await renderAdministration('overview', undefined, {
      api: { me: administrator(waiting) },
    });
    await view.findByRole('link', { name: 'Users and administrators' });
    expect(view.queryAllByRole('img', { name: /waiting for approval/ })).toHaveLength(0);
  });

  test('an account that came to wait is counted on the next page, once the answer is old', async () => {
    let waiting = 0;
    const view = await renderAdministration('overview', undefined, {
      api: { me: () => administrator(waiting)() },
    });
    const next = await view.findByRole('link', { name: 'Workspaces' });
    waiting = 1;
    setSystemTime(new Date(Date.now() + STALE_AFTER_MS + 1_000));
    try {
      await person().click(next);
      expect(await view.findAllByRole('img', { name: ONE })).toHaveLength(2);
    } finally {
      setSystemTime();
    }
  });

  test('an open menu says it once, on the entry', async () => {
    const view = await renderAdministration('overview', undefined, {
      api: { me: administrator(1) },
    });
    await view.findAllByRole('img', { name: ONE });
    await person().click(view.getByRole('button', { name: 'Sections' }));
    expect(view.getAllByRole('img', { name: ONE })).toHaveLength(1);
  });

  test.each(['Approve account', 'Deny admission'])(
    '%s takes the mark away at once',
    async (act) => {
      let waiting = 1;
      const view = await renderAdministration(
        'users',
        (call) => {
          if (call.method === 'GET' && call.path.startsWith('/api/server/users?'))
            return adminJson({ data: waiting === 0 ? [] : [applicant], nextCursor: null });
          if (call.path.endsWith('/admission')) waiting = 0;
          return undefined;
        },
        { api: { me: () => administrator(waiting)() } },
      );
      await view.findAllByRole('img', { name: ONE });
      const user = person();
      await user.click(await view.findByRole('button', { name: act }));
      await user.click(within(view.getByRole('dialog')).getByRole('button', { name: act }));
      await waitFor(() => {
        expect(view.queryAllByRole('img', { name: ONE })).toHaveLength(0);
      });
    },
  );
});
