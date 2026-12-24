/**
 * The code before a provider is linked (D-506): GitHub, Google or single sign-on vouched for the address of an account whose
 * two-step verification is on, and it is not linked to that account yet. What is about to be linked is the server's to say,
 * by this browser's own challenge, never the address bar's; until it has said so there is no field for a code. A challenge
 * that is over, or holds another provider than the address says, links nothing and says to start again.
 */
import type { LinkedProvider } from '@purlay/types';
import { useQuery } from '@tanstack/react-query';
import { Icon } from '../../components/icon';
import { useApi } from '../../data/api-provider';
import { useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import { useAuthMethods } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import type { Translate } from '../../i18n/types';
import { Button } from '../../ui/button';
import { LoadingStatus, Skeleton } from '../../ui/skeleton';
import { SecondStepForm } from './second-step-form';

/** The provider as the person knows it: the name on its button. */
const nameOf = (
  provider: LinkedProvider,
  oidcName: string | null | undefined,
  t: Translate,
): string => {
  if (provider === 'github') return 'GitHub';
  if (provider === 'google') return 'Google';
  return oidcName ?? t('signIn.oidc.default');
};

interface FirstLinkStepProps {
  readonly provider: LinkedProvider;
  readonly identify: () => Promise<boolean>;
  readonly onSignedIn: () => void;
  /** Back to the ways in, with the sentence that says why where the challenge ended by itself. */
  readonly onRestart: (said: string | null) => void;
  readonly onOffline: () => void;
}

export const FirstLinkStep = ({
  provider,
  identify,
  onSignedIn,
  onRestart,
  onOffline,
}: FirstLinkStepProps): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const describe = useDescribeFailure();
  const methods = useAuthMethods();
  const waiting = useQuery({
    queryKey: keys.waitingLink,
    queryFn: ({ signal }) => api.waitingLink(signal),
    // Read for this visit: the next round trip through a provider makes another challenge.
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const label = nameOf(provider, methods.data?.oidc?.name, t);
  const over = t('signIn.firstLink.over', { provider: label });
  const link = waiting.data;

  if (waiting.isPending || methods.isPending) {
    return (
      <section className="flex w-full flex-col text-left">
        <h1 className="sign-in-title">{t('signIn.code.form')}</h1>
        <LoadingStatus label={t('common.loading')} className="mt-4 w-full">
          <Skeleton className="h-input w-full" />
        </LoadingStatus>
      </section>
    );
  }
  if (link?.provider === provider) {
    return (
      <SecondStepForm
        whose={{ linking: provider, label, name: link.name }}
        identify={identify}
        onSignedIn={onSignedIn}
        onRestart={(ended) => {
          onRestart(ended ? over : null);
        }}
        onOffline={onOffline}
      />
    );
  }
  return (
    <section className="flex w-full flex-col items-start text-left">
      <h1 className="sign-in-title">{t('signIn.code.form')}</h1>
      <p role="alert" className="mt-1 mb-4 text-pretty text-body text-ink-muted">
        {waiting.isError ? describe(waiting.error) : over}
      </p>
      {waiting.isError && (
        <Button
          variant="primary"
          data-door="control"
          className="mb-2 w-full"
          onClick={() => {
            void waiting.refetch();
          }}
        >
          {t('signIn.methods.retry')}
        </Button>
      )}
      <Button
        variant="ghost"
        data-door="control"
        className="-ml-4"
        onClick={() => {
          onRestart(null);
        }}
      >
        <Icon name="back" />
        {t('signIn.code.restart')}
      </Button>
    </section>
  );
};
