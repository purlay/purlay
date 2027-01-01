import { describe, expect, spyOn, test } from 'bun:test';
import { act, waitFor, within, type BoundFunctions, type queries } from '@testing-library/react';
import type { ServerUser, ServerUserDetail } from '@purlay/types';
import { ApiError } from '../../data/errors';
import { installDom } from '../../testing/dom';
import { expectFocusOn } from '../../testing/focus';
import { aSession } from '../../testing/fixtures';
import { person } from '../../testing/user';
import {
  ADMIN_STAMP,
  ADMIN_USER,
  ADMIN_WORKSPACE,
  adminError,
  adminJson,
  chooseAct,
  renderAdministration,
} from '../../testing/administration';
installDom();
const account: ServerUser = { ...ADMIN_USER, id: '00000000-0000-4000-8000-0000000000a2' };
const settle = async (): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

describe('server account operations', () => {
  const UNVERIFIED = 'The account’s email address is not verified yet.';
  const NO_MAIL =
    'This server sends no email, so the address cannot be verified. The person has to choose their password by the link first, and sign in by that password alone.';
  test.each([
    { server: 'without mail', sends: false, may: true, reason: null },
    { server: 'without mail', sends: false, may: false, reason: NO_MAIL },
    { server: 'with mail', sends: true, may: false, reason: UNVERIFIED },
    {
      server: 'without mail, older than the field',
      sends: false,
      may: undefined,
      reason: UNVERIFIED,
    },
  ])(
    'on a server $server the role is offered as it says ($may)',
    async ({ sends, may, reason }) => {
      const view = await renderAdministration(
        'users',
        (call) =>
          call.method === 'GET' && call.path.startsWith('/api/server/users?')
            ? adminJson({
                data: [
                  {
                    ...account,
                    emailVerified: false,
                    ...(may === undefined ? {} : { mayAdministrate: may }),
                  },
                ],
                nextCursor: null,
              })
            : undefined,
        {
          api: {
            authMethods: () =>
              Promise.resolve({
                github: false,
                email: false,
                oidc: null,
                google: false,
                signUp: 'invite-only' as const,
                password: true,
                passwordReset: sends,
              }),
          },
        },
      );
      await person().click(await view.findByRole('button', { name: /^More for/ }));
      const grant = view.getByRole('menuitem', { name: 'Grant administrator access' });
      await waitFor(() => {
        expect(
          document.getElementById(grant.getAttribute('aria-describedby') ?? '')?.textContent ??
            null,
        ).toBe(reason);
      });
      expect(grant.getAttribute('aria-disabled') === 'true').toBe(reason !== null);
      view.unmount();
    },
  );
  test('a row draws one act and the rest are in a menu named for the person', async () => {
    const view = await renderAdministration('users', (call) =>
      call.method === 'GET' && call.path.startsWith('/api/server/users?')
        ? adminJson({
            data: [
              { ...account, emailVerified: false },
              {
                ...account,
                id: crypto.randomUUID(),
                displayName: 'Waiting Person',
                admissionState: 'pending',
              },
            ],
            nextCursor: null,
          })
        : undefined,
    );
    const row = async (name: string): Promise<BoundFunctions<typeof queries>> =>
      within((await view.findByRole('heading', { name })).closest('li') ?? document.body);
    const drawn = (of: BoundFunctions<typeof queries>): string[] =>
      of.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent);
    const approved = await row(account.displayName);
    expect(drawn(approved)).toEqual(['Account details', `More for ${account.displayName}`]);
    const waiting = await row('Waiting Person');
    expect(drawn(waiting)).toEqual([
      'Approve account',
      'Deny admission',
      'More for Waiting Person',
    ]);
    const items = (): string[] => view.getAllByRole('menuitem').map((item) => item.textContent);
    await person().click(approved.getByRole('button', { name: /^More for/ }));
    expect(items()).toEqual([
      'Password link',
      'Grant administrator accessThe account’s email address is not verified yet.',
      'Sign out everywhere',
      'Suspend',
    ]);
    await person().keyboard('{Escape}');
    // By the keyboard the arrows reach the item that is off, its reason is its description, and choosing it does nothing.
    approved.getByRole('button', { name: /^More for/ }).focus();
    await person().keyboard('{Enter}{ArrowDown}');
    const grant = view.getByRole('menuitem', { name: 'Grant administrator access' });
    expectFocusOn(grant);
    expect(grant.getAttribute('aria-disabled')).toBe('true');
    expect(document.getElementById(grant.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'The account’s email address is not verified yet.',
    );
    await person().keyboard('{Enter}');
    expect(view.getByRole('menu')).toBeDefined();
    expect(view.queryByRole('dialog')).toBeNull();
    await person().keyboard('{Escape}');
    await person().click(waiting.getByRole('button', { name: /^More for/ }));
    expect(items()).toEqual([
      'Account details',
      'Grant administrator accessThe account has not been approved yet.',
      'Sign out everywhere',
    ]);
    view.unmount();
  });
  test('the selection bound holds across pages and Escape cancels an idle confirmation', async () => {
    const users = Array.from({ length: 50 }, (_, index) => ({
      ...account,
      id: crypto.randomUUID(),
      displayName: `Pending ${String(index)}`,
      admissionState: 'pending',
    }));
    const last = {
      ...account,
      id: crypto.randomUUID(),
      displayName: 'Beyond limit',
      admissionState: 'pending',
    };
    const view = await renderAdministration('users', (call) =>
      call.path.startsWith('/api/server/users?')
        ? adminJson({
            data: call.path.includes('after=') ? [last] : users,
            nextCursor: call.path.includes('after=') ? null : users.at(-1)?.id,
          })
        : undefined,
    );
    await person().click(
      await view.findByRole('button', { name: 'Select pending accounts on this page' }),
    );
    expect(view.getByText('50 selected')).toBeDefined();
    await person().click(view.getByRole('button', { name: 'Next page' }));
    expect(await view.findByRole('checkbox', { name: 'Select Beyond limit' })).toHaveProperty(
      'disabled',
      true,
    );
    expect(
      view.getByRole('button', { name: 'Select pending accounts on this page' }),
    ).toHaveProperty('disabled', true);
    await person().click(view.getByRole('button', { name: 'Approve selected accounts' }));
    expect(within(view.getByRole('dialog')).getAllByRole('listitem')).toHaveLength(50);
    await person().keyboard('{Escape}');
    expect(view.queryByRole('dialog')).toBeNull();
    expect(view.calls.some((call) => call.path === '/api/server/users/approve')).toBe(false);
    view.unmount();
  });
  test.each([true, false])(
    'a pending batch disables overlapping actions and navigation cancels unstarted work (valid reply: %s)',
    async (valid) => {
      let finish: (value: unknown) => void = () => undefined;
      const view = await renderAdministration('users', (call) => {
        if (call.path.startsWith('/api/server/users?'))
          return adminJson({ data: [{ ...account, admissionState: 'pending' }], nextCursor: null });
        if (call.path === '/api/server/users/approve')
          return new Response(
            new ReadableStream<Uint8Array>({
              start(controller): void {
                finish = (value): void => {
                  controller.enqueue(new TextEncoder().encode(JSON.stringify(value)));
                  controller.close();
                };
              },
            }),
            { headers: { 'content-type': 'application/json' } },
          );
        return undefined;
      });
      await person().click(
        await view.findByRole('button', { name: 'Select pending accounts on this page' }),
      );
      await person().click(view.getByRole('button', { name: 'Approve selected accounts' }));
      const dialog = within(view.getByRole('dialog'));
      await person().click(dialog.getByRole('button', { name: 'Confirm approvals' }));
      await person().click(dialog.getByRole('button', { name: 'Confirm approvals' }));
      expect(view.calls.filter((call) => call.path === '/api/server/users/approve')).toHaveLength(
        1,
      );
      expect(view.getByLabelText('Status')).toHaveProperty('disabled', true);
      expect(dialog.getByRole('button', { name: 'Cancel' })).toHaveProperty('disabled', true);
      await person().keyboard('{Escape}');
      expect(view.getByRole('dialog')).toBeDefined();
      const signal = view.calls.find((call) => call.path === '/api/server/users/approve')?.signal;
      expect(signal?.aborted).toBe(false);
      const count = view.calls.length;
      view.unmount();
      expect(signal?.aborted).toBe(true);
      await act(async () => {
        finish(
          valid ? { results: [{ userId: account.id, outcome: 'approved' }] } : { wrong: true },
        );
        await Promise.resolve();
      });
      await settle();
      expect(view.calls).toHaveLength(count);
    },
  );
  test('selection survives pages, cancellation sends nothing and changing the filter clears selection', async () => {
    const second = {
      ...account,
      id: '00000000-0000-4000-8000-0000000000a3',
      displayName: 'Grace Hopper',
    };
    const view = await renderAdministration('users', (call) =>
      call.path.startsWith('/api/server/users?')
        ? adminJson({
            data: [
              { ...(call.path.includes('after=') ? second : account), admissionState: 'pending' },
            ],
            nextCursor: call.path.includes('after=') ? null : account.id,
          })
        : undefined,
    );
    await person().click(await view.findByRole('checkbox', { name: 'Select Ada Lovelace' }));
    await person().click(view.getByRole('button', { name: 'Next page' }));
    await person().click(await view.findByRole('checkbox', { name: 'Select Grace Hopper' }));
    expect(view.getByText('2 selected')).toBeDefined();
    await person().click(view.getByRole('button', { name: 'Approve selected accounts' }));
    const dialog = within(view.getByRole('dialog'));
    expect(dialog.getByText('Ada Lovelace')).toBeDefined();
    expect(dialog.getByText('Grace Hopper')).toBeDefined();
    await person().click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(view.calls.some((call) => call.path === '/api/server/users/approve')).toBe(false);
    await person().click(view.getByRole('button', { name: 'Clear selection' }));
    expect(view.getByText('0 selected')).toBeDefined();
    await person().click(view.getByRole('checkbox', { name: 'Select Grace Hopper' }));
    await person().selectOptions(view.getByLabelText('Status'), 'pending');
    await person().click(view.getByRole('button', { name: 'Search' }));
    expect(await view.findByText('0 selected')).toBeDefined();
    expect(view.getByRole('button', { name: 'Approve selected accounts' })).toHaveProperty(
      'disabled',
      true,
    );
    view.unmount();
  });

  test('an unconfirmed batch keeps selection and offers an explicit refresh and retry', async () => {
    let fail = true;
    const view = await renderAdministration('users', (call) => {
      if (call.path.startsWith('/api/server/users?'))
        return adminJson({ data: [{ ...account, admissionState: 'pending' }], nextCursor: null });
      if (call.path === '/api/server/users/approve')
        return fail
          ? adminError()
          : adminJson({ results: [{ userId: account.id, outcome: 'approved' }] });
      return undefined;
    });
    await person().click(
      await view.findByRole('button', { name: 'Select pending accounts on this page' }),
    );
    await person().click(view.getByRole('button', { name: 'Approve selected accounts' }));
    await person().click(
      within(view.getByRole('dialog')).getByRole('button', { name: 'Confirm approvals' }),
    );
    expect(
      await view.findByText(
        'Could not confirm the approval results. Refresh accounts before retrying.',
      ),
    ).toBeDefined();
    expect(view.queryByRole('region', { name: 'Approval results' })).toBeNull();
    const reads = view.calls.filter((call) => call.path.startsWith('/api/server/users?')).length;
    await person().click(view.getByRole('button', { name: 'Refresh accounts' }));
    await waitFor(() => {
      expect(
        view.calls.filter((call) => call.path.startsWith('/api/server/users?')).length,
      ).toBeGreaterThan(reads);
    });
    fail = false;
    await person().click(view.getByRole('button', { name: 'Approve selected accounts' }));
    await person().click(
      within(view.getByRole('dialog')).getByRole('button', { name: 'Confirm approvals' }),
    );
    expect(await view.findByRole('region', { name: 'Approval results' })).toBeDefined();
    view.unmount();
  });
  test('a named batch keeps per-account outcomes and retains only unsuccessful selections for explicit retry', async () => {
    const second = {
      ...account,
      id: '00000000-0000-4000-8000-0000000000a3',
      displayName: 'Grace Hopper',
    };
    let attempts = 0;
    const view = await renderAdministration('users', (call) => {
      if (call.method === 'GET' && call.path.startsWith('/api/server/users?'))
        return adminJson({
          data: [account, second].map((u) => ({ ...u, admissionState: 'pending' })),
          nextCursor: null,
        });
      if (call.path === '/api/server/users/approve') {
        attempts++;
        return adminJson({
          results:
            attempts === 1
              ? [
                  { userId: account.id, outcome: 'approved' },
                  { userId: second.id, outcome: 'refused' },
                ]
              : [{ userId: second.id, outcome: 'approved' }],
        });
      }
      return undefined;
    });
    await person().click(
      await view.findByRole('button', { name: 'Select pending accounts on this page' }),
    );
    await person().click(view.getByRole('button', { name: 'Approve selected accounts' }));
    const dialog = within(view.getByRole('dialog', { name: 'Approve selected accounts' }));
    expect(dialog.getByText('Grace Hopper')).toBeDefined();
    expect(dialog.getByText('Ada Lovelace')).toBeDefined();
    await person().click(dialog.getByRole('button', { name: 'Confirm approvals' }));
    const results = within(await view.findByRole('region', { name: 'Approval results' }));
    expect(await results.findByText('Not approved; status or permissions changed.')).toBeDefined();
    expect(results.getByText('Approved')).toBeDefined();
    expect(view.calls.find((call) => call.path === '/api/server/users/approve')?.body).toEqual({
      userIds: [account.id, second.id],
    });
    expect(view.getByRole('checkbox', { name: 'Select Grace Hopper' })).toHaveProperty(
      'checked',
      true,
    );
    await person().click(view.getByRole('button', { name: 'Approve selected accounts' }));
    await person().click(
      within(view.getByRole('dialog')).getByRole('button', { name: 'Confirm approvals' }),
    );
    await waitFor(() => {
      expect(attempts).toBe(2);
    });
    expect(
      view.calls.filter((call) => call.path === '/api/server/users/approve').at(-1)?.body,
    ).toEqual({ userIds: [second.id] });
    view.unmount();
  });
  test('two-step verification is turned off for somebody else who has it on, after it is confirmed', async () => {
    let on = true;
    const view = await renderAdministration('users', (call) => {
      if (call.method === 'GET' && call.path.startsWith('/api/server/users?'))
        return adminJson({
          data: [
            { ...account, twoFactor: on },
            { ...account, id: ADMIN_USER.id, displayName: 'Me Myself', twoFactor: true },
          ],
          nextCursor: null,
        });
      if (call.path.endsWith('/two-factor/off')) {
        on = false;
        return new Response(null, { status: 204 });
      }
      return undefined;
    });
    // One's own is not offered here: it asks for one's password and a code, on Sessions & account.
    await chooseAct(view, 'Turn off two-step verification');
    const dialog = within(view.getByRole('dialog'));
    expect(
      dialog.getByText(
        `${account.displayName} will sign in without a code, and their backup codes stop working. Make sure it is really them who asked.`,
      ),
    ).toBeDefined();
    expect(view.calls.some((call) => call.method !== 'GET')).toBe(false);
    await person().click(dialog.getByRole('button', { name: 'Turn off two-step verification' }));
    expect(await view.findByText('Change saved')).toBeDefined();
    expect(view.calls.find((call) => call.method !== 'GET')).toMatchObject({
      method: 'POST',
      path: `/api/server/users/${account.id}/two-factor/off`,
    });
    await person().click(view.getAllByRole('button', { name: /^More for / })[0] ?? document.body);
    expect(view.queryByRole('menuitem', { name: 'Turn off two-step verification' })).toBeNull();
    view.unmount();
  });
  test.each(['grant', 'revoke', 'endSessions', 'suspend', 'approve', 'deny'] as const)(
    '%s requires confirmation and posts only its defined change',
    async (action) => {
      const record = {
        ...account,
        isServerAdmin: action === 'revoke',
        admissionState:
          action === 'approve' || action === 'deny' ? ('pending' as const) : ('approved' as const),
      };
      const view = await renderAdministration('users', (call) =>
        call.method === 'GET' && call.path.startsWith('/api/server/users?')
          ? adminJson({ data: [record], nextCursor: null })
          : undefined,
      );
      const label = {
        grant: 'Grant administrator access',
        revoke: 'Remove administrator access',
        endSessions: 'Sign out everywhere',
        suspend: 'Suspend',
        approve: 'Approve account',
        deny: 'Deny admission',
      }[action];
      await chooseAct(view, label);
      expect(view.calls.some((call) => call.method !== 'GET')).toBe(false);
      // The question and its button name the act; red is for what takes something away.
      const dialog = within(
        view.getByRole('dialog', { name: action === 'suspend' ? 'Suspend account' : label }),
      );
      const confirm = dialog.getByRole('button', { name: label });
      expect(confirm.className).toContain(
        action === 'grant' || action === 'approve' ? 'bg-primary' : 'bg-danger-fill',
      );
      await person().click(confirm);
      expect(await view.findByText('Change saved')).toBeDefined();
      const sent = view.calls.find((call) => call.method !== 'GET');
      expect(sent).toBeDefined();
      expect(sent?.path).toBe(
        `/api/server/${action === 'suspend' ? 'accounts' : 'users'}/${account.id}/${action === 'grant' || action === 'revoke' ? 'admin' : action === 'endSessions' ? 'revoke-sessions' : action === 'suspend' ? 'suspension' : 'admission'}`,
      );
      expect(sent?.body).toEqual(
        action === 'grant' || action === 'revoke'
          ? { isServerAdmin: action === 'grant' }
          : action === 'approve' || action === 'deny'
            ? { decision: action === 'approve' ? 'approved' : 'denied' }
            : action === 'endSessions'
              ? {}
              : undefined,
      );
      view.unmount();
    },
  );
  test('Escape leaves the question, and nothing is changed', async () => {
    const view = await renderAdministration('users', (call) =>
      call.method === 'GET' && call.path.startsWith('/api/server/users?')
        ? adminJson({ data: [account], nextCursor: null })
        : undefined,
    );
    await chooseAct(view, 'Sign out everywhere');
    expect(view.getByRole('dialog', { name: 'Sign out everywhere' })).toBeDefined();
    await person().keyboard('{Escape}');
    expect(view.queryByRole('dialog')).toBeNull();
    expect(view.calls.some((call) => call.method !== 'GET')).toBe(false);
    view.unmount();
  });
  test('suspending says first which workspaces it leaves without an owner, and waits for that', async () => {
    let answer: (response: Response) => void = () => undefined;
    const view = await renderAdministration('users', (call) => {
      if (call.method !== 'GET') return undefined;
      if (call.path.startsWith('/api/server/users?'))
        return adminJson({ data: [account], nextCursor: null });
      if (call.path.startsWith(`/api/server/users/${account.id}`))
        return new Promise<Response>((resolve) => {
          answer = resolve;
        });
      return undefined;
    });
    const detail = (soleOwnerships: ServerUserDetail['soleOwnerships']): Response =>
      adminJson({
        user: account,
        memberships: [],
        nextCursor: null,
        activeSessions: 1,
        lastSeenAt: null,
        soleOwnerships,
      } satisfies ServerUserDetail);
    const ask = async (): Promise<BoundFunctions<typeof queries>> => {
      await chooseAct(view, 'Suspend');
      return within(view.getByRole('dialog'));
    };
    const confirm = (dialog: BoundFunctions<typeof queries>): HTMLElement =>
      dialog.getByRole('button', { name: 'Suspend' });

    let dialog = await ask();
    expect(
      dialog.getByText('Checking which workspaces this leaves without an owner…'),
    ).toBeDefined();
    expect(confirm(dialog).hasAttribute('disabled')).toBe(true);
    answer(detail({ count: 1, workspaceNames: ['Research'] }));
    expect(
      await dialog.findByText(
        'No owner who can sign in will be left in Research. Until the suspension is lifted, nobody there can make another owner or delete the workspace; a server administrator can hand it to a member from its page under Workspaces.',
      ),
    ).toBeDefined();
    expect(confirm(dialog).hasAttribute('disabled')).toBe(false);
    await person().click(dialog.getByRole('button', { name: 'Cancel' }));

    // Asked again, it is read again: another owner may have gone meanwhile.
    dialog = await ask();
    expect(confirm(dialog).hasAttribute('disabled')).toBe(true);
    answer(detail({ count: 7, workspaceNames: ['A', 'B', 'C', 'D', 'E'] }));
    expect(
      await dialog.findByText(
        /^No owner who can sign in will be left in A, B, C, D, E,? and 2 others\./,
      ),
    ).toBeDefined();
    await person().click(dialog.getByRole('button', { name: 'Cancel' }));

    // One that takes nothing from anybody says nothing more.
    dialog = await ask();
    answer(detail({ count: 0, workspaceNames: [] }));
    await waitFor(() => {
      expect(confirm(dialog).hasAttribute('disabled')).toBe(false);
    });
    expect(dialog.queryByText(/No owner/)).toBeNull();
    await person().click(dialog.getByRole('button', { name: 'Cancel' }));

    // Unknown is said, and does not keep an administrator from suspending somebody.
    dialog = await ask();
    answer(adminError());
    expect((await dialog.findByRole('alert')).textContent).toStartWith('Could not check');
    await person().click(confirm(dialog));
    expect(await view.findByText('Change saved')).toBeDefined();
    view.unmount();
  });
  test('a server that does not say what a suspension leaves behind does not hold it up', async () => {
    const limit = new AbortController();
    const timeout = spyOn(AbortSignal, 'timeout').mockReturnValue(limit.signal);
    try {
      const view = await renderAdministration('users', (call) => {
        if (call.method !== 'GET') return undefined;
        if (call.path.startsWith('/api/server/users?'))
          return adminJson({ data: [account], nextCursor: null });
        if (call.path.startsWith(`/api/server/users/${account.id}?`))
          return new Promise<Response>((_, reject) => {
            call.signal?.addEventListener('abort', () => {
              reject(new DOMException('Too slow', 'TimeoutError'));
            });
          });
        return undefined;
      });
      await chooseAct(view, 'Suspend');
      const dialog = within(view.getByRole('dialog'));
      const confirm = dialog.getByRole('button', { name: 'Suspend' });
      expect(confirm.hasAttribute('disabled')).toBe(true);
      limit.abort();
      expect((await dialog.findByRole('alert')).textContent).toStartWith('Could not check');
      expect(confirm.hasAttribute('disabled')).toBe(false);
      view.unmount();
    } finally {
      timeout.mockRestore();
    }
  });
  test('one’s own sessions: the dialog says this browser is signed out too, and the page goes to sign-in', async () => {
    let refuse = true;
    let ended = false;
    const view = await renderAdministration(
      'users',
      (call) => {
        if (call.method === 'GET' && call.path.startsWith('/api/server/users?'))
          return adminJson({ data: [{ ...ADMIN_USER, isServerAdmin: true }], nextCursor: null });
        if (!call.path.endsWith('/revoke-sessions')) return undefined;
        if (refuse) return adminError();
        ended = true;
        return undefined;
      },
      {
        api: {
          me: () =>
            ended
              ? Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'x'))
              : Promise.resolve({ ...aSession(), isServerAdmin: true, memberships: [] }),
        },
      },
    );
    await chooseAct(view, 'Sign out everywhere');
    const dialog = within(view.getByRole('dialog'));
    expect(
      dialog.getByText(
        'Every active session of yours will end, this browser’s too. You will need to sign in again.',
      ),
    ).toBeDefined();
    // Refused, nothing is forgotten: the dialog says so and stays.
    await person().click(dialog.getByRole('button', { name: 'Sign out everywhere' }));
    expect(await dialog.findByRole('alert')).toBeDefined();
    expect(view.world.history.stack).toEqual(['/server/users']);
    refuse = false;
    const before = view.calls.length;
    await person().click(dialog.getByRole('button', { name: 'Sign out everywhere' }));
    await waitFor(() => {
      expect(view.world.history.stack).toEqual(['/sign-in']);
    });
    // Nothing of the console is asked for with a session that is gone.
    expect(view.calls.slice(before).map((call) => call.path)).toEqual([
      `/api/server/users/${ADMIN_USER.id}/revoke-sessions`,
    ]);
    view.unmount();
  });
  test('the last administrator’s role is not taken, and the dialog says why', async () => {
    const view = await renderAdministration('users', (call) => {
      if (call.method === 'GET' && call.path.startsWith('/api/server/users?'))
        return adminJson({ data: [{ ...account, isServerAdmin: true }], nextCursor: null });
      if (call.path.endsWith('/admin'))
        return Response.json(
          {
            error: {
              code: 'FORBIDDEN',
              message: 'The server must keep at least one active administrator.',
              details: { reason: 'last-administrator' },
            },
          },
          { status: 403 },
        );
      return undefined;
    });
    await chooseAct(view, 'Remove administrator access');
    const dialog = within(view.getByRole('dialog'));
    await person().click(dialog.getByRole('button', { name: 'Remove administrator access' }));
    expect(
      await dialog.findByText(
        'This is the server’s last active administrator. Make somebody else an administrator first.',
      ),
    ).toBeDefined();
    view.unmount();
  });

  test('restoring is immediate; a refused suspension stays open for retry, and cancel takes nothing', async () => {
    let suspended = true;
    let fail = true;
    const view = await renderAdministration('users', (call) => {
      if (call.method === 'GET' && call.path.startsWith('/api/server/users?'))
        return adminJson({
          data: [{ ...account, suspendedAt: suspended ? ADMIN_STAMP : null, emailVerified: false }],
          nextCursor: null,
        });
      if (call.path.startsWith(`/api/server/users/${account.id}?`))
        return adminJson({
          user: account,
          memberships: [],
          nextCursor: null,
          activeSessions: 0,
          lastSeenAt: null,
          soleOwnerships: { count: 0, workspaceNames: [] },
        } satisfies ServerUserDetail);
      if (call.path.endsWith('/suspension')) {
        if (call.method === 'DELETE') {
          suspended = false;
          return new Response(null, { status: 204 });
        }
        if (fail) return adminError();
        suspended = true;
        return new Response(null, { status: 204 });
      }
      return undefined;
    });
    await chooseAct(view, 'Lift suspension');
    expect(await view.findByText('Change saved')).toBeDefined();
    await person().click(view.getByRole('button', { name: /^More for / }));
    const grant = view.getByRole('menuitem', { name: 'Grant administrator access' });
    // A dead item says why, under it.
    expect(grant.getAttribute('aria-disabled')).toBe('true');
    expect(grant.getAttribute('aria-describedby')).not.toBeNull();
    await person().keyboard('{Escape}');
    await chooseAct(view, 'Suspend');
    await person().click(within(view.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(view.queryByRole('dialog')).toBeNull();
    await chooseAct(view, 'Suspend');
    await person().click(within(view.getByRole('dialog')).getByRole('button', { name: 'Suspend' }));
    expect(await within(view.getByRole('dialog')).findByRole('alert')).toBeDefined();
    fail = false;
    await person().click(within(view.getByRole('dialog')).getByRole('button', { name: 'Suspend' }));
    await waitFor(() => {
      expect(view.queryByRole('dialog')).toBeNull();
    });
    await person().click(view.getByRole('button', { name: /^More for / }));
    expect(view.getByRole('menuitem', { name: 'Lift suspension' })).toBeDefined();
    view.unmount();
  });
  test('a change is said on its own row, and a suspended or waiting account does not read as an active one', async () => {
    const waiting: ServerUser = {
      ...account,
      id: '00000000-0000-4000-8000-0000000000a3',
      displayName: 'Bekleyen Kişi',
      admissionState: 'pending',
    };
    let suspended = true;
    const view = await renderAdministration('users', (call) => {
      if (call.method === 'GET' && call.path.startsWith('/api/server/users?'))
        return adminJson({
          data: [{ ...account, suspendedAt: suspended ? ADMIN_STAMP : null }, waiting],
          nextCursor: null,
        });
      if (call.path.endsWith('/suspension') && call.method === 'DELETE') {
        suspended = false;
        return new Response(null, { status: 204 });
      }
      return undefined;
    });
    expect((await view.findByText('Suspended', { selector: 'span' })).className).toContain(
      'text-danger-text',
    );
    expect(view.getByText('Awaiting approval', { selector: 'span' }).className).toContain(
      'text-warning-text',
    );
    await chooseAct(view, 'Lift suspension');
    const saved = await view.findByText('Change saved');
    expect(saved.getAttribute('role')).toBe('status');
    expect(saved.closest('li')?.textContent).toContain(account.displayName);
    expect((await view.findByText('Active', { selector: 'span' })).className).not.toContain(
      'rounded-pill',
    );
    view.unmount();
  });
  test('account details read last activity, active sessions and paginated memberships, and return focus when closed', async () => {
    const view = await renderAdministration('users', (call) => {
      if (call.path.startsWith('/api/server/users?'))
        return adminJson({ data: [account], nextCursor: null });
      if (call.path.startsWith(`/api/server/users/${account.id}`))
        return adminJson({
          user: account,
          lastSeenAt: ADMIN_STAMP,
          memberships: call.path.includes('after=')
            ? []
            : [
                {
                  workspaceId: ADMIN_WORKSPACE.id,
                  workspaceName: 'Research team',
                  workspaceSlug: 'research',
                  role: 'owner',
                },
              ],
          nextCursor: call.path.includes('after=') ? null : ADMIN_WORKSPACE.id,
          activeSessions: 2,
          soleOwnerships: { count: 0, workspaceNames: [] },
        });
      return undefined;
    });
    const opener = await view.findByRole('button', { name: 'Account details' });
    await person().click(opener);
    const dialog = within(view.getByRole('dialog'));
    expect(await dialog.findByText(/Research team/)).toBeDefined();
    expect(dialog.getByText('2')).toBeDefined();
    expect(dialog.getByText(/^\w{3} \d+, \d{4}.* or later$/)).toBeDefined();
    await person().click(dialog.getByRole('button', { name: 'Next page' }));
    expect(await dialog.findByText('No matching records')).toBeDefined();
    await person().click(dialog.getByRole('button', { name: 'Previous page' }));
    expect(await dialog.findByText(/Research team/)).toBeDefined();
    await person().click(dialog.getByRole('button', { name: 'Close' }));
    expect(view.queryByRole('dialog')).toBeNull();
    view.unmount();
  });
  test('an account with no open session and a failed details read are recoverable, and filters select each account status', async () => {
    let fail = true;
    const view = await renderAdministration('users', (call) => {
      if (call.path.startsWith('/api/server/users?'))
        return adminJson({ data: [account], nextCursor: null });
      if (call.path.startsWith(`/api/server/users/${account.id}`))
        return fail
          ? adminError()
          : adminJson({
              user: account,
              memberships: [],
              nextCursor: null,
              activeSessions: 0,
              lastSeenAt: null,
              soleOwnerships: { count: 0, workspaceNames: [] },
            });
      return undefined;
    });
    await person().click(await view.findByRole('button', { name: 'Account details' }));
    const dialog = within(view.getByRole('dialog'));
    fail = false;
    await person().click(await dialog.findByRole('button', { name: 'Retry' }));
    expect(await dialog.findByText('Not known: no open session')).toBeDefined();
    await person().keyboard('{Escape}');
    for (const status of ['active', 'suspended', 'admins', 'pending', 'denied', '']) {
      await person().selectOptions(view.getByLabelText('Status'), status);
      await person().click(view.getByRole('button', { name: 'Search' }));
      await settle();
    }
    expect(view.calls.some((call) => call.path.includes('status=pending'))).toBe(true);
    view.unmount();
  });
  test('an empty census is explicit and a lost server role hides cached account metadata', async () => {
    const empty = await renderAdministration('users');
    expect(await empty.findByText('No matching records')).toBeDefined();
    empty.unmount();
    const denied = await renderAdministration('users', () =>
      adminJson({ error: { code: 'ROUTE_NOT_FOUND', message: 'No such route.' } }, 404),
    );
    expect(await denied.findByText('Nothing here')).toBeDefined();
    denied.unmount();
  });
});
