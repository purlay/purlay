/**
 * Where you are signed in (D-193, D-562): each live session of the person's, this one first, then the one used last, each with
 * the way to end it, and under them all of them at once.
 *
 * A session is named as the server names it and by nothing it does not say: the Mac's own name, or *Web browser* — never a
 * guess from a user agent, never an address or a place — told apart by what it was opened with, when, and when it was last
 * used. One whose opening is not recorded says when alone.
 *
 * Ending this one is signing out. Ending another is taken off the list at once and put back if refused, as a bookmark is
 * (D-218), and asks nothing first: what it costs is signing in again on that device. A session already ended — by that device,
 * by its expiry, by another tab — is what was asked for, so `SESSION_NOT_FOUND` says nothing; either way the list is read
 * again, so what is shown is what the server kept. *Sign out everywhere* ends this one with the rest (D-11), and asks first.
 */
import { useQueryClient } from '@tanstack/react-query';
import type { DeviceSession, DeviceSessionList, SessionAuthenticationMethod } from '@purlay/types';
import { useId, useRef, useState } from 'react';
import { useApi } from '../../../data/api-provider';
import { isApiError } from '../../../data/errors';
import { useDescribeFailure } from '../../../data/failure';
import { failureInPlace } from '../../../data/held-read';
import { keys } from '../../../data/keys';
import { useMySessions } from '../../../data/queries';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Translate } from '../../../i18n/types';
import type { Formatters } from '../../../i18n/format';
import { Button } from '../../../ui/button';
import { ConfirmDialog } from '../../../ui/confirm-dialog';
import { LoadingStatus, Skeleton } from '../../../ui/skeleton';
import { useToast } from '../../../ui/toast';
import { useSignOut } from '../../shell/sign-out';
import { SettingsCard, cardBodyClasses, cardRowClasses } from '../page';
import { AccountPill, AccountRow } from './account-row';

const OPENED_BY = {
  password: 'settings.devices.opened.password',
  email_link: 'settings.devices.opened.email_link',
  github: 'settings.devices.opened.github',
  google: 'settings.devices.opened.google',
  server_oidc: 'settings.devices.opened.server_oidc',
  company_oidc: 'settings.devices.opened.company_oidc',
  passkey: 'settings.devices.opened.passkey',
} as const satisfies Record<SessionAuthenticationMethod, string>;

const isKnownOpening = (openedBy: string): openedBy is SessionAuthenticationMethod =>
  Object.hasOwn(OPENED_BY, openedBy);

/** When it was opened, and with what where this page knows the word: a newer server may say one it does not. */
const openedWords = (session: DeviceSession, t: Translate, format: Formatters): string => {
  const { openedBy, createdAt } = session;
  const known = openedBy !== undefined && isKnownOpening(openedBy);
  return t(known ? OPENED_BY[openedBy] : 'settings.devices.signedIn', {
    when: format.absolute(createdAt),
  });
};

/** A session in the small print: what it is, or how it was opened, and when it was last used unless that is now. */
const wordsOf = (session: DeviceSession, t: Translate, format: Formatters): string => {
  const { kind, name, current, lastUsedAt } = session;
  const application = kind === 'native';
  return [
    application && name !== null ? t('settings.devices.native') : undefined,
    !application || current ? openedWords(session, t, format) : undefined,
    current ? undefined : t('settings.devices.lastUsed', { when: format.absolute(lastUsedAt) }),
  ]
    .filter((part) => part !== undefined)
    .join('. ');
};

const nameOf = (session: DeviceSession, t: Translate): string =>
  session.kind === 'native'
    ? (session.name ?? t('settings.devices.native'))
    : t('settings.devices.browser');

const SessionRow = ({
  session,
  onEnd,
}: {
  readonly session: DeviceSession;
  readonly onEnd: () => void;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const wordsId = useId();
  return (
    <AccountRow
      glyph="system"
      title={nameOf(session, t)}
      pill={session.current && <AccountPill>{t('settings.devices.current')}</AccountPill>}
      small={wordsOf(session, t, format)}
      wordsId={wordsId}
    >
      <Button aria-describedby={wordsId} onClick={onEnd}>
        {t('user.signOut')}
      </Button>
    </AccountRow>
  );
};

/** Under the sessions: all of them ended at once, this one with them. */
const Everywhere = ({ onEnd }: { readonly onEnd: () => void }): React.JSX.Element => {
  const { t } = useI18n();
  const [confirming, setConfirming] = useState(false);
  return (
    // On a phone the words stand on a line of their own, above the button.
    <div className="flex grow flex-wrap items-center justify-end gap-3">
      <span className="mr-auto text-label font-normal text-ink-muted max-narrow:basis-full">
        {t('settings.devices.everywhereHint')}
      </span>
      <Button
        onClick={() => {
          setConfirming(true);
        }}
      >
        {t('user.signOutEverywhere.entry')}
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('user.signOutEverywhere.title')}
        description={t('user.signOutEverywhere.body')}
        confirmLabel={t('user.signOutEverywhere')}
        confirmGlyph="sign-out"
        onConfirm={onEnd}
      />
    </div>
  );
};

export const DevicesCard = (): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const { show } = useToast();
  const describe = useDescribeFailure();
  const leave = useSignOut();
  const sessions = useMySessions();
  // A row signed out takes its button with it: focus goes to the list, which says what is left.
  const list = useRef<HTMLUListElement>(null);

  const endAnother = (session: DeviceSession): void => {
    const device = nameOf(session, t);
    client.setQueryData<DeviceSessionList>(keys.mySessions, (held) =>
      held === undefined ? held : { data: held.data.filter((each) => each.id !== session.id) },
    );
    list.current?.focus();
    api.endMySession(session.id).then(
      () => {
        show({ message: t('settings.devices.signedOut', { device }) });
        void client.invalidateQueries({ queryKey: keys.mySessions, exact: true });
      },
      (failure: unknown) => {
        // Put back as the server has it: ended meanwhile by somebody else is still ended.
        void client.invalidateQueries({ queryKey: keys.mySessions, exact: true });
        if (isApiError(failure) && failure.code === 'SESSION_NOT_FOUND') return;
        show({
          message: `${t('settings.devices.signOutFailed', { device })} ${describe(failure)}`,
        });
      },
    );
  };

  return (
    <SettingsCard
      title={t('settings.devices.title')}
      description={t('settings.devices.description')}
      footer={
        <Everywhere
          onEnd={() => {
            leave('everywhere');
          }}
        />
      }
    >
      {failureInPlace(sessions) ? (
        <div className={cardRowClasses}>
          <p className="min-w-0 flex-1 text-body text-ink-muted">
            {t('settings.devices.failed')} {describe(sessions.error)}
          </p>
          <Button
            onClick={() => {
              void sessions.refetch();
            }}
          >
            {t('common.retry')}
          </Button>
        </div>
      ) : sessions.data === undefined ? (
        <LoadingStatus label={t('common.loading')} className={cardBodyClasses}>
          <Skeleton />
          <Skeleton />
        </LoadingStatus>
      ) : (
        <ul
          ref={list}
          tabIndex={-1}
          aria-label={t('settings.devices.list')}
          className="flex flex-col outline-none"
        >
          {sessions.data.data.map((session) => (
            <SessionRow
              key={session.id}
              session={session}
              onEnd={() => {
                if (session.current) leave('here');
                else endAnother(session);
              }}
            />
          ))}
        </ul>
      )}
    </SettingsCard>
  );
};
