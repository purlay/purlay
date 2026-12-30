/**
 * What the sign-up screen says of the ways to make an account: above them, only the ones this server offers, and a link by
 * email only where it can send one, the providers in the order of their buttons. Where there is none and only the
 * administrator makes accounts, whom to ask, in the sign-in card's words.
 */
import type { AuthMethods } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { administratorAdds } from './administrator-adds';

export const useSignUpWords = (
  methods: AuthMethods | undefined,
): { readonly lede: string; readonly nothing: string } => {
  const { t, format } = useI18n();
  const ways = [
    ...(methods?.oidc ? [methods.oidc.name ?? t('signIn.oidc.default')] : []),
    ...(methods?.github === true ? ['GitHub'] : []),
    ...(methods?.google === true ? ['Google'] : []),
  ];
  return {
    lede:
      ways.length === 0
        ? t('signUp.lede.link')
        : t(methods?.email === true ? 'signUp.lede.waysOrLink' : 'signUp.lede.ways', {
            ways: format.either(ways),
          }),
    nothing: t(administratorAdds(methods) ? 'signIn.byAdministrator' : 'signUp.nothing'),
  };
};
