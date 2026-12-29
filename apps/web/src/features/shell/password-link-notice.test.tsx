/**
 * The notice that an administrator's link chose the account's password (D-503 §12), in the real frame and on the front door:
 * what it says in both languages and to a screen reader, the way to another password for somebody who does not know this one,
 * and its end: gone at once with the focus on the page, back with a reason where the server refused, not brought back by a read
 * that was on its way, and never in the place of a later use.
 */
import { describe, expect, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { MeResponse, type PasswordLinkNotice } from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import { Outlet } from '../../app/outlet';
import type { Api } from '../../data/api';
import { ApiError } from '../../data/errors';
import { keys } from '../../data/keys';
import { personLeft } from '../../lib/page-person';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import { aSession, aSignedInApi } from '../../testing/fixtures';
import { anApi } from '../../testing/fake-api';
import { expectFocusOn } from '../../testing/focus';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import { Announcer } from '../../ui/announcer';
import { MAIN_ID } from '../../ui/main';
import { Toaster } from '../../ui/toast';

installDom();

const USED_AT = '2026-12-28T11:02:00.000Z';
const NOTICE: PasswordLinkNotice = {
  usedAt: USED_AT,
  madeBy: 'Ayşe Yılmaz',
  resetByMail: true,
  earlier: [],
};
const LATER: PasswordLinkNotice = {
  ...NOTICE,
  usedAt: '2026-12-29T08:00:00.000Z',
  madeBy: 'Çağrı Öz',
};
const REGION = 'Password chosen through a link';
const PAGE = '/w/acme/settings/general';

const told = (notice: PasswordLinkNotice = NOTICE): MeResponse => ({
  ...aSession(),
  passwordLinkNotice: notice,
});

type View = Awaited<ReturnType<typeof renderApp>>;

const render = async (
  me: () => MeResponse | Promise<MeResponse>,
  api: Partial<Api> = {},
  options: { readonly path?: string; readonly locale?: 'en' | 'tr' } = {},
): Promise<View> =>
  await renderApp(
    <>
      <Outlet />
      <Toaster dismissLabel="Close" />
      <Announcer />
    </>,
    {
      path: PAGE,
      ...options,
      api: aSignedInApi({ me: async () => await me(), ...api }),
    },
  );

describe('a password chosen through an administrator’s link', () => {
  test('is said with who made the link and when, and leads to a reset by mail for their own address', async () => {
    const view = await render(told, {
      authMethods: async () => ({ ...(await anApi().authMethods()), passwordReset: true }),
    });
    const region = await view.findByRole('region', { name: REGION });
    expect(region.textContent).toMatch(
      /Your password was chosen on .*2026.* through a link from Ayşe Yılmaz, a server administrator\. Not you\? Reset it by email\./,
    );
    expect(region.textContent).not.toContain('Links were also used');
    await expectNoAxeViolations(region);
    await person().click(within(region).getByRole('link', { name: 'Reset password' }));
    const address = await view.findByRole('textbox', { name: 'Email address' });
    expect(address.getAttribute('value')).toBe('dogancan@example.test');
    view.unmount();
  });

  test('names the uses before it, and an administrator who is gone by no name', async () => {
    const view = await render(() =>
      told({
        usedAt: USED_AT,
        madeBy: null,
        resetByMail: true,
        earlier: [
          { usedAt: '2026-11-12T09:00:00.000Z', madeBy: 'Çağrı Öz' },
          { usedAt: '2026-10-05T09:00:00.000Z', madeBy: null },
        ],
      }),
    );
    const region = await view.findByRole('region', { name: REGION });
    expect(region.textContent).toContain('through a link from a server administrator.');
    const uses = within(within(region).getByRole('list', { name: 'Links were also used on:' }));
    const [named, unnamed, ...more] = uses.getAllByRole('listitem').map((use) => use.textContent);
    expect(named).toMatch(/^Nov 12, 2026.*, from Çağrı Öz$/);
    expect(unnamed).toMatch(/^Oct 5, 2026.*[AP]M$/);
    expect(more).toEqual([]);
    view.unmount();
  });

  test('is said in Turkish', async () => {
    const view = await render(told, {}, { locale: 'tr' });
    const region = await view.findByRole('region', { name: 'Bağlantıyla belirlenen parola' });
    expect(region.textContent).toMatch(
      /Parolanız 28 Ara 2026.* tarihinde, sunucu yöneticisi Ayşe Yılmaz tarafından oluşturulan bağlantıyla belirlendi\./,
    );
    expect(within(region).getByRole('button', { name: 'Anladım' })).toBeDefined();
    view.unmount();
  });

  test('on a server that sends no mail sends the person to who runs it, on the front door as in a workspace', async () => {
    const view = await render(
      () => ({ ...told({ ...NOTICE, resetByMail: false }), memberships: [] }),
      {},
      { path: '/' },
    );
    const region = await view.findByRole('region', { name: REGION });
    expect(region.textContent).toContain('Not you? Tell the people who run this server.');
    expect(within(region).queryByRole('link')).toBeNull();
    expect(within(region).getByRole('button', { name: 'Got it' })).toBeDefined();
    await expectNoAxeViolations(region);
    view.unmount();
  });

  test('is not said where the server says nothing of it, as an older one does', async () => {
    const view = await render(aSession);
    await view.findByRole('heading', { level: 1, name: 'General' });
    expect(view.queryByRole('region', { name: REGION })).toBeNull();
    view.unmount();
  });

  test('says no more to a client that knows less: what it does not know of the notice is passed over', () => {
    const later = {
      ...told(),
      passwordLinkNotice: { ...NOTICE, because: 'a word of a later server' },
    };
    expect(Value.Check(MeResponse, later)).toBe(true);
  });
});

/** The frame's regions are written to on the next frame. */
const readOut = async (view: View): Promise<string> => {
  await act(async () => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });
  return view.container.querySelector('[data-announcer][aria-live="polite"]')?.textContent ?? '';
};

