/** Handing a workspace nobody can run to one of its members (D-567): where it is offered, and what the window says. */
import { describe, expect, test } from 'bun:test';
import { act, waitFor } from '@testing-library/react';
import type { ServerWorkspace, ServerWorkspaceCandidate } from '@purlay/types';
import { expectFocusOn } from '../../testing/focus';
import { installDom } from '../../testing/dom';
import { person } from '../../testing/user';
import {
  ADMIN_STAMP,
  ADMIN_WORKSPACE,
  adminJson,
  renderAdministration,
} from '../../testing/administration';

installDom();

const OUT = {
  id: ADMIN_WORKSPACE.id,
  displayName: 'Selin Aydınlıoğlu',
  email: 'selin@example.test',
  suspended: true,
  canSignIn: false,
};
const NEXT: ServerWorkspaceCandidate = {
  id: '01890000-0000-7000-8000-000000000002',
  displayName: 'Şükrü Büyükkaraağaçlıgil',
  email: 'sukru@example.test',
  role: 'admin',
};
const ADRIFT: ServerWorkspace = { ...ADMIN_WORKSPACE, hasUsableOwner: false, owners: [OUT] };
const CANDIDATES = '/owner-candidates';

interface Answers {
  readonly workspace?: Partial<ServerWorkspace> | (() => Partial<ServerWorkspace>);
  readonly members?: (path: string) => Response | Promise<Response>;
  readonly handOver?: () => Response;
  readonly mails?: boolean;
}

const page = ({
  workspace = {},
  members = (): Response => adminJson({ data: [NEXT], nextCursor: null }),
  handOver = (): Response => adminJson(ADMIN_WORKSPACE),
  mails = true,
}: Answers = {}): ReturnType<typeof renderAdministration> =>
  renderAdministration(`workspaces/${ADMIN_WORKSPACE.id}`, (call) => {
    if (call.path.includes(CANDIDATES)) return members(call.path);
    if (call.path.endsWith('/owner')) return handOver();
    if (call.path.includes('waiting-letters'))
      return adminJson({ on: false, sendsMail: mails, addressVerified: true, applies: false });
    return call.path.startsWith('/api/server/workspaces')
      ? adminJson({ ...ADRIFT, ...(typeof workspace === 'function' ? workspace() : workspace) })
      : undefined;
  });

const refusedWith = (code: string, status: number, reason?: string): Response =>
  adminJson(
    {
      error: { code, message: 'Refused', ...(reason === undefined ? {} : { details: { reason } }) },
    },
    status,
  );

const opened = async (answers?: Answers): ReturnType<typeof renderAdministration> => {
  const view = await page(answers);
  await person().click(await view.findByRole('button', { name: 'Hand over…' }));
  return view;
};

const settle = async (): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

