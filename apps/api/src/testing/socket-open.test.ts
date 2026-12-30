import { describe, expect, jest, test } from 'bun:test';
import { untilOpen } from './socket-open';

const server = (
  fetch: (request: Request, at: Bun.Server<undefined>) => Response | undefined | Promise<Response>,
): Bun.Server<undefined> =>
  Bun.serve({ port: 0, hostname: '127.0.0.1', fetch, websocket: { message: () => undefined } });

const rejection = async (wait: Promise<void>): Promise<Error> => {
  const error = await wait.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  if (!(error instanceof Error)) throw new Error('the socket opened');
  return error;
};

const socketTo = (port: number | undefined): WebSocket =>
  new WebSocket(`ws://127.0.0.1:${String(port)}/ws`);

describe('a socket a test waits for', () => {
  test('is waited for until it is open', async () => {
    using at = server((request, bun) =>
      bun.upgrade(request) ? undefined : new Response('no upgrade', { status: 400 }),
    );
    const socket = socketTo(at.port);
    await untilOpen(socket);
    expect(socket.readyState).toBe(WebSocket.OPEN);
    socket.close();
  });

  test('says the status it was answered with, the close code and how long it waited', async () => {
    using at = server(() => new Response('no', { status: 403 }));
    expect((await rejection(untilOpen(socketTo(at.port)))).message).toMatch(
      /^the socket did not open after \d+ ms: .*403 \(close 1006\)$/,
    );
  });

  test('says the system’s code, when nobody listens there', async () => {
    const gone = server(() => undefined);
    const { port } = gone;
    await gone.stop(true);
    const { message, cause } = await rejection(untilOpen(socketTo(port)));
    expect(message).toMatch(/^the socket did not open after \d+ ms: .*Failed to connect \(close/);
    expect(cause).toMatchObject({ code: 'ECONNREFUSED' });
  });

  test('says the close code and reason of a socket closed before it opened, with no error', async () => {
    const socket = new EventTarget();
    const wait = untilOpen(socket as WebSocket);
    socket.dispatchEvent(new CloseEvent('close', { code: 4401, reason: 'signed out' }));
    expect((await rejection(wait)).message).toMatch(
      /^the socket did not open after \d+ ms: it gave no error \(close 4401, "signed out"\)$/,
    );
  });

  test('where a limit is given, says that nothing came within it, and closes the socket', async () => {
    jest.useFakeTimers();
    try {
      let closed = false;
      const socket = Object.assign(new EventTarget(), {
        readyState: WebSocket.CONNECTING,
        close: (): void => {
          closed = true;
        },
      });
      const wait = rejection(untilOpen(socket as unknown as WebSocket, { withinMs: 2_000 }));
      jest.advanceTimersByTime(2_000);
      expect((await wait).message).toBe(
        'the socket did not open after 2000 ms: no error and no close, readyState 0',
      );
      expect(closed).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });
});