describe('a screen reader', () => {
  test('hears it once, politely, and not again as the frame is drawn anew', async () => {
    personLeft();
    const first = await render(told);
    await first.findByRole('region', { name: REGION });
    expect(await readOut(first)).toMatch(
      /^Your password was chosen on .* a server administrator\. Not you\? Reset it by email\.$/,
    );
    first.unmount();

    const again = await render(told);
    await again.findByRole('region', { name: REGION });
    expect(await readOut(again)).toBe('');
    again.unmount();

    // A later use is another thing to be told.
    const later = await render(() => told(LATER));
    await later.findByRole('region', { name: REGION });
    expect(await readOut(later)).toContain('Çağrı Öz');
    later.unmount();
  });
});

/** Answers of the server's, each given when the test says. */
const held = <T,>(): {
  readonly promise: Promise<T>;
  readonly settle: (with_: T) => Promise<void>;
} => {
  const { promise, resolve } = Promise.withResolvers<T>();
  return {
    promise,
    settle: async (answer): Promise<void> => {
      await act(async () => {
        resolve(answer);
        await Promise.resolve();
      });
    },
  };
};

const gone = async (view: View): Promise<void> => {
  await waitFor(() => {
    expect(view.queryByRole('region', { name: REGION })).toBeNull();
  });
};

