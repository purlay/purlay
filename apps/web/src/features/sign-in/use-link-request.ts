/**
 * Asking for a sign-in link by email (D-138), for every form that does: the sign-up screen's, an invitation's and the sign-in
 * card's. The answer is the same whatever the address (§1). An invitation this tab holds rides in the link (§4), because the
 * mail opens in another tab, which has none; so does the native application's question (D-191).
 */
import { useApi } from '../../data/api-provider';
import { isApiError } from '../../data/errors';
import { useDescribeFailure } from '../../data/failure';
import { useI18n } from '../../i18n/i18n-provider';
import { waitMinutes } from '../../lib/wait-minutes';
import { browserInvitationPorts, pendingInvitation } from '../invitations/pending';
import { browserNativePorts, pendingNativeHandoff } from '../native/pending';

/** What a request that did not go through says, and which field it is about. */
export interface LinkRefusal {
  readonly field: 'email' | 'form';
  readonly message: string;
}

/** A page's own errand before the link: whether it may go on (`false`: it said why itself, stop). */
export type BeforeLink = (email: string) => Promise<boolean>;

type AskForLink = (
  address: string,
  before?: BeforeLink,
) => Promise<'sent' | 'stopped' | LinkRefusal>;

export const useLinkRequest = (): AskForLink => {
  const { t, locale } = useI18n();
  const api = useApi();
  const describe = useDescribeFailure();

  const refusal = (caught: unknown): LinkRefusal => {
    if (isApiError(caught)) {
      if (caught.code === 'VALIDATION_FAILED') {
        return { field: 'email', message: t('signIn.email.invalid') };
      }
      if (caught.code === 'EMAIL_SIGN_IN_UNAVAILABLE') {
        return { field: 'form', message: t('signIn.email.unavailable') };
      }
      if (caught.code === 'RATE_LIMITED') {
        return {
          field: 'form',
          message: t('signIn.email.tooMany', { count: waitMinutes(caught.retryAfter) }),
        };
      }
      if (caught.code === 'NETWORK') {
        return { field: 'form', message: t('signIn.email.unreachable') };
      }
    }
    return { field: 'form', message: `${t('signIn.email.failed')} ${describe(caught)}` };
  };

  return async (address, before) => {
    const invitation = pendingInvitation(browserInvitationPorts(), window.location);
    // The mail may open in another browser, so the pair rides in the link, as an invitation does.
    const native = pendingNativeHandoff(browserNativePorts(), window.location);
    try {
      if (before !== undefined && !(await before(address))) return 'stopped';
      await api.requestEmailSignIn({
        email: address,
        locale,
        ...(invitation === null ? {} : { invitation }),
        ...(native === null ? {} : { native }),
      });
      return 'sent';
    } catch (caught) {
      return refusal(caught);
    }
  };
};
