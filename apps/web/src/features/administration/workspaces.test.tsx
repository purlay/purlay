import { describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import type { ServerWorkspace } from '@purlay/types';
import { installDom } from '../../testing/dom';
import { person } from '../../testing/user';
import {
  ADMIN_STAMP,
  ADMIN_WORKSPACE,
  adminError,
  adminJson,
  renderAdministration,
} from '../../testing/administration';
installDom();
const PAGE = `workspaces/${ADMIN_WORKSPACE.id}`;
const settle = async (): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};
describe('global workspace inventory', () => {
  test('search and status filters reset pages; data view exposes retention without changing owner policy', async () => {
    for (const section of ['workspaces', 'data']) {
      const view = await renderAdministration(section, (call) =>
        call.path.startsWith('/api/server/workspaces')
          ? adminJson({
              data: [
                {
                  ...ADMIN_WORKSPACE,
                  deletedAt: ADMIN_STAMP,
                  purgedAt: ADMIN_STAMP,
                  owners: [],
                  ownerCount: 0,
                  retentionDays: null,
                },
              ],
              nextCursor: call.path.includes('after=') ? null : ADMIN_WORKSPACE.id,
            })
          : undefined,
      );
      // The list says who and how much; only the storage view says how long history is kept.
      if (section === 'data') expect(await view.findByText('Forever')).toBeDefined();
      else expect(await view.findByText('Deleted')).toBeDefined();
      expect(view.queryByRole('button', { name: 'Change quota' })).toBeNull();
      await person().click(view.getByRole('button', { name: 'Next page' }));
      await settle();
      await person().click(view.getByRole('button', { name: 'Previous page' }));
      await settle();
      await person().type(view.getByLabelText('Search by name or slug'), 'Research');
      for (const status of ['active', 'deleted', 'full', '']) {
        await person().selectOptions(view.getByLabelText('Status'), status);
        await person().click(view.getByRole('button', { name: 'Search' }));
        await settle();
      }
      expect(view.calls.some((call) => call.path.includes('status=full'))).toBe(true);
      view.unmount();
    }
  });
  test('a suspended owner is marked, and a workspace no owner can sign in to; the storage view leaves both out', async () => {
    const [ada, bob] = [
      {
        id: ADMIN_WORKSPACE.id,
        displayName: 'Ada Lovelace',
        email: 'ada@example.test',
        suspended: true,
        canSignIn: false,
      },
      {
        id: ADMIN_WORKSPACE.id,
        displayName: 'Bob',
        email: 'bob@example.test',
        suspended: false,
        canSignIn: true,
      },
    ];
    const open = async (
      section: string,
      workspace: Partial<ServerWorkspace>,
    ): ReturnType<typeof renderAdministration> =>
      await renderAdministration(section, (call) =>
        call.path.startsWith('/api/server/workspaces')
          ? adminJson({ data: [{ ...ADMIN_WORKSPACE, ...workspace }], nextCursor: null })
          : undefined,
      );
    const owned = await open('workspaces', { owners: [ada, bob], hasUsableOwner: true });
    expect(await owned.findByText('Owner: Ada Lovelace (suspended), Bob')).toBeDefined();
    expect(owned.queryByText('No owner can sign in')).toBeNull();
    owned.unmount();
    const ownerless = await open('workspaces', { owners: [ada], hasUsableOwner: false });
    expect(await ownerless.findByText('No owner can sign in')).toBeDefined();
    ownerless.unmount();
    // One on its way out needs no owner, and the storage view says nothing of owners at all.
    const deleted = await open('workspaces', { hasUsableOwner: false, deletedAt: ADMIN_STAMP });
    expect(await deleted.findByText('Owner: Ada Lovelace')).toBeDefined();
    expect(deleted.getByText('Being deleted')).toBeDefined();
    expect(deleted.queryByText('No owner can sign in')).toBeNull();
    deleted.unmount();
    const data = await open('data', { hasUsableOwner: false });
    expect(await data.findByText('Research team')).toBeDefined();
    expect(data.queryByText('No owner can sign in')).toBeNull();
    data.unmount();
  });
  test('empty results, quota failure, dismissal and retry are explicit', async () => {
    const empty = await renderAdministration('workspaces');
    expect(await empty.findByText('No workspaces yet')).toBeDefined();
    await person().type(empty.getByLabelText('Search by name or slug'), 'nothing');
    await person().click(empty.getByRole('button', { name: 'Search' }));
    expect(await empty.findByText('No matching records')).toBeDefined();
    empty.unmount();
    let fail = true;
    const view = await renderAdministration(PAGE, (call) =>
      call.method === 'GET' && call.path === `/api/server/workspaces/${ADMIN_WORKSPACE.id}`
        ? adminJson(ADMIN_WORKSPACE)
        : call.path.endsWith('/quota') && fail
          ? adminError()
          : undefined,
    );
    await person().click(await view.findByRole('button', { name: 'Change quota…' }));
    let dialog = within(view.getByRole('dialog'));
    await person().click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(view.queryByRole('dialog')).toBeNull();
    await person().click(view.getByRole('button', { name: 'Change quota…' }));
    dialog = within(view.getByRole('dialog'));
    await person().click(dialog.getByRole('button', { name: 'Save quota' }));
    expect(await dialog.findByRole('alert')).toBeDefined();
    await person().keyboard('{Escape}');
    expect(view.queryByRole('dialog')).toBeNull();
    fail = false;
    await person().click(view.getByRole('button', { name: 'Change quota…' }));
    dialog = within(view.getByRole('dialog'));
    await person().click(dialog.getByLabelText('Quota in bytes'));
    await person().keyboard('{Enter}');
    await settle();
    expect(view.queryByRole('dialog')).toBeNull();
    view.unmount();
  });
  test('the modules of a workspace are said one by one, only what changed is sent, and a refusal is shown', async () => {
    const withModules = {
      ...ADMIN_WORKSPACE,
      modules: [
        {
          module: 'projects',
          state: 'inherit',
          effective: true,
          validUntil: null,
          source: null,
          running: true,
        },
        {
          module: 'tasks',
          state: 'on',
          effective: true,
          validUntil: null,
          source: 'operator',
          running: true,
        },
      ],
    };
    let refuse = true;
    const view = await renderAdministration(PAGE, (call) => {
      if (call.method === 'GET' && call.path.startsWith('/api/server/workspaces'))
        return adminJson(withModules);
      if (call.path.endsWith('/modules') && refuse)
        return adminJson(
          { error: { code: 'MODULE_REQUIRES', message: 'The module requires projects.' } },
          409,
        );
      return undefined;
    });
    await person().click(await view.findByRole('button', { name: 'Change modules…' }));
    let dialog = within(view.getByRole('dialog'));
    // Nothing changed: saving sends nothing and closes.
    await person().click(dialog.getByRole('button', { name: 'Save modules' }));
    await settle();
    expect(view.calls.filter((call) => call.path.endsWith('/modules'))).toEqual([]);
    expect(view.queryByRole('dialog')).toBeNull();

    await person().click(view.getByRole('button', { name: 'Change modules…' }));
    dialog = within(view.getByRole('dialog'));
    await person().selectOptions(dialog.getByLabelText('Projects'), 'off');
    await person().click(dialog.getByRole('button', { name: 'Save modules' }));
    expect(await dialog.findByRole('alert')).toBeDefined();
    const sent = view.calls.filter((call) => call.path.endsWith('/modules'));
    expect(sent.map((call) => call.path)).toEqual([
      `/api/server/workspaces/${ADMIN_WORKSPACE.id}/modules`,
    ]);
    expect(sent[0]?.body).toEqual({ module: 'projects', state: 'off' });

    // Escape leaves it as Cancel does; the form submitted by its own means says what the button says.
    await person().keyboard('{Escape}');
    expect(view.queryByRole('dialog')).toBeNull();
    refuse = false;
    await person().click(view.getByRole('button', { name: 'Change modules…' }));
    dialog = within(view.getByRole('dialog'));
    await person().selectOptions(dialog.getByLabelText('tasks'), 'inherit');
    const form = view.getByRole('dialog').querySelector('form');
    if (form === null) throw new Error('the dialog has no form');
    fireEvent.submit(form);
    await settle();
    expect(view.queryByRole('dialog')).toBeNull();
    expect(
      view.calls.filter((call) => call.path.endsWith('/modules')).map((call) => call.body),
    ).toEqual([
      { module: 'projects', state: 'off' },
      { module: 'tasks', state: 'inherit' },
    ]);
    view.unmount();
  });
});

