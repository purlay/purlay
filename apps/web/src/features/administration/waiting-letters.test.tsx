/** The administrator's own choice of the letters that accounts wait (D-559), over the accounts. */
import { describe, expect, test } from 'bun:test';
import type { ServerWaitingLetters } from '@purlay/types';
import { installDom } from '../../testing/dom';
import {
  ADMIN_USER,
  adminError,
  adminJson,
  renderAdministration,
  type AdministrationCall,
} from '../../testing/administration';
import { expectNoAxeViolations } from '../../testing/axe';
import { person } from '../../testing/user';

installDom();

const PATH = '/api/server/waiting-letters';
const NAME = 'Email me when an account waits for approval';
const ON: ServerWaitingLetters = {
  on: true,
  sendsMail: true,
  addressVerified: true,
  applies: true,
};

const page = async (
  answer: (call: AdministrationCall) => Response | Promise<Response>,
): ReturnType<typeof renderAdministration> => {
  const view = await renderAdministration('users', (call) => {
    if (call.path === PATH) return answer(call);
    return call.path.startsWith('/api/server/users?')
      ? adminJson({ data: [ADMIN_USER], nextCursor: null })
      : undefined;
  });
  await view.findByText('Ada Lovelace');
  return view;
};

const box = (element: HTMLElement): boolean => (element as HTMLInputElement).checked;

describe('the letters that accounts wait', () => {
  test('on until it is turned off, which is kept', async () => {
    let on = true;
    const view = await page((call) => {
      if (call.method === 'PUT') on = (call.body as { on: boolean }).on;
      return adminJson({ ...ON, on });
    });
    const choice = await view.findByRole('checkbox', { name: NAME });
    expect(box(choice)).toBe(true);
    await expectNoAxeViolations(view.container);
    await person().click(view.getByText(NAME));
    expect(box(await view.findByRole('checkbox', { name: NAME }))).toBe(false);
    expect(view.calls.filter(({ method }) => method === 'PUT').map(({ body }) => body)).toEqual([
      { on: false },
    ]);
    view.unmount();
  });

  test('a change the server refuses is put back and said', async () => {
    const view = await page((call) => (call.method === 'PUT' ? adminError() : adminJson(ON)));
    await person().click(await view.findByRole('checkbox', { name: NAME }));
    expect(await view.findByRole('alert')).toBeDefined();
    expect(box(view.getByRole('checkbox', { name: NAME }))).toBe(true);
    view.unmount();
  });

  test('a second press while the first is on its way sends nothing', async () => {
    let settle: (response: Response) => void = () => undefined;
    const view = await page((call) =>
      call.method === 'PUT'
        ? new Promise<Response>((resolve) => {
            settle = resolve;
          })
        : adminJson(ON),
    );
    const choice = await view.findByRole('checkbox', { name: NAME });
    await person().click(choice);
    await person().click(choice);
    expect(box(choice)).toBe(false);
    expect(view.calls.filter(({ method }) => method === 'PUT')).toHaveLength(1);
    settle(adminJson({ ...ON, on: false }));
    view.unmount();
  });

  test('a server that sends no mail says so and offers no box', async () => {
    const view = await page(() => adminJson({ ...ON, sendsMail: false }));
    expect(await view.findByText(/^This server cannot send email/)).toBeDefined();
    expect(view.queryByRole('checkbox', { name: NAME })).toBeNull();
    view.unmount();
  });

  test('an administrator whose address is not verified reads why no email comes, and is offered no box', async () => {
    const view = await page(() => adminJson({ ...ON, addressVerified: false }));
    expect(await view.findByText(/^Your email address is not verified/)).toBeDefined();
    expect(view.queryByRole('checkbox', { name: NAME })).toBeNull();
    view.unmount();
  });

  test('nothing where no account waits, nor where it could not be read', async () => {
    for (const answer of [(): Response => adminJson({ ...ON, applies: false }), adminError]) {
      const view = await page(answer);
      expect(view.queryByRole('checkbox', { name: NAME })).toBeNull();
      expect(view.queryByText(/cannot send email/)).toBeNull();
      view.unmount();
    }
  });
});
