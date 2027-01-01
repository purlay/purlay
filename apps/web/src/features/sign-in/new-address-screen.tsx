/**
 * `/sign-in/address#<token>`: the page of the letter to a new address (D-565). It says which address, and only its button
 * changes it, so a scanner that opens the page changes nothing. The link works where the very account is signed in. Elsewhere the
 * page says to sign in first, alike for nobody and for somebody else, names no account and no address, and the link stays good.
 *
 * A link that does not open says so on one card, whatever the reason, as the server does.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { EmailChangePreview } from '@purlay/types';
import type { GlyphName } from '../../components/icon';
import { useApi } from '../../data/api-provider';
import { isApiError } from '../../data/errors';
import { useDescribeFailure } from '../../data/failure';
import { failureInPlace } from '../../data/held-read';
import { keys } from '../../data/keys';
import { useMe } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import { useRoute } from '../../router/router-provider';
import { href } from '../../router/routes';
import { Button } from '../../ui/button';
import { LoadingStatus, Skeleton } from '../../ui/skeleton';
import { DoorCard, DoorMark, DoorNotice } from './door-card';
import { readFragmentToken, type ArrivedLink } from './link-door';
import { useCardFocus, type LinkCard } from './use-card-focus';

/** Why the link does nothing here: it opens nothing any more, or the account it is for is not signed in. */
type Stop = 'gone' | 'elsewhere';

const stopOf = (failure: unknown): Stop | undefined => {
  if (!isApiError(failure)) return undefined;
  if (failure.code === 'EMAIL_CHANGE_NOT_FOUND') return 'gone';
  return failure.code === 'EMAIL_CHANGE_SESSION_NEEDED' ? 'elsewhere' : undefined;
};

interface AddressCardProps {
  readonly view: LinkCard;
  readonly glyph: GlyphName;
  readonly tone?: 'accent' | 'success';
  readonly title: string;
  readonly heading?: React.Ref<HTMLHeadingElement>;
  /** The address in question, whole: it breaks rather than being cut, since it is what the person is asked to check. */
  readonly address?: string;
  readonly body: string;
  /** The button, with what was refused of it above. */
  readonly children: React.ReactNode;
}

const AddressCard = ({
  view,
  glyph,
  tone = 'accent',
  title,
  heading,
  address,
  body,
  children,
}: AddressCardProps): React.JSX.Element => (
  <DoorCard view={view}>
    <DoorMark glyph={glyph} tone={tone} />
    <div className="flex w-full flex-col items-center gap-3">
      <h1 ref={heading} tabIndex={-1} className="text-balance text-display">
        {title}
      </h1>
      {address !== undefined && (
        <p className="max-w-full text-label text-ink wrap-anywhere">{address}</p>
      )}
      <p className="max-w-full text-balance text-body text-ink-muted wrap-anywhere">{body}</p>
    </div>
    {children}
  </DoorCard>
);