describe('one workspace’s page', () => {
  const page = (workspace: Partial<ServerWorkspace>): ReturnType<typeof renderAdministration> =>
    renderAdministration(PAGE, (call) =>
      call.path.startsWith('/api/server/workspaces')
        ? adminJson({ ...ADMIN_WORKSPACE, ...workspace })
        : undefined,
    );
  test('says who has it and what it may use, and nothing that cannot be done is offered', async () => {
    const owner = {
      id: ADMIN_WORKSPACE.id,
      displayName: 'Bob',
      email: 'bob@example.test',
      suspended: false,
      canSignIn: true,
    };
    const view = await page({
      owners: [owner],
      ownerCount: 3,
      retentionDays: null,
      modules: [
        {
          module: 'projects',
          state: 'inherit',
          effective: true,
          validUntil: null,
          source: null,
          running: true,
        },
        {
          module: 'tasks',
          state: 'off',
          effective: false,
          validUntil: null,
          source: 'operator',
          running: true,
        },
      ],
    });
    expect(await view.findByRole('heading', { level: 1, name: 'Research team' })).toBeDefined();
    expect(view.getByText('Active')).toBeDefined();
    expect(view.getByText(/You cannot see the messages/)).toBeDefined();
    expect(view.getByText('Can sign in')).toBeDefined();
    expect(view.getByText(/And 2 more owners/)).toBeDefined();
    expect(view.getByText('Projects on (the server’s default), tasks off')).toBeDefined();
    expect(view.getByRole('link', { name: 'Workspaces', current: false })).toBeDefined();
    expect(view.queryByRole('button', { name: /Suspend|Delete/ })).toBeNull();
    view.unmount();
  });
  test('an owner who cannot sign in, and a workspace on its way out, are said as they are', async () => {
    const out = await page({
      hasUsableOwner: false,
      owners: [
        {
          id: ADMIN_WORKSPACE.id,
          displayName: 'Bob',
          email: 'bob@example.test',
          suspended: true,
          canSignIn: false,
        },
        {
          id: '01890000-0000-7000-8000-000000000001',
          displayName: 'Cy',
          email: 'cy@example.test',
          suspended: false,
          canSignIn: false,
        },
      ],
      ownerCount: 2,
    });
    expect(await out.findByText(/^No owner can sign in:/)).toBeDefined();
    expect(out.getByText('Account suspended')).toBeDefined();
    expect(out.getByText('Cannot sign in')).toBeDefined();
    expect(out.getByText('bob@example.test')).toBeDefined();
    expect(out.getByRole('button', { name: 'Hand over…' })).toBeDefined();
    out.unmount();
    for (const [purgedAt, said] of [
      [null, 'Being deleted'],
      [ADMIN_STAMP, 'Deleted'],
    ] as const) {
      const view = await page({ deletedAt: ADMIN_STAMP, purgedAt, owners: [], ownerCount: 0 });
      expect(await view.findByText(said)).toBeDefined();
      expect(view.queryByRole('button', { name: 'Change quota' })).toBeNull();
      view.unmount();
    }
  });
  test('one that is not there says so', async () => {
    const view = await renderAdministration(PAGE, (call) =>
      call.path.startsWith('/api/server/workspaces')
        ? adminJson({ error: { code: 'WORKSPACE_NOT_FOUND', message: 'No.' } }, 404)
        : undefined,
    );
    expect(await view.findByText('Nothing here')).toBeDefined();
    view.unmount();
  });
});

