/**
 * Signing out, here or everywhere (D-11, D-124): the one way both the account menu and Sessions &
 * account leave. Either forgets the page's cache and goes to the sign-in screen with `replace`, so
 * Back does not return to a page that would bounce; a refusal is a toast and the person stays signed
 * in, and told — going to the sign-in screen anyway would bounce straight back and look like nothing
 * happened.
 *
 * Signing out in order to sign in again keeps the page to come back to (D-546); any other sign-out,
 * and a refused one, leaves none.
 */
import { useActions } from '../../data/actions-provider';
import { useDescribeFailure } from '../../data/failure';
import { useI18n } from '../../i18n/i18n-provider';
import { href } from '../../router/routes';
import { useRoute } from '../../router/router-provider';
import { useToast } from '../../ui/toast';
import { useSession } from '../session/session';
import {
  browserReturnStorage,
  forgetReturnPlace,
  keepReturnPlace,
  type ReturnAct,
  type ReturnPlace,
} from './return-place';

export const useSignOut = (): ((scope: 'here' | 'everywhere', returnTo?: ReturnPlace) => void) => {
  const { t } = useI18n();
  const { signOut } = useActions();
  const { navigate } = useRoute();
  const { show } = useToast();
  const describe = useDescribeFailure();
  return (scope, returnTo) => {
    if (returnTo === undefined) forgetReturnPlace(browserReturnStorage());
    else keepReturnPlace(browserReturnStorage(), returnTo);
    void signOut(scope).then(
      () => {
        navigate(href('signIn'), { replace: true });
      },
      (error: unknown) => {
        forgetReturnPlace(browserReturnStorage());
        show({ message: `${t('failure.signOut')} ${describe(error)}` });
      },
    );
  };
};

/** Signs out so that the person signs in again, for an act that asks a recent sign-in, and comes back to this page. */
export const useSignInAgain = (): ((act: ReturnAct) => void) => {
  const signOut = useSignOut();
  const { pathname } = useRoute();
  const { user } = useSession();
  return (act) => {
    signOut('here', { path: pathname, userId: user.id, act });
  };
};
