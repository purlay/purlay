/**
 * Every change a page makes says whose it is (D-82): the browser's tabs share one cookie, so the server cannot tell a page
 * of the person before from one of the person signed in now.
 */
import { useState } from 'react';
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { act, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SessionGate, useSession } from '../features/session/session';
import { RouterProvider } from '../router/router-provider';
import { fakeHistory } from '../testing/fakes';
import { ToastProvider } from '../ui/toast';
import { useAdministrationClient } from '../features/administration/context';
import { useServerClient } from '../features/settings/server-context';
import { I18nProvider } from '../i18n/i18n-provider';
import { installDom } from '../testing/dom';
import { aSession, IDS, ME } from '../testing/fixtures';
import type { ShellApi } from './api';
import { ApiProvider, useApi } from './api-provider';
import { keys } from './keys';

installDom();

interface Asked {
  readonly path: string;
  readonly person: string | null;
}

interface Clients {
  readonly api: ShellApi;
  readonly administration: ReturnType<typeof useAdministrationClient>;
  readonly server: ReturnType<typeof useServerClient>;
}

let restore: (() => void) | null = null;
afterEach(() => {
  restore?.();
  restore = null;
});

const page = (
  signedIn: boolean,
  status = 204,
): {
  readonly clients: Clients;
  /** What the page hands out now. */
  readonly now: () => Clients;
  readonly asked: Asked[];
  readonly client: QueryClient;
} => {
  const asked: Asked[] = [];
  const answer = Object.assign(
    (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]): Promise<Response> => {
      asked.push({
        path: `${init?.method ?? 'GET'} ${input as string}`,
        person: new Headers(init?.headers).get('x-purlay-person'),
      });
      return Promise.resolve(
        status === 204
          ? new Response(null, { status })
          : Response.json({ error: { code: 'UNAUTHENTICATED', message: 'no' } }, { status }),
      );
    },
    { preconnect: globalThis.fetch.preconnect },
  );
  const transport = spyOn(globalThis, 'fetch').mockImplementation(answer);
  restore = (): void => {
    transport.mockRestore();
  };
  const client = new QueryClient();
  if (signedIn) client.setQueryData(keys.me, aSession());
  const held: { clients: Clients | null } = { clients: null };
  const Probe = (): null => {
    held.clients = {
      api: useApi(),
      administration: useAdministrationClient(),
      server: useServerClient(),
    };
    return null;
  };
  render(
    <QueryClientProvider client={client}>
      <ApiProvider>
        <Probe />
      </ApiProvider>
    </QueryClientProvider>,
  );
  const now = (): Clients => {
    if (held.clients === null) throw new Error('nothing was drawn');
    return held.clients;
  };
  return { clients: now(), now, asked, client };
};

/** One change through each client a page has. */
const everyChange = async (clients: Clients): Promise<void> => {
  await ignoring(clients.api.deleteMessage(IDS.api));
  await ignoring(clients.administration.role(IDS.api, true));
  await ignoring(clients.server.disconnect('github', false));
};