describe('handing a workspace over', () => {
  test('is offered only where no owner can sign in, and the members are not read before it is asked', async () => {
    const owned = await page({
      workspace: { hasUsableOwner: true, owners: [{ ...OUT, suspended: false, canSignIn: true }] },
    });
    expect(await owned.findByText(/They hand over ownership themselves/)).toBeDefined();
    expect(owned.queryByRole('button', { name: 'Hand over…' })).toBeNull();
    owned.unmount();
    const going = await page({ workspace: { deletedAt: ADMIN_STAMP } });
    await going.findByText('selin@example.test');
    expect(going.queryByRole('button', { name: 'Hand over…' })).toBeNull();
    going.unmount();
    const adrift = await page();
    await adrift.findByRole('button', { name: 'Hand over…' });
    expect(adrift.calls.some((call) => call.path.includes(CANDIDATES))).toBe(false);
    adrift.unmount();
    const nobody = await page({ workspace: { owners: [], ownerCount: 0 } });
    await person().click(await nobody.findByRole('button', { name: 'Hand over…' }));
    expect(await nobody.findByText(/^It has no owner/)).toBeDefined();
  });

  test('names the members with address and role, and hands over to the one chosen', async () => {
    const view = await opened();
    const choice = await view.findByRole('radio', { name: NEXT.displayName });
    expect(view.getByText('sukru@example.test, Admin')).toBeDefined();
    expect(view.getByText(/get an e-mail/)).toBeDefined();
    const submit = view.getByRole('button', { name: 'Hand over' });
    expect(submit.hasAttribute('disabled')).toBe(true);
    await person().click(choice);
    await person().click(submit);
    await waitFor(() => {
      expect(view.queryByRole('dialog')).toBeNull();
    });
    expect(view.calls.find((call) => call.path.endsWith('/owner'))?.body).toEqual({
      userId: NEXT.id,
    });
  });

  test('a server that sends no mail says nothing of one, and a long list is read in pages', async () => {
    const view = await opened({
      mails: false,
      members: (path) =>
        adminJson(
          path.includes('after=')
            ? {
                data: [{ ...NEXT, id: ADMIN_WORKSPACE.id, displayName: 'Zeynep' }],
                nextCursor: null,
              }
            : { data: [NEXT], nextCursor: NEXT.id },
        ),
    });
    await person().click(await view.findByRole('button', { name: 'Show more members' }));
    expect(await view.findByRole('radio', { name: 'Zeynep' })).toBeDefined();
    expect(view.queryByRole('button', { name: 'Show more members' })).toBeNull();
    expect(view.queryByText(/get an e-mail/)).toBeNull();
  });

  test('says that nobody can take it, and offers to read again what could not be read', async () => {
    const empty = await opened({ members: () => adminJson({ data: [], nextCursor: null }) });
    expect(await empty.findByText(/^No member can take it/)).toBeDefined();
    expect(empty.getByRole('button', { name: 'Hand over' }).hasAttribute('disabled')).toBe(true);
    empty.unmount();
    let failures = 1;
    const failing = await opened({
      members: () => {
        failures -= 1;
        return failures >= 0
          ? refusedWith('INTERNAL', 500)
          : adminJson({ data: [NEXT], nextCursor: null });
      },
    });
    await person().click(await failing.findByRole('button', { name: 'Retry' }));
    expect(await failing.findByRole('radio', { name: NEXT.displayName })).toBeDefined();
  });

  test('an owner who came back meanwhile is said, and nothing more is offered', async () => {
    const view = await opened({
      handOver: () => refusedWith('FORBIDDEN', 403, 'owner-can-sign-in'),
    });
    await person().click(await view.findByRole('radio', { name: NEXT.displayName }));
    await person().click(view.getByRole('button', { name: 'Hand over' }));
    expect(await view.findByText(/One of its owners can sign in now/)).toBeDefined();
    // One of the two: not that the owner cannot sign in and that one can.
    expect(view.getByRole('dialog').textContent).not.toContain('cannot sign in');
    expect(view.queryByRole('button', { name: 'Hand over' })).toBeNull();
    expect(view.queryByRole('radio')).toBeNull();
    const reads = view.calls.length;
    await person().click(view.getAllByRole('button', { name: 'Close' }).at(-1) ?? document.body);
    await settle();
    expect(view.calls.length).toBeGreaterThan(reads);
  });

  test('a member who can no longer be chosen is said, and the members are read again', async () => {
    const view = await opened({
      handOver: () => refusedWith('FORBIDDEN', 403, 'guest'),
    });
    await person().click(await view.findByRole('radio', { name: NEXT.displayName }));
    await person().click(view.getByRole('button', { name: 'Hand over' }));
    expect(await view.findByText(/can no longer be chosen/)).toBeDefined();
    expect(view.getByRole('button', { name: 'Hand over' }).hasAttribute('disabled')).toBe(true);
    expect(view.calls.filter((call) => call.path.includes(CANDIDATES)).length).toBeGreaterThan(1);
  });

  test('a further page that cannot be read is said, and asked for again', async () => {
    let failures = 1;
    const view = await opened({
      members: (path) => {
        if (!path.includes('after=')) return adminJson({ data: [NEXT], nextCursor: NEXT.id });
        failures -= 1;
        return failures >= 0
          ? refusedWith('INTERNAL', 500)
          : adminJson({
              data: [{ ...NEXT, id: ADMIN_WORKSPACE.id, displayName: 'Zeynep' }],
              nextCursor: null,
            });
      },
    });
    await person().click(await view.findByRole('button', { name: 'Show more members' }));
    expect(await view.findByText('More members could not be read.')).toBeDefined();
    expect(view.getByRole('radio', { name: NEXT.displayName })).toBeDefined();
    await person().click(view.getByRole('button', { name: 'Retry' }));
    expect(await view.findByRole('radio', { name: 'Zeynep' })).toBeDefined();
    expect(view.queryByText('More members could not be read.')).toBeNull();
  });

  test('a member whom the directory keeps is said in words of their own', async () => {
    const view = await opened({
      handOver: () => refusedWith('WORKSPACE_MEMBERSHIP_MANAGED', 409),
    });
    await person().click(await view.findByRole('radio', { name: NEXT.displayName }));
    await person().click(view.getByRole('button', { name: 'Hand over' }));
    expect(await view.findByText(/company’s directory manages/)).toBeDefined();
    expect(view.calls.filter((call) => call.path.includes(CANDIDATES)).length).toBeGreaterThan(1);
  });

  test('says that former owners stay owners', async () => {
    const view = await opened();
    expect(await view.findByText(/Whoever owned it before stays an owner\./)).toBeDefined();
  });

  test('the focus lands on the page’s heading once it is handed over', async () => {
    const view = await opened();
    await person().click(await view.findByRole('radio', { name: NEXT.displayName }));
    await person().click(view.getByRole('button', { name: 'Hand over' }));
    await waitFor(() => {
      expectFocusOn(view.getByRole('heading', { level: 1, name: 'Research team' }));
    });
  });

  test('the focus lands there too once the window that said an owner came back is closed', async () => {
    let back = false;
    const view = await opened({
      workspace: () => (back ? { hasUsableOwner: true } : {}),
      handOver: () => {
        back = true;
        return refusedWith('FORBIDDEN', 403, 'owner-can-sign-in');
      },
    });
    await person().click(await view.findByRole('radio', { name: NEXT.displayName }));
    await person().click(view.getByRole('button', { name: 'Hand over' }));
    await view.findByText(/One of its owners can sign in now/);
    await person().click(view.getAllByRole('button', { name: 'Close' }).at(-1) ?? document.body);
    await waitFor(() => {
      expect(view.queryByRole('button', { name: 'Hand over…' })).toBeNull();
    });
    expectFocusOn(view.getByRole('heading', { level: 1, name: 'Research team' }));
  });

  test('a session too old is asked to sign in again', async () => {
    const view = await opened({
      handOver: () => refusedWith('REAUTHENTICATION_REQUIRED', 403),
    });
    await person().click(await view.findByRole('radio', { name: NEXT.displayName }));
    await person().click(view.getByRole('button', { name: 'Hand over' }));
    expect(await view.findByRole('button', { name: /Sign in again/ })).toBeDefined();
  });
});