/** A link that opens nothing: why it may be so, and the page that gives another. */
const Unopened = ({
  title,
  body,
  action,
}: {
  readonly title: string;
  readonly body: string;
  readonly action?: React.Ref<HTMLButtonElement>;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { navigate } = useRoute();
  return (
    <AddressCard view="gone" glyph="unavailable" title={title} body={body}>
      <Button
        ref={action}
        variant="primary"
        onClick={() => {
          navigate(href('account'), { replace: true });
        }}
      >
        {t('signIn.address.toAccount')}
      </Button>
    </AddressCard>
  );
};

/** The account is not signed in here. The way on is the sign-in page, or Purlay itself where somebody else is signed in. */
const Elsewhere = ({
  action,
}: {
  readonly action: React.Ref<HTMLButtonElement>;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { navigate } = useRoute();
  const somebody = useMe().data !== undefined;
  return (
    <AddressCard
      view="gone"
      glyph="lock"
      title={t('signIn.address.elsewhere')}
      body={t('signIn.address.elsewhereBody')}
    >
      <Button
        ref={action}
        variant="primary"
        onClick={() => {
          navigate(href(somebody ? 'home' : 'signIn'), { replace: true });
        }}
      >
        {t(somebody ? 'signIn.address.toPurlay' : 'signIn.choose.toSignIn')}
      </Button>
    </AddressCard>
  );
};

export const NewAddressScreen = ({ link }: { readonly link: ArrivedLink }): React.JSX.Element => {
  const { t } = useI18n();
  const token = readFragmentToken(link.hash);
  return token === null ? (
    <Unopened title={t('signIn.choose.incomplete')} body={t('signIn.address.incompleteBody')} />
  ) : (
    <NewAddressCard token={token} />
  );
};

const NewAddressCard = ({ token }: { readonly token: string }): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const { navigate } = useRoute();
  const describe = useDescribeFailure();
  // Held here: the link shows nothing any more once it is used.
  const [change, setChange] = useState<EmailChangePreview>();
  const [ended, setEnded] = useState<'done' | Stop>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  const preview = useQuery({
    queryKey: keys.emailChange(token),
    queryFn: async ({ signal }) => await api.previewEmailChange(token, signal),
    // A refusal is an answer; anything else the person retries by hand.
    retry: false,
    enabled: change === undefined,
  });
  if (change === undefined && preview.data !== undefined) setChange(preview.data);

  const stop = ((): Stop | undefined => {
    if (ended !== undefined) return ended === 'done' ? undefined : ended;
    return change === undefined ? stopOf(preview.error) : undefined;
  })();
  const kind = ((): LinkCard => {
    if (stop !== undefined) return 'gone';
    if (ended === 'done') return 'done';
    if (change !== undefined) return 'ready';
    return failureInPlace(preview) ? 'failed' : 'reading';
  })();
  const { action, heading } = useCardFocus(kind);

  const confirm = async (): Promise<void> => {
    setBusy(true);
    setFailure(undefined);
    try {
      await api.confirmEmailChange(token);
      setEnded('done');
      for (const queryKey of [keys.me, keys.mySignIn, keys.mySessions])
        void client.invalidateQueries({ queryKey });
    } catch (caught) {
      const stopped = stopOf(caught);
      if (stopped !== undefined) setEnded(stopped);
      else setFailure(`${t('signIn.address.failed')} ${describe(caught)}`);
    }
    setBusy(false);
  };

  if (stop === 'elsewhere') return <Elsewhere action={action} />;

  if (stop === 'gone')
    return (
      <Unopened
        title={t('signIn.address.gone')}
        body={t('signIn.address.goneBody')}
        action={action}
      />
    );

  if (kind === 'failed')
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

  if (change === undefined)
    return (
      <DoorCard>
        <LoadingStatus label={t('common.loading')} className="flex w-full flex-col gap-3">
          <Skeleton />
          <Skeleton />
        </LoadingStatus>
      </DoorCard>
    );

  if (kind === 'done')
    return (
      <AddressCard
        view="done"
        glyph="resolved"
        tone="success"
        title={t('signIn.address.doneTitle')}
        address={change.email}
        body={t(change.signsIn ? 'signIn.address.doneBody' : 'signIn.address.doneLetters')}
      >
        <Button
          ref={action}
          variant="primary"
          onClick={() => {
            navigate(href('home'), { replace: true });
          }}
        >
          {t('signIn.address.toPurlay')}
        </Button>
      </AddressCard>
    );

  return (
    <AddressCard
      view="ready"
      glyph="mention"
      title={t('signIn.address.title')}
      heading={heading}
      address={change.email}
      body={t(change.signsIn ? 'signIn.address.body' : 'signIn.address.bodyLetters', {
        email: change.currentEmail,
      })}
    >
      {failure !== undefined && (
        <p role="alert" className="text-label text-danger-text">
          {failure}
        </p>
      )}
      <Button
        variant="primary"
        busy={busy}
        onClick={() => {
          void confirm();
        }}
      >
        {t('signIn.address.submit')}
      </Button>
    </AddressCard>
  );
};
