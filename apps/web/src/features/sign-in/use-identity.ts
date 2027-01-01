/**
 * Who a sign-in just made here belongs to, read once its answer came. A `200` is not yet somebody signed in: the cookie may
 * have been blocked, or the server gone again, and refreshing a query does not reject when its read fails. So the result is
 * looked at, and it is not waited for past `IDENTITY_WAIT_MS`: offline, a read is paused and answers nothing at all.
 *
 * A refused read is not always a sign-in that failed: an account the server lets in nowhere (D-278) has its session and is
 * refused. It is asked where it stands, and the card goes on to the front door, which says so (`features/session`).
 */
import { useQueryClient } from '@tanstack/react-query';
import { useApi } from '../../data/api-provider';
import { isApiError } from '../../data/errors';
import { keys } from '../../data/keys';
import { browserSchedule } from '../../lib/schedule';
import { heldAtTheDoor } from '../session/admission';

const IDENTITY_WAIT_MS = 15_000;

/** Answers whether the card goes on: the person is known now, or the front door has something to say to them. */
export const useReadIdentity = (): (() => Promise<boolean>) => {
  const client = useQueryClient();
  const api = useApi();
  return async () => {
    let stop: (() => void) | undefined;
    const tooLong = new Promise<boolean>((resolve) => {
      stop = browserSchedule(() => {
        resolve(false);
      }, IDENTITY_WAIT_MS);
    });
    const heldBack = async (): Promise<boolean> => {
      const refusal = client.getQueryState(keys.me)?.error;
      if (!isApiError(refusal) || refusal.status !== 401) return false;
      // Unanswered, the card says what it says of any sign-in that did not finish.
      return await api.ownAdmission().then(
        ({ state }) => heldAtTheDoor(state),
        () => false,
      );
    };
    const read = client
      .invalidateQueries({ queryKey: keys.me })
      .then(() => client.getQueryState(keys.me)?.status === 'success' || heldBack());
    try {
      return await Promise.race([read, tooLong]);
    } finally {
      stop?.();
    }
  };
};