describe('dismissing it', () => {
  test('by the keyboard: gone before the server answers, for the use that was read, and the page has the focus', async () => {
    const dismissed: string[] = [];
    const answer = held<undefined>();
    const view = await render(() => (dismissed.length === 0 ? told() : aSession()), {
      dismissPasswordLinkNotice: async (usedAt) => {
        dismissed.push(usedAt);
        await answer.promise;
      },
    });
    const region = await view.findByRole('region', { name: REGION });
    const keyboard = person();
    within(region).getByRole('link', { name: 'Reset password' }).focus();
    await keyboard.tab();
    expectFocusOn(within(region).getByRole('button', { name: 'Got it' }));
    await keyboard.keyboard('{Enter}');
    await gone(view);
    expect(dismissed).toEqual([USED_AT]);
    expect(document.activeElement?.id).toBe(MAIN_ID);
    await answer.settle(undefined);
    expect(view.queryByRole('region', { name: REGION })).toBeNull();
    view.unmount();
  });

  test('refused, it is back and says why', async () => {
    const view = await render(told, {
      dismissPasswordLinkNotice: () => Promise.reject(new ApiError(503, 'NETWORK', 'offline')),
    });
    const region = await view.findByRole('region', { name: REGION });
    await person().click(within(region).getByRole('button', { name: 'Got it' }));
    expect(await view.findByText(/^The notice was not dismissed\./)).toBeDefined();
    expect(await view.findByRole('region', { name: REGION })).toBeDefined();
    view.unmount();
  });

  test('a read that was on its way does not bring it back, and what it was to bring is asked for again', async () => {
    const onItsWay = held<MeResponse>();
    const answer = held<undefined>();
    const renamed: MeResponse = {
      ...aSession(),
      user: { ...aSession().user, displayName: 'Yeni Ad' },
    };
    const reads = [Promise.resolve(told()), onItsWay.promise, Promise.resolve(renamed)];
    let asked = 0;
    const view = await render(() => reads[asked++] ?? Promise.resolve(renamed), {
      dismissPasswordLinkNotice: async () => {
        await answer.promise;
      },
    });
    const region = await view.findByRole('region', { name: REGION });
    const { client } = view.world;
    act(() => {
      void client.invalidateQueries({ queryKey: keys.me });
    });
    await waitFor(() => {
      expect(asked).toBe(2);
    });
    await person().click(within(region).getByRole('button', { name: 'Got it' }));
    await gone(view);
    // Before the dismissal has its answer: nothing has asked again yet.
    await onItsWay.settle(told());
    expect(client.getQueryData<MeResponse>(keys.me)).not.toHaveProperty('passwordLinkNotice');
    expect(asked).toBe(2);

    await answer.settle(undefined);
    await waitFor(() => {
      expect(client.getQueryData<MeResponse>(keys.me)?.user.displayName).toBe('Yeni Ad');
    });
    expect(asked).toBe(3);
    view.unmount();
  });

  test('a later use that is read at the press still stands', async () => {
    const view = await render(told, {
      dismissPasswordLinkNotice: async () => {
        await held<undefined>().promise;
      },
    });
    const region = await view.findByRole('region', { name: REGION });
    await act(async () => {
      fireEvent.click(within(region).getByRole('button', { name: 'Got it' }));
      view.world.client.setQueryData<MeResponse>(keys.me, told(LATER));
      await Promise.resolve();
    });
    expect((await view.findByRole('region', { name: REGION })).textContent).toContain('Çağrı Öz');
    view.unmount();
  });

  test('refused after a later use was read, it is the later one that stands', async () => {
    let refuse: () => void = () => undefined;
    let asked = 0;
    const view = await render(
      () => {
        asked += 1;
        return asked === 1 ? told() : held<MeResponse>().promise;
      },
      {
        dismissPasswordLinkNotice: async () => {
          await new Promise<void>((_resolve, reject) => {
            refuse = (): void => {
              reject(new ApiError(503, 'NETWORK', 'offline'));
            };
          });
        },
      },
    );
    const region = await view.findByRole('region', { name: REGION });
    await person().click(within(region).getByRole('button', { name: 'Got it' }));
    await gone(view);
    act(() => {
      view.world.client.setQueryData<MeResponse>(keys.me, told(LATER));
    });
    await act(async () => {
      refuse();
      await Promise.resolve();
    });
    expect(await view.findByText(/^The notice was not dismissed\./)).toBeDefined();
    expect(view.getByRole('region', { name: REGION }).textContent).toContain('Çağrı Öz');
    view.unmount();
  });
});
