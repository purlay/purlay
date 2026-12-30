/** A socket that keeps what it is told, for the tests that ask who hears of a change and who does not. */
import { messageId, parseServerMessage, type ServerFrame } from '@purlay/types';
import { systemClock } from '../platform/clock';
import type { HttpApplication } from '../ingress/http/app';
import { untilOpen } from './socket-open';

const ORIGIN = 'https://purlay.test';
const WAIT_MS = 5_000;

export interface Ear {
  /** The code the server closes the socket with. */
  readonly closed: Promise<number>;
  /**
   * Every frame written to the socket since the last call, presence aside, once everything already told has arrived: a ping is
   * answered after it, or the socket is closed, and a socket writes its frames in order.
   */
  readonly heard: () => Promise<readonly ServerFrame[]>;
  readonly close: () => void;
}

const listen = async (port: number, cookie: string): Promise<Ear> => {
  // Bun's header-bearing overload is absent from the DOM WebSocket type, as in the existing socket suites.
  const socket = new WebSocket(`ws://localhost:${String(port)}/ws`, {
    headers: { cookie, origin: ORIGIN },
  } as unknown as string[]);
  let frames: ServerFrame[] = [];
  let answered: ((refId: string) => void) | undefined;
  socket.addEventListener('message', (event) => {
    const parsed = parseServerMessage(String(event.data));
    if (parsed.kind !== 'frame') return;
    if (parsed.frame.event === 'PONG') answered?.(parsed.frame.refId ?? '');
    // Who is online is heard as sockets open, whatever is written: not what is asked here.
    else if (parsed.frame.event !== 'PRESENCE') frames.push(parsed.frame);
  });
  const closed = new Promise<number>((resolve) => {
    socket.addEventListener('close', (event) => {
      resolve(event.code);
    });
  });
  await untilOpen(socket);
  const ping = async (): Promise<void> => {
    if (socket.readyState !== WebSocket.OPEN) {
      await closed;
      return;
    }
    const id = messageId(systemClock.now());
    await new Promise<void>((resolve, reject) => {
      const late = setTimeout(() => {
        reject(new Error('neither a pong nor a close'));
      }, WAIT_MS);
      const settle = (): void => {
        clearTimeout(late);
        resolve();
      };
      answered = (refId): void => {
        if (refId === id) settle();
      };
      void closed.then(settle);
      socket.send(JSON.stringify({ id, op: 'PING', payload: {} }));
    });
  };
  // Answered once the socket is listening on its topics, so nothing told from here on is missed.
  await ping();
  return {
    closed,
    heard: async (): Promise<readonly ServerFrame[]> => {
      await ping();
      const seen = frames;
      frames = [];
      return seen;
    },
    close: (): void => {
      socket.close();
    },
  };
};

/**
 * A socket for each cookie, in their order, once all have been told who is online. That is told half a second after the first
 * of them opens (`PRESENCE_WINDOW_MS`), and what is told meanwhile waits behind it, on that socket alone: a test that counts
 * what is asked for all of them together, or acts between two statements, would fall whenever the two met.
 */
export const listenAs = async <const Cookies extends readonly string[]>(
  app: Pick<HttpApplication, 'settled'>,
  port: number,
  cookies: Cookies,
): Promise<{ readonly [Each in keyof Cookies]: Ear }> => {
  const ears: Ear[] = [];
  for (const cookie of cookies) ears.push(await listen(port, cookie));
  // Tells the window still open instead of waiting for it to end; then each socket has written what it was told.
  await app.settled();
  await Promise.all(ears.map(async (ear) => await ear.heard()));
  return ears as { readonly [Each in keyof Cookies]: Ear };
};
