import { systemClock } from '../platform/clock';

/**
 * Resolves once `socket` is open. When it does not open, rejects with all the socket says of it: how long it was waited,
 * its error (the HTTP status it was answered with, or the failure to connect, and the system's code in `cause`), and the
 * close code and reason. Without them a failure that came once told nobody why (#2726).
 *
 * No limit of its own: the test's time limit is the bound, unless the caller gives `withinMs`, and then what had not
 * come is said too.
 */
export const untilOpen = async (
  socket: WebSocket,
  { withinMs }: { readonly withinMs?: number } = {},
): Promise<void> => {
  const started = systemClock.now().getTime();
  let timer: ReturnType<typeof setTimeout> | undefined;
  await new Promise<void>((resolve, reject) => {
    let said: ErrorEvent | undefined;
    const fail = (what: string): void => {
      const waited = String(systemClock.now().getTime() - started);
      reject(
        new Error(`the socket did not open after ${waited} ms: ${what}`, { cause: said?.error }),
      );
    };
    socket.addEventListener('open', () => {
      resolve();
    });
    // An error says why and a close follows it: the close is what ends the wait, so that both are told.
    socket.addEventListener('error', (event) => {
      if (event instanceof ErrorEvent) said = event;
    });
    socket.addEventListener('close', ({ code, reason }) => {
      const why = reason === '' ? '' : `, "${reason}"`;
      fail(`${said?.message ?? 'it gave no error'} (close ${String(code)}${why})`);
    });
    if (withinMs !== undefined) {
      timer = setTimeout(() => {
        fail(`no error and no close, readyState ${String(socket.readyState)}`);
        socket.close();
      }, withinMs);
    }
  }).finally(() => {
    clearTimeout(timer);
  });
};
