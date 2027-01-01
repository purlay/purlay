/**
 * The ways in beside the password, under the rule: the organisation's single sign-on, a passkey, GitHub and Google, each where
 * `/api/auth/methods` says it works. A passkey's button also needs a browser that has passkeys (D-566); both are answered at once,
 * so it is drawn with the others and nothing moves afterwards. While the server is asked, one control's room stands here.
 */
import type { AuthMethods } from '@purlay/types';
import { supportsPasskeys } from '../../data/webauthn';
import { useI18n } from '../../i18n/i18n-provider';
import { LoadingStatus, Skeleton } from '../../ui/skeleton';
import { GitHubButton } from './github-button';
import { GoogleButton } from './google-button';
import { OidcButton } from './oidc-button';
import { PasskeyButton, type PasskeyButtonProps } from './passkey-button';

/** What the screen knows of `/api/auth/methods`. */
interface Methods {
  readonly data: AuthMethods | undefined;
  readonly isError: boolean;
}

/**
 * Whether the server offers a way in that somebody connected to it. A passkey is not one: on a server nobody has set up, nobody
 * has a passkey yet. A server that could not be asked keeps the GitHub button.
 */
export const hasConnectedWay = ({ data, isError }: Methods): boolean =>
  isError || (data?.oidc ?? null) !== null || data?.github === true || data?.google === true;

const Or = (): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <p aria-hidden="true" className="sign-in-or text-caption text-ink-muted">
      {t('signIn.or')}
    </p>
  );
};

export const OtherWays = ({
  methods,
  ...passkeyDoor
}: PasskeyButtonProps & { readonly methods: Methods }): React.JSX.Element | null => {
  const { t } = useI18n();
  const { data, isError } = methods;
  if (data === undefined && !isError) {
    return (
      <>
        <Or />
        <LoadingStatus label={t('common.loading')} className="w-full">
          <div data-door="control">
            <Skeleton className="h-full w-full" />
          </div>
        </LoadingStatus>
      </>
    );
  }
  const passkey = !isError && data?.passkey === true && supportsPasskeys();
  if (!passkey && !hasConnectedWay(methods)) return null;
  const oidc = data?.oidc ?? null;
  return (
    <>
      <Or />
      <div className="sign-in-ways">
        {oidc !== null && <OidcButton name={oidc.name} variant="secondary" />}
        {passkey && <PasskeyButton {...passkeyDoor} />}
        {/* A column of its own, so it glides as one under what the passkey's button says. */}
        <div data-glides="" className="sign-in-ways empty:hidden">
          {(data?.github === true || isError) && (
            <>
              <GitHubButton variant="secondary" />
              <p className="mt-0-5 mb-1 text-balance text-caption text-ink-muted">
                {t('signIn.scope')}
              </p>
            </>
          )}
          {data?.google === true && <GoogleButton variant="secondary" />}
        </div>
      </div>
    </>
  );
};
