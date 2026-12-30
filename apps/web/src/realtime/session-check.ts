/** What the engine asks when a connection cannot be made: is this page still the one its session is for? */
import type { ShellApi } from '../data/api';
import { isApiError } from '../data/errors';
import type { SessionCheck } from './connection';

interface SessionCheckOptions {
  readonly api: Pick<ShellApi, 'me'>;
  /** Whose page this is. */
  readonly userId: string;
  readonly ownsAccount: () => boolean;
}

export const sessionCheck =
  ({ api, userId, ownsAccount }: SessionCheckOptions) =>
  async (signal: AbortSignal): Promise<SessionCheck> => {
    if (!ownsAccount()) return 'ended';
    try {
      const me = await api.me(signal);
      // Held back until their second step is on (D-239), every attempt is refused: the page asks who is here, and draws that.
      return ownsAccount() && me.user.id === userId && !me.mustEnrolTwoFactor ? 'active' : 'ended';
    } catch (error) {
      return !ownsAccount() || (isApiError(error) && error.status === 401) ? 'ended' : 'unknown';
    }
  };
