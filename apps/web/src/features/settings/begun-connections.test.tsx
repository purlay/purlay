/**
 * A company's domain, its sign-in connection and its directory begun and left by accident are there again (D-520, #2483), and
 * nothing that is a secret or gives a right is: the client secret has to be typed again and the leave to create accounts chosen
 * again, and the notice says so.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import type { BoundFunctions, queries } from '@testing-library/react';
import type { WorkspaceDirectory } from '@purlay/types/workspace-directory';
import type { CompanyIdentityConnection } from '@purlay/types/workspace-identity';
import { Outlet } from '../../app/outlet';
import type { Api } from '../../data/api';
import { ApiError } from '../../data/errors';
import { en } from '../../i18n/catalogue/en';
import { personLeft } from '../../lib/page-person';
import { expectNoAxeViolations } from '../../testing/axe';
import {
  COMPANY_CONNECTION,
  COMPANY_DOMAIN,
  COMPANY_METHODS,
} from '../../testing/company-identity';
import { installDom } from '../../testing/dom';
import { aSignedInApi, IDS, WHEN } from '../../testing/fixtures';
import { expectFocusOn } from '../../testing/focus';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';

installDom();

type View = Awaited<ReturnType<typeof renderApp>>;
type Scope = BoundFunctions<typeof queries>;

const BACK = /The draft you closed is back/;
const SECRET = 'never-kept-secret';
const views: View[] = [];
const closed = (view: View): void => {
  view.unmount();
  view.world.client.clear();
  views.splice(views.indexOf(view), 1);
};
beforeEach(personLeft);
afterEach(() => {
  for (const view of [...views]) closed(view);
});

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const open = async (section: string, api: Partial<Api>): Promise<View> => {
  const view = await renderApp(<Outlet />, {
    path: `/w/acme/settings/${section}`,
    api: aSignedInApi(api),
  });
  views.push(view);
  await within(await view.findByRole('main')).findByRole('heading', { level: 1 });
  await settle();
  return view;
};
const box = (scope: Scope, name: string): HTMLInputElement =>
  scope.getByRole<HTMLInputElement>('textbox', { name });

describe('company sign-in', () => {
  const openCompany = (
    connections: readonly CompanyIdentityConnection[],
    api: Partial<Api> = {},
  ): Promise<View> =>
    open('company', {
      authMethods: () => Promise.resolve(COMPANY_METHODS),
      companyDomains: () => Promise.resolve({ data: [COMPANY_DOMAIN], nextCursor: null }),
      companyConnections: () => Promise.resolve({ data: [...connections], nextCursor: null }),
      ...api,
    });
  const editor = async (view: View, name: string): Promise<Scope> => {
    await person().click(view.getByRole('button', { name }));
    return within(view.getByRole('region', { name }));
  };
  const secret = (scope: Scope): HTMLInputElement =>
    scope.getByLabelText<HTMLInputElement>('Client secret');

  test('a domain typed and not added is there again, and the field is empty once it was added', async () => {
    const first = await openCompany([]);
    await person().type(box(within(first.getByRole('main')), 'Domain'), 'şube.example');
    closed(first);
    const added: unknown[] = [];
    const again = await openCompany([], {
      createCompanyDomain: (_workspaceId, input) => {
        added.push(input);
        return Promise.resolve(COMPANY_DOMAIN);
      },
    });
    const main = within(again.getByRole('main'));
    expect(box(main, 'Domain').value).toBe('şube.example');
    expect(main.getByText(BACK)).toBeDefined();
    await person().click(main.getByRole('button', { name: 'Add domain' }));
    await settle();
    expect(added).toEqual([{ domain: 'şube.example' }]);
    expect(box(main, 'Domain').value).toBe('');
    closed(again);
    expect(within((await openCompany([])).getByRole('main')).queryByText(BACK)).toBeNull();
  });

  test('a domain begun is let go by Clear, and the focus is in its field', async () => {
    const first = await openCompany([]);
    await person().type(box(within(first.getByRole('main')), 'Domain'), 'şube.example');
    closed(first);
    const main = within((await openCompany([])).getByRole('main'));
    await person().click(main.getByRole('button', { name: 'Clear' }));
    expect(box(main, 'Domain').value).toBe('');
    expectFocusOn(box(main, 'Domain'));
    expect(main.queryByText(BACK)).toBeNull();
  });

  test('Clear lets go why a domain, or a provider, was not saved too', async () => {
    const lost = (): Promise<never> => Promise.reject(new ApiError(0, 'NETWORK', 'Lost.'));
    const first = await openCompany([COMPANY_CONNECTION]);
    await person().type(box(within(first.getByRole('main')), 'Domain'), 'şube.example');
    await person().type(box(await editor(first, 'Edit provider'), 'Provider name'), '!');
    closed(first);
    const again = await openCompany([COMPANY_CONNECTION], {
      createCompanyDomain: lost,
      updateCompanyConnection: lost,
    });
    const main = within(again.getByRole('main'));
    await person().click(main.getByRole('button', { name: 'Add domain' }));
    await settle();
    expect(main.getByRole('alert')).toBeDefined();
    await person().click(main.getByRole('button', { name: 'Clear' }));
    expect(main.queryAllByRole('alert').length).toBe(0);
    const back = await editor(again, 'Edit provider');
    await person().click(back.getByRole('button', { name: 'Save connection' }));
    await settle();
    expect(back.getByRole('alert')).toBeDefined();
    await person().click(back.getByRole('button', { name: 'Clear' }));
    expect(back.queryAllByRole('alert').length).toBe(0);
  });

  test('a new provider is there again without its secret, and Cancel ends it', async () => {
    const first = await openCompany([]);
    const typing = await editor(first, 'Add provider');
    await person().type(box(typing, 'Provider name'), 'Şube');
    await person().type(box(typing, 'Client ID'), 'branch-client');
    await person().type(secret(typing), SECRET);
    closed(first);

    const again = await openCompany([]);
    const back = await editor(again, 'Add provider');
    expect(box(back, 'Provider name').value).toBe('Şube');
    expect(box(back, 'Client ID').value).toBe('branch-client');
    expect(secret(back).value).toBe('');
    expect(
      back.getByText(
        'The draft you closed is back. Enter again, as secrets are not kept: Client secret',
      ),
    ).toBeDefined();
    await expectNoAxeViolations(again.getByRole('main'));
    await person().type(secret(back), 'x');
    expect(back.queryByText(/are not kept/)).toBeNull();
    await person().click(back.getByRole('button', { name: 'Cancel' }));
    expect(box(await editor(again, 'Add provider'), 'Provider name').value).toBe('');
  });

  test('a new provider made while its page was being left is not offered again', async () => {
    const answer = Promise.withResolvers<CompanyIdentityConnection>();
    const first = await openCompany([], { createCompanyConnection: () => answer.promise });
    const typing = await editor(first, 'Add provider');
    await person().type(box(typing, 'Provider name'), 'Branch');
    await person().type(box(typing, 'Issuer URL'), 'https://branch.example');
    await person().type(box(typing, 'Client ID'), 'branch-client');
    await person().type(secret(typing), SECRET);
    await person().click(typing.getByRole('button', { name: 'Save connection' }));
    closed(first);
    answer.resolve(COMPANY_CONNECTION);
    await settle();
    expect(box(await editor(await openCompany([]), 'Add provider'), 'Provider name').value).toBe(
      '',
    );
  });

  test('an edit is there again and says what somebody else changed; only its name is over theirs', async () => {
    const first = await openCompany([COMPANY_CONNECTION]);
    const typing = await editor(first, 'Edit provider');
    await person().type(box(typing, 'Provider name'), ' Türkiye');
    closed(first);
    const sent: unknown[] = [];
    const theirs = {
      ...COMPANY_CONNECTION,
      revision: IDS.incidents,
      name: 'Theirs',
      clientId: 'their-client',
    };
    const again = await openCompany([theirs], {
      updateCompanyConnection: (_workspaceId, _id, input) => {
        sent.push(input);
        return Promise.resolve(theirs);
      },
    });
    const back = await editor(again, 'Edit provider');
    expect(box(back, 'Provider name').value).toBe('Office Türkiye');
    expect(box(back, 'Client ID').value).toBe('their-client');
    expect(back.getByText(/Changed meanwhile: Provider name\./)).toBeDefined();
    expect(back.queryByText(/are not kept/)).toBeNull();
    await person().click(back.getByRole('button', { name: 'Save connection' }));
    await settle();
    expect(sent).toEqual([
      {
        name: 'Office Türkiye',
        issuer: COMPANY_CONNECTION.issuer,
        domainId: COMPANY_CONNECTION.domainId,
        clientId: 'their-client',
        revision: IDS.incidents,
      },
    ]);
  });

  test('an issuer with a password in it is not kept', async () => {
    const first = await openCompany([]);
    const typing = await editor(first, 'Add provider');
    await person().type(box(typing, 'Provider name'), 'Şube');
    await person().type(box(typing, 'Issuer URL'), `https://me:${SECRET}@branch.example`);
    closed(first);
    const back = await editor(await openCompany([]), 'Add provider');
    expect(box(back, 'Provider name').value).toBe('Şube');
    expect(box(back, 'Issuer URL').value).toBe('');
    expect(back.getByText(/Enter again, as secrets are not kept: Issuer URL$/)).toBeDefined();
  });

  test('one somebody else saved is loaded in place of what was written, which does not come back', async () => {
    let connection = COMPANY_CONNECTION;
    const view = await openCompany([], {
      companyConnections: () => Promise.resolve({ data: [connection], nextCursor: null }),
    });
    await person().type(box(await editor(view, 'Edit provider'), 'Provider name'), '!');
    connection = { ...COMPANY_CONNECTION, revision: IDS.incidents, name: 'Theirs' };
    await act(async () => {
      await view.world.client.invalidateQueries();
    });
    await settle();
    await person().click(view.getByRole('button', { name: en['company.connection.reload'] }));
    const loaded = within(view.getByRole('region', { name: 'Edit provider' }));
    expect(box(loaded, 'Provider name').value).toBe('Theirs');
    expect(loaded.queryByText(BACK)).toBeNull();
  });

  test('Clear puts back what is saved, and the focus in the first field', async () => {
    const first = await openCompany([COMPANY_CONNECTION]);
    await person().type(box(await editor(first, 'Edit provider'), 'Provider name'), '!');
    closed(first);
    const back = await editor(await openCompany([COMPANY_CONNECTION]), 'Edit provider');
    await person().click(back.getByRole('button', { name: 'Clear' }));
    expect(box(back, 'Provider name').value).toBe('Office');
    expectFocusOn(box(back, 'Provider name'));
  });
});

describe('the company directory', () => {
  const DIRECTORY: WorkspaceDirectory = {
    id: IDS.browse,
    revision: IDS.me,
    name: 'Office directory',
    enabled: true,
    allowCreate: false,
    connectionId: COMPANY_CONNECTION.id,
    claim: 'sub',
    scimUrl: `https://purlay.test/scim/v2/${IDS.browse}`,
    credentials: [],
    createdAt: WHEN,
    updatedAt: WHEN,
  };
  const LEAVE = 'Allow directory provisioning to create new accounts';
  const openDirectory = (api: Partial<Api> = {}): Promise<View> =>
    open('directory', {
      workspaceDirectories: () => Promise.resolve({ data: [DIRECTORY], nextCursor: null }),
      companyConnections: () =>
        Promise.resolve({
          data: [{ ...COMPANY_CONNECTION, enabled: true, ready: true }],
          nextCursor: null,
        }),
      ...api,
    });
  const adding = async (view: View): Promise<Scope> => {
    await person().click(view.getByRole('button', { name: 'Add directory' }));
    const form = within(await view.findByRole('dialog', { name: 'Add directory' }));
    await form.findByRole('option', { name: 'Office' });
    return form;
  };

  test('closed with Escape it is there again, but not the leave to create accounts, which is to be chosen again', async () => {
    const view = await openDirectory();
    const first = await adding(view);
    await person().type(box(first, 'Name'), 'Personel dizini');
    await person().selectOptions(
      first.getByRole('combobox', { name: 'Company sign-in connection' }),
      COMPANY_CONNECTION.id,
    );
    await person().selectOptions(
      first.getByRole('combobox', { name: 'Immutable identity claim' }),
      'oid',
    );
    await person().click(first.getByRole('checkbox', { name: LEAVE }));
    await person().keyboard('{Escape}');
    expect(view.queryByRole('dialog')).toBeNull();

    const again = await adding(view);
    expect(box(again, 'Name').value).toBe('Personel dizini');
    expect(
      again.getByRole<HTMLSelectElement>('combobox', { name: 'Company sign-in connection' }).value,
    ).toBe(COMPANY_CONNECTION.id);
    expect(
      again.getByRole<HTMLSelectElement>('combobox', { name: 'Immutable identity claim' }).value,
    ).toBe('oid');
    expect(again.getByRole<HTMLInputElement>('checkbox', { name: LEAVE }).checked).toBe(false);
    expect(again.getByText(`The draft you closed is back. Choose again: ${LEAVE}`)).toBeDefined();
    await expectNoAxeViolations(view.getByRole('dialog'));
    await person().click(again.getByRole('checkbox', { name: LEAVE }));
    expect(again.queryByText(/Choose again/)).toBeNull();
    await person().click(again.getByRole('button', { name: 'Cancel' }));
    expect(box(await adding(view), 'Name').value).toBe('');
  });

  test('made, nothing of it comes back; refused, all of it does', async () => {
    let refused = true;
    const view = await openDirectory({
      createWorkspaceDirectory: () =>
        refused
          ? Promise.reject(new ApiError(0, 'NETWORK', 'offline'))
          : Promise.resolve(DIRECTORY),
    });
    const first = await adding(view);
    await person().type(box(first, 'Name'), 'Staff');
    await person().selectOptions(
      first.getByRole('combobox', { name: 'Company sign-in connection' }),
      COMPANY_CONNECTION.id,
    );
    await person().click(first.getByRole('button', { name: 'Save' }));
    await settle();
    await person().keyboard('{Escape}');
    const still = await adding(view);
    await person().click(still.getByRole('button', { name: 'Save' }));
    await settle();
    expect(still.getByRole('alert')).toBeDefined();
    await person().click(still.getByRole('button', { name: 'Clear' }));
    expect(still.queryAllByRole('alert').length).toBe(0);
    await person().type(box(still, 'Name'), 'Staff');
    await person().selectOptions(
      still.getByRole('combobox', { name: 'Company sign-in connection' }),
      COMPANY_CONNECTION.id,
    );
    await person().keyboard('{Escape}');
    refused = false;
    const again = await adding(view);
    expect(box(again, 'Name').value).toBe('Staff');
    await person().click(again.getByRole('button', { name: 'Save' }));
    await settle();
    expect(view.queryByRole('dialog')).toBeNull();
    const third = await adding(view);
    expect(box(third, 'Name').value).toBe('');
    expect(third.queryByText(BACK)).toBeNull();
  });

  test('an edit says who else renamed it meanwhile, and Clear puts theirs back', async () => {
    let directory = DIRECTORY;
    const view = await openDirectory({
      workspaceDirectories: () => Promise.resolve({ data: [directory], nextCursor: null }),
    });
    await person().click(view.getByRole('button', { name: 'Manage directory' }));
    await person().click(await view.findByRole('button', { name: 'Edit directory' }));
    let form = within(view.getByRole('dialog', { name: 'Edit directory' }));
    await person().type(box(form, 'Name'), ' two');
    await person().keyboard('{Escape}');
    directory = { ...DIRECTORY, revision: IDS.alice, name: 'Theirs' };
    await act(async () => {
      await view.world.client.invalidateQueries({ queryKey: ['workspace-provisioning'] });
    });
    await person().click(view.getByRole('button', { name: 'Edit directory' }));
    form = within(view.getByRole('dialog', { name: 'Edit directory' }));
    expect(box(form, 'Name').value).toBe('Office directory two');
    expect(form.getByText(/Changed meanwhile: Name\./)).toBeDefined();
    await person().click(form.getByRole('button', { name: 'Clear' }));
    expect(box(form, 'Name').value).toBe('Theirs');
    expectFocusOn(box(form, 'Name'));
  });
});
