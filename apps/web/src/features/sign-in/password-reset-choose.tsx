/**
 * The page a reset link opens (D-363 §5–§7, §9): the address it was made for, two fields for the new password, the
 * policy's rules ticking as they are met, and one button that spends the link. Only that button spends it, so a mail
 * scanner that opens the page changes nothing.
 *
 * A password that breaks the policy is said before the link is touched — here from the rules, and by the server's
 * own `PASSWORD_REJECTED` for what only it knows (the person's name) — beside the field it is about. A link that
 * stopped working while the page was open is the same card as one that never did. A change that did not go through
 * keeps what was typed. A change that did goes to its own card and on to sign-in: it opens no session, and the page
 * says so, since a person who expected to be let in is told why they are not.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useApi } from '../../data/api-provider';
import { isApiError } from '../../data/errors';
import { useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import { useMe } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import { href } from '../../router/routes';
import { useRoute } from '../../router/router-provider';
import { Button } from '../../ui/button';
import { LogoMark } from '../../ui/notice';
import { LoadingStatus, Skeleton } from '../../ui/skeleton';
import { ChoosePasswordForm } from './choose-password-form';
import { DoorCard, DoorMark, DoorNotice } from './door-card';
import { holdAddress } from './reset-handoff';
import { useCardFocus } from './use-card-focus';
import { failureInPlace } from '../../data/held-read';

const gone = (failure: unknown): boolean =>
  isApiError(failure) && failure.code === 'PASSWORD_RESET_NOT_FOUND';

export const PasswordResetChoose = ({
  token,
  onAskAnew,
}: {
  readonly token: string;
  /** Leaves this link for the card that asks for another, at the same address. */
  readonly onAskAnew: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const me = useMe();
  const { navigate } = useRoute();
  const describe = useDescribeFailure();
  const [spent, setSpent] = useState(false);
  const [spentGone, setSpentGone] = useState(false);

  const preview = useQuery({
    queryKey: keys.passwordReset(token),
    queryFn: async ({ signal }) => await api.previewPasswordReset(token, signal),
    // A refusal is an answer; anything else the person retries by hand.
    retry: false,
  });

  const kind = spent
    ? 'done'
    : gone(preview.error) || spentGone
      ? 'gone'
      : failureInPlace(preview)
        ? 'failed'
        : preview.data === undefined
          ? 'reading'
          : 'ready';
  const { action, heading } = useCardFocus(kind);

  const toSignIn = (): void => {
    navigate(`${href('signIn')}?reason=reset`, { replace: true });
  };

  if (kind === 'gone') {
    return (
      <DoorNotice
        glyph="warning"
        title={t('signIn.reset.title')}
        body={t('signIn.reset.gone')}
        action={
          <Button ref={action} variant="primary" onClick={onAskAnew}>
            {t('signIn.reset.goneAsk')}
          </Button>
        }
      />
    );
  }

  if (kind === 'failed') {
    return (
      <DoorNotice
        glyph="failed"
        title={t('signIn.reset.unreadable')}
        body={describe(preview.error)}
        action={
          <Button
            ref={action}
            onClick={() => {
              void preview.refetch();
            }}
          >
            {t('common.retry')}
          </Button>
        }
      />
    );
  }

  if (kind === 'reading' || preview.data === undefined) {
    return (
      <DoorCard>
        <LoadingStatus label={t('common.loading')} className="flex w-full flex-col gap-3">
          <Skeleton />
          <Skeleton />
        </LoadingStatus>
      </DoorCard>
    );
  }

  const email = preview.data.email;

  if (kind === 'done') {
    return (
      <DoorCard view="done">
        <DoorMark glyph="resolved" tone="success" />
        <div className="flex flex-col items-center gap-2">
          <h1 className="text-balance text-display">{t('signIn.reset.doneTitle')}</h1>
          <p role="status" className="text-balance text-body text-ink-muted">
            {t('signIn.reset.doneBody')}
          </p>
        </div>
        <Button
          ref={action}
          variant="primary"
          className="w-full"
          onClick={() => {
            holdAddress(email);
            toSignIn();
          }}
        >
          {t('signIn.reset.doneAction')}
        </Button>
      </DoorCard>
    );
  }

  return (
    <DoorCard view="ready">
      <LogoMark />
      <div className="flex flex-col items-center gap-2">
        <h1 ref={heading} tabIndex={-1} className="text-balance text-display">
          {t('signIn.reset.chooseTitle')}
        </h1>
        <p className="text-balance text-body text-ink-muted">{t('signIn.reset.as', { email })}</p>
        {me.data?.user.email === email && (
          <p role="note" className="text-balance text-label text-warning-text">
            {t('signIn.reset.endsHere', { email })}
          </p>
        )}
      </div>
      <ChoosePasswordForm
        label={t('signIn.reset.chooseForm')}
        passwordLabel={t('signIn.reset.new')}
        submit={t('signIn.reset.choose')}
        notDone={t('signIn.reset.notChanged')}
        email={email}
        name=""
        onChoose={async (password) => {
          await api.consumePasswordReset(token, password);
          // Every session of the account ended with the password, this page's included if it was theirs.
          void client.invalidateQueries({ queryKey: keys.me });
          setSpent(true);
        }}
        onRefused={(caught) => {
          if (!gone(caught)) return false;
          setSpentGone(true);
          return true;
        }}
      />
    </DoorCard>
  );
};
