/**
 * Every change a page makes says whose it is (D-82): the browser's tabs share one cookie, so the server cannot tell a page
 * of the person before from one of the person signed in now.
 */
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { act, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAdministrationClient } from '../features/administration/context';
import { useServerClient } from '../features/settings/server-context';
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
): { readonly clients: Clients; readonly asked: Asked[]; readonly client: QueryClient } => {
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
  if (held.clients === null) throw new Error('nothing was drawn');
  return { clients: held.clients, asked, client };
};

/** What it answered is not the question here, only what was asked. */
const ignoring = async (request: Promise<unknown>): Promise<void> => {
  await act(async () => {
    await request.catch(() => undefined);
  });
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