describe('a workspace made for somebody', () => {
  const opened = async (
    refusal?: () => Response,
  ): Promise<Awaited<ReturnType<typeof renderAdministration>>> => {
    const view = await renderAdministration('workspaces', (call) => {
      if (call.method === 'POST' && call.path === '/api/server/workspaces')
        return refusal?.() ?? adminJson(ADMIN_WORKSPACE, 201);
      return call.path === `/api/server/workspaces/${ADMIN_WORKSPACE.id}`
        ? adminJson(ADMIN_WORKSPACE)
        : undefined;
    });
    await person().click(await view.findByRole('button', { name: 'Make a workspace' }));
    return view;
  };
  const filled = async (view: Awaited<ReturnType<typeof opened>>): Promise<void> => {
    const dialog = within(view.getByRole('dialog'));
    await person().type(dialog.getByLabelText('Workspace name'), 'Akasya Mimarlık');
    await person().type(dialog.getByLabelText('Their e-mail address'), 'elif@example.test');
    await person().click(dialog.getByRole('button', { name: 'Make the workspace' }));
    await settle();
  };

  test.each([
    [true, true],
    [false, false],
  ])('the e-mail is spoken of only where the server sends mail (%p)', async (sendsMail, said) => {
    const view = await renderAdministration('workspaces', (call) =>
      call.path === '/api/server/waiting-letters'
        ? adminJson({ on: false, sendsMail, addressVerified: true, applies: false })
        : undefined,
    );
    await person().click(await view.findByRole('button', { name: 'Make a workspace' }));
    await settle();
    expect(view.queryByText(/confirmed their address, an e-mail goes to them\./) !== null).toBe(
      said,
    );
  });

  test('the short name follows the name, what was asked is sent, and its page opens', async () => {
    const view = await opened();
    await filled(view);
    expect(view.calls.find((call) => call.method === 'POST')?.body).toEqual({
      name: 'Akasya Mimarlık',
      slug: 'akasya-mimarlik',
      ownerEmail: 'elif@example.test',
    });
    expect(await view.findByRole('heading', { level: 1, name: 'Research team' })).toBeDefined();
    expect(view.queryByRole('dialog')).toBeNull();
    view.unmount();
  });

  test.each([
    ['WORKSPACE_SLUG_TAKEN', 409, undefined, 'Short name', /already/],
    ['USER_NOT_FOUND', 404, undefined, 'Their e-mail address', /No account/],
    [
      'FORBIDDEN',
      403,
      { reason: 'owner-unavailable' },
      'Their e-mail address',
      /cannot sign in now/,
    ],
    [
      'FORBIDDEN',
      403,
      { reason: 'no-way-in' },
      'Their e-mail address',
      /no way to sign in.*a password link under Users and administrators/,
    ],
    ['VALIDATION_FAILED', 400, { fields: { name: 'name' } }, 'Workspace name', /name/i],
    [
      'VALIDATION_FAILED',
      400,
      { fields: { ownerEmail: 'format' } },
      'Their e-mail address',
      /address/,
    ],
  ] as const)('%s is said under its field', async (code, status, details, label, said) => {
    const view = await opened(() =>
      adminJson({ error: { code, message: 'No.', ...(details ? { details } : {}) } }, status),
    );
    await filled(view);
    const field = within(view.getByRole('dialog')).getByLabelText(label);
    expect(field.getAttribute('aria-invalid')).toBe('true');
    const described = (field.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ');
    expect(described).toMatch(said);
    view.unmount();
  });

  test('what is missing is said before anything is sent, and another failure is said in the dialog', async () => {
    const view = await opened(() => adminError());
    const dialog = within(view.getByRole('dialog'));
    const make = dialog.getByRole('button', { name: 'Make the workspace' });
    await person().click(make);
    expect(dialog.getByLabelText('Workspace name').getAttribute('aria-invalid')).toBe('true');
    await person().type(dialog.getByLabelText('Workspace name'), '!!');
    await person().click(make);
    expect(dialog.getByLabelText('Short name').getAttribute('aria-invalid')).toBe('true');
    await person().type(dialog.getByLabelText('Short name'), 'made');
    await person().click(make);
    expect(dialog.getByLabelText('Their e-mail address').getAttribute('aria-invalid')).toBe('true');
    expect(view.calls.filter((call) => call.method === 'POST')).toEqual([]);
    await person().type(dialog.getByLabelText('Their e-mail address'), 'elif@example.test');
    await person().click(make);
    expect(await dialog.findByRole('alert')).toBeDefined();
    await person().keyboard('{Escape}');
    expect(view.queryByRole('dialog')).toBeNull();
    await person().click(view.getByRole('button', { name: 'Make a workspace' }));
    await person().click(within(view.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(view.queryByRole('dialog')).toBeNull();
    view.unmount();
  });
});
