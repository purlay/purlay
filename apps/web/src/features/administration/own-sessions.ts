/**
 * An administrator ends every session of their own from the console (`users.tsx`), the one this browser holds with
 * them: nothing is read again with it, the page forgets them as signing out does, and goes to sign-in. Refused, it
 * throws, and they stay signed in.
 */
import { useActions } from '../../data/actions-provider';
import { href } from '../../router/routes';
import { useRoute } from '../../router/router-provider';
import { useSession } from '../session/session';
import { useAdministrationClient } from './context';

export const useEndOwnSessions = (): (() => Promise<void>) => {
  const client = useAdministrationClient();
  const { user } = useSession();
  const { signedOutBy } = useActions();
  const { navigate } = useRoute();
  return async (): Promise<void> => {
    await signedOutBy(async () => {
      await client.revokeSessions(user.id);
    });
    navigate(href('signIn'), { replace: true });
  };
};