/** The next person's session, in the same browser. */
const ANOTHER = '00000000-0000-4000-8000-0000000000e9';
const becomes = async (client: QueryClient): Promise<void> => {
  await act(async () => {
    client.setQueryData(keys.me, { ...aSession(), user: { ...aSession().user, id: ANOTHER } });
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

/** What it answered is not the question here, only what was asked. */
const ignoring = async (request: Promise<unknown>): Promise<void> => {
  await act(async () => {
    await request.catch(() => undefined);
  });
};

/** A screen behind the real gate, telling at each drawing whose session it has, by which client, in which mount. */
const gated = (): {
  readonly client: QueryClient;
  readonly asked: Asked[];
  readonly drawn: { readonly session: string; readonly api: ShellApi; readonly mount: object }[];
} => {
  const asked: Asked[] = [];
  const transport = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      (
        input: Parameters<typeof fetch>[0],
        init?: Parameters<typeof fetch>[1],
      ): Promise<Response> => {
        if (init?.method !== 'GET')
          asked.push({
            path: input as string,
            person: new Headers(init?.headers).get('x-purlay-person'),
          });
        return Promise.resolve(new Response(null, { status: 204 }));
      },
      { preconnect: globalThis.fetch.preconnect },
    ),
  );
  restore = (): void => {
    transport.mockRestore();
  };
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(keys.me, aSession());
  const drawn: { session: string; api: ShellApi; mount: object }[] = [];
  const Screen = (): null => {
    const [mount] = useState(() => ({}));
    drawn.push({ session: useSession().user.id, api: useApi(), mount });
    return null;
  };
  render(
    <I18nProvider>
      <RouterProvider history={fakeHistory('/')}>
        <QueryClientProvider client={client}>
          <ApiProvider>
            <ToastProvider>
              <SessionGate>
                <Screen />
              </SessionGate>
            </ToastProvider>
          </ApiProvider>
        </QueryClientProvider>
      </RouterProvider>
    </I18nProvider>,
  );
  return { client, asked, drawn };
};

describe('a change a page makes', () => {
  test('names the person the page is for, by every client a page has', async () => {
    const { clients, asked } = page(true);
    await ignoring(clients.api.sendScheduledMessage(IDS.api, IDS.api));
    await ignoring(clients.api.deleteMessage(IDS.api));
    await ignoring(clients.administration.role(IDS.api, true));
    await ignoring(clients.server.disconnect('github', false));
    expect(asked).toHaveLength(4);
    expect(asked.map(({ person }) => person)).toEqual([ME.id, ME.id, ME.id, ME.id]);
  });

  test('names nobody where nobody is known, and a read names nobody', async () => {
    const nobody = page(false);
    await ignoring(nobody.clients.api.deleteMessage(IDS.api));
    await ignoring(nobody.clients.administration.role(IDS.api, true));
    expect(nobody.asked.map(({ person }) => person)).toEqual([null, null]);
    restore?.();
    const reading = page(true);
    await ignoring(reading.clients.api.me());
    await ignoring(reading.clients.administration.overview());
    expect(reading.asked.map(({ person }) => person)).toEqual([null, null]);
  });

  test.each([
    ['a message', (clients: Clients): Promise<unknown> => clients.api.deleteMessage(IDS.api), 401],
    // An administration's route is absent to whoever it is not for.
    [
      'the server',
      (clients: Clients): Promise<unknown> => clients.administration.role(IDS.api, true),
      404,
    ],
  ] as const)('refused, asks who is signed in: %s', async (_name, change, status) => {
    const { clients, client } = page(true, status);
    expect(client.getQueryState(keys.me)?.isInvalidated).toBe(false);
    await ignoring(change(clients));
    await waitFor(() => {
      expect(client.getQueryState(keys.me)?.isInvalidated).toBe(true);
    });
  });
});

describe('a client belongs to one person', () => {
  test('one made for a person never names another; the next person gets another client', async () => {
    const { clients, now, asked, client } = page(true);
    await becomes(client);
    await everyChange(clients);
    expect(asked.map(({ person }) => person)).toEqual([ME.id, ME.id, ME.id]);
    asked.length = 0;
    expect(now().api === clients.api).toBe(false);
    await everyChange(now());
    expect(asked.map(({ person }) => person)).toEqual([ANOTHER, ANOTHER, ANOTHER]);
  });

  test('one made before anybody was known goes on naming nobody', async () => {
    const { clients, now, asked, client } = page(false);
    await becomes(client);
    await everyChange(clients);
    expect(asked.map(({ person }) => person)).toEqual([null, null, null]);
    asked.length = 0;
    await everyChange(now());
    expect(asked.map(({ person }) => person)).toEqual([ANOTHER, ANOTHER, ANOTHER]);
  });

  test('the same person read again keeps the client', async () => {
    const { clients, now, client } = page(true);
    await act(async () => {
      client.setQueryData(keys.me, {
        ...aSession(),
        user: { ...aSession().user, name: 'Another name' },
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(now().api === clients.api).toBe(true);
  });

  test('a refusal of the person before does not ask again who the next one is', async () => {
    const { clients, client } = page(true, 401);
    await becomes(client);
    await everyChange(clients);
    expect(client.getQueryState(keys.me)?.isInvalidated).toBe(false);
  });

  test('behind the session’s gate every screen is mounted for one person, with that person’s client', async () => {
    const { client, drawn, asked } = gated();
    await waitFor(() => {
      expect(drawn.length).toBeGreaterThan(0);
    });
    await becomes(client);
    await act(async () => {
      for (const { api } of drawn) await api.deleteMessage(IDS.api).catch(() => undefined);
    });
    expect(new Set(drawn.map(({ session }) => session))).toEqual(new Set([ME.id, ANOTHER]));
    expect(asked.map(({ person }) => person)).toEqual(drawn.map(({ session }) => session));
    // Another person's screen is another screen: nothing the first one held is handed on.
    expect(new Set(drawn.map(({ mount }) => mount)).size).toBe(2);
    for (const each of drawn)
      expect(
        drawn
          .filter(({ mount }) => mount === each.mount)
          .every(({ session }) => session === each.session),
      ).toBe(true);
  });
});
