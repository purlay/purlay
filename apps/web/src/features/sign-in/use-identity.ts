/**
 * Who a sign-in just made here belongs to, read once its answer came. A `200` is not yet somebody signed in: the cookie may
 * have been blocked, or the server gone again, and refreshing a query does not reject when its read fails. So the result is
 * looked at, and it is not waited for past `IDENTITY_WAIT_MS`: offline, a read is paused and answers nothing at all.
 */
import { useQueryClient } from '@tanstack/react-query';
import { keys } from '../../data/keys';
import { browserSchedule } from '../../lib/schedule';

const IDENTITY_WAIT_MS = 15_000;

/** Answers whether the person is known now. */
export const useReadIdentity = (): (() => Promise<boolean>) => {
  const client = useQueryClient();
  return async () => {
    let stop: () => void = () => undefined;
    const tooLong = new Promise<boolean>((resolve) => {
      stop = browserSchedule(() => {
        resolve(false);
      }, IDENTITY_WAIT_MS);
    });
    const read = client
      .invalidateQueries({ queryKey: keys.me })
      .then(() => client.getQueryState(keys.me)?.status === 'success');
    try {
      return await Promise.race([read, tooLong]);
    } finally {
      stop();
    }
  };
};
