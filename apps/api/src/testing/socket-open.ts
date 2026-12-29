/**
 * Resolves once `socket` is open. When it does not open, rejects with what the socket itself says of it: refused, cut, or answered
 * with a status, and the system's code in `cause` where there is one. Without them a failure that came once told nobody why (#2726).
 */
export const untilOpen = async (socket: WebSocket): Promise<void> => {
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener('open', () => {
      resolve();
    });
    socket.addEventListener('error', (event) => {
      const said = event instanceof ErrorEvent ? event : undefined;
      reject(
        new Error(`the socket did not open: ${said?.message ?? 'it gave no reason'}`, {
          cause: said?.error,
        }),
      );
    });
  });
};
