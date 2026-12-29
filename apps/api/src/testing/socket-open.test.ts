import { describe, expect, test } from 'bun:test';
import { untilOpen } from './socket-open';

const server = (
  fetch: (request: Request, at: Bun.Server<undefined>) => Response | undefined,
): Bun.Server<undefined> =>
  Bun.serve({ port: 0, hostname: '127.0.0.1', fetch, websocket: { message: () => undefined } });

const failure = async (port: number | undefined): Promise<Error> => {
  const error = await untilOpen(new WebSocket(`ws://127.0.0.1:${String(port)}/ws`)).then(
    () => undefined,
    (reason: unknown) => reason,
  );
  if (!(error instanceof Error)) throw new Error('the socket opened');
  return error;
};

describe('a socket a test waits for', () => {
  test('is waited for until it is open', async () => {
    using at = server((request, bun) =>
      bun.upgrade(request) ? undefined : new Response('no upgrade', { status: 400 }),
    );
    const socket = new WebSocket(`ws://127.0.0.1:${String(at.port)}/ws`);
    await untilOpen(socket);
    expect(socket.readyState).toBe(WebSocket.OPEN);
    socket.close();
  });

  test('says the status it was answered with, when the server refused the upgrade', async () => {
    using at = server(() => new Response('no', { status: 403 }));
    expect((await failure(at.port)).message).toMatch(/^the socket did not open: .*403$/);
  });

  test('says the system’s code, when nobody listens there', async () => {
    const gone = server(() => undefined);
    const { port } = gone;
    await gone.stop(true);
    const { message, cause } = await failure(port);
    expect(message).toMatch(/^the socket did not open: .*Failed to connect$/);
    expect(cause).toMatchObject({ code: 'ECONNREFUSED' });
  });
});
