/**
 * Making a link by which a person chooses a password (D-503): for somebody new, whose address is asked, or for one the page
 * names. **The server decides how it travels**: mailed, and then this browser never sees it; or answered this once, to be
 * passed on. So the button promises neither.
 *
 * The link lives in this dialog's own state and goes with it: in no cache, no storage and no log. While it has not been
 * copied, Escape, the scrim and Close say so rather than lose it; a new one replaces it at any time.
 */
import {
  DISPLAY_NAME_MAX,
  normalisedMailbox,
  PASSWORD_LINK_TTL_HOURS,
  type PasswordLinkMade,
} from '@purlay/types';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { keys } from '../../data/keys';
import { useAuthMethods } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import { waitMinutes } from '../../lib/wait-minutes';
import { useAnnounce } from '../../ui/announcer';
import { Button } from '../../ui/button';
import { Dialog } from '../../ui/dialog';
import { TextField } from '../../ui/text-field';
import { useContentPorts } from '../content/content-ports';
import { ChangeFailure } from '../settings/server-parts';
import {
  isSignInTooOld,
  SignInAgainButton,
  SignInAgainFirst,
  useSignInAge,
} from '../settings/sign-in-again';
import { isSetupFailure } from '../setup/client';
import { useAdministrationClient } from './context';
import { addressRefusal, linkLimit, linkRefusal } from './password-link-refusal';

/** Whom the link is for. A `person` has no account yet: their link made it anew keeps the name they were given. */
export type LinkFor =
  | { readonly kind: 'new' }
  | { readonly kind: 'person'; readonly email: string; readonly name: string | null }
  | {
      readonly kind: 'account';
      readonly id: string;
      readonly email: string;
      readonly name: string;
    };

interface Made {
  readonly email: string;
  readonly link: PasswordLinkMade;
}

/** Whether the link will be mailed, as far as this browser knows: the server says it with the link. */
const useDelivery = (): PasswordLinkMade['delivery'] | null => {
  const { data } = useAuthMethods();
  if (data?.passwordReset === undefined || !data.password) return null;
  return data.passwordReset ? 'mailed' : 'copy';
};

const Refusal = ({ failure }: { readonly failure: unknown }): React.JSX.Element => {
  const { t } = useI18n();
  const refused = linkRefusal(failure);
  const limit = linkLimit(failure);
  const said =
    refused !== null
      ? t(refused)
      : limit !== null && isSetupFailure(failure)
        ? t(limit, { count: waitMinutes(failure.retryAfter) })
        : null;
  return said === null ? (
    <ChangeFailure failure={failure} />
  ) : (
    <p role="alert" className="text-pretty text-label text-danger-text">
      {said}
    </p>
  );
};

/** The person's address and name, and what is wrong with the address beside it. */
const PersonFields = ({
  person,
  busy,
  failure,
  onChange,
  onShowAccount,
}: {
  readonly person: { readonly email: string; readonly name: string };
  readonly busy: boolean;
  readonly failure: unknown;
  readonly onChange: (person: { readonly email: string; readonly name: string }) => void;
  readonly onShowAccount: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const wrong =
    failure === 'not-an-address' ? 'admin.addPerson.notAnAddress' : addressRefusal(failure);
  return (
    <>
      <div className="flex flex-col items-start gap-2 *:w-full">
        <TextField
          label={t('signIn.email.label')}
          type="email"
          value={person.email}
          readOnly={busy}
          autoComplete="off"
          spellCheck={false}
          {...(wrong === null ? {} : { error: t(wrong) })}
          onChange={(event) => {
            onChange({ ...person, email: event.target.value });
          }}
        />
        {wrong === 'admin.addPerson.taken' && (
          <span className="flex">
            <Button onClick={onShowAccount}>{t('admin.addPerson.showAccount')}</Button>
          </span>
        )}
      </div>
      <TextField
        label={t('admin.addPerson.name')}
        hint={t('admin.addPerson.nameHint')}
        value={person.name}
        readOnly={busy}
        autoComplete="off"
        maxLength={DISPLAY_NAME_MAX}
        {...(isSetupFailure(failure) && failure.fields['name'] !== undefined
          ? { error: t('admin.addPerson.nameRefused') }
          : {})}
        onChange={(event) => {
          onChange({ ...person, name: event.target.value });
        }}
      />
    </>
  );
};

/** What the one dialog shows: the question, then what came of it. */
interface Face {
  readonly title: string;
  readonly description: string;
  readonly footer: React.ReactNode;
  readonly body: React.ReactNode;
  /** Escape, the scrim and Close. */
  readonly dismiss: () => void;
}

/** Whether what was wrong is said beside the field it is about. */
const isBeside = (target: LinkFor, failure: unknown): boolean =>
  failure === 'not-an-address' ||
  (target.kind === 'new' &&
    (addressRefusal(failure) !== null ||
      (isSetupFailure(failure) && failure.fields['name'] !== undefined)));

/** Whether the person of an open link has used it since the list was read: they have an account, and its row makes the next. */
const hasJoined = (target: LinkFor, failure: unknown): target is LinkFor & { kind: 'person' } =>
  target.kind === 'person' && isSetupFailure(failure) && failure.code === 'EMAIL_TAKEN';

/** Asked before the link is made. */
const useQuestion = ({
  target,
  onClose,
  onMade,
  onShowAccount,
}: {
  readonly target: LinkFor;
  readonly onClose: () => void;
  readonly onMade: (made: Made) => void;
  readonly onShowAccount: (email: string) => void;
}): Face => {
  const { t, locale } = useI18n();
  const client = useAdministrationClient();
  const queries = useQueryClient();
  const delivery = useDelivery();
  const signInAge = useSignInAge();
  const [openedToOld] = useState(() => signInAge() === 'old');
  const formId = useId();
  const [person, setPerson] = useState({ email: '', name: '' });
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const asksFirst = target.kind === 'account' && delivery === 'copy' && openedToOld;
  const signInFirst = asksFirst || isSignInTooOld(failure);
  const joined = hasJoined(target, failure);

  const make = async (): Promise<void> => {
    if (busy || signInFirst || joined) return;
    const email = target.kind === 'new' ? normalisedMailbox(person.email) : target.email;
    if (email === undefined) {
      setFailure('not-an-address');
      return;
    }
    const name = (target.kind === 'new' ? person.name : (target.name ?? '')).trim();
    setBusy(true);
    setFailure(null);
    // What the page shows and this may have changed.
    let stale: readonly (readonly string[])[] = [keys.serverPasswordLinks, keys.serverAudit];
    try {
      const link =
        target.kind === 'account'
          ? await client.makePasswordLink(target.id, locale)
          : await client.addPerson({ email, locale, ...(name === '' ? {} : { name }) });
      onMade({ email, link });
    } catch (caught) {
      setFailure(caught);
      setBusy(false);
      // An account this page may not know of yet, to be found in the list.
      if (isSetupFailure(caught) && caught.code === 'EMAIL_TAKEN') stale = [keys.server];
    }
    await Promise.all(
      stale.map(async (queryKey) => {
        await queries.invalidateQueries({ queryKey });
      }),
    );
  };

  return {
    dismiss: (): void => {
      if (!busy) onClose();
    },
    title: t(target.kind === 'new' ? 'admin.addPerson' : 'admin.passwordLink.title'),
    description:
      target.kind === 'account'
        ? t('admin.passwordLink.body', { name: target.name })
        : t('admin.addPerson.body'),
    footer: (
      <>
        <Button disabled={busy} onClick={onClose}>
          {t('common.cancel')}
        </Button>
        {signInFirst ? (
          <SignInAgainButton />
        ) : joined ? (
          <Button
            variant="primary"
            onClick={() => {
              onShowAccount(target.email);
            }}
          >
            {t('admin.addPerson.showAccount')}
          </Button>
        ) : (
          <Button variant="primary" type="submit" form={formId} busy={busy}>
            {t('admin.passwordLink.make')}
          </Button>
        )}
      </>
    ),
    body: (
      <>
        <form
          id={formId}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void make();
          }}
          className="flex flex-col gap-4"
        >
          {target.kind === 'new' && (
            <PersonFields
              person={person}
              busy={busy}
              failure={failure}
              onChange={(typed) => {
                setPerson(typed);
                setFailure(null);
              }}
              onShowAccount={() => {
                onShowAccount(person.email.trim());
              }}
            />
          )}
          {target.kind === 'person' && (
            <p className="text-body text-ink wrap-anywhere">
              {target.name === null ? target.email : `${target.name} · ${target.email}`}
            </p>
          )}
          <p className="text-pretty text-label font-normal text-ink-muted">
            {delivery !== null && `${t(`admin.passwordLink.delivery.${delivery}`)} `}
            {t('admin.passwordLink.terms', { hours: PASSWORD_LINK_TTL_HOURS })}
          </p>
        </form>
        {asksFirst && <SignInAgainFirst />}
        {joined && (
          <p role="alert" className="text-pretty text-label text-ink">
            {t('admin.passwordLink.joined')}
          </p>
        )}
        {failure !== null && !joined && !isBeside(target, failure) && <Refusal failure={failure} />}
      </>
    ),
  };
};

/** The link that was made: on its way by mail, or here, once, to be copied. */
const useAnswer = (made: Made | null, onClose: () => void): Face | null => {
  const { t, format } = useI18n();
  const { copy } = useContentPorts();
  const announce = useAnnounce();
  const next = useRef<HTMLButtonElement>(null);
  const [copied, setCopied] = useState<'no' | 'refused' | 'yes'>('no');
  const [leaving, setLeaving] = useState(false);
  const url = made?.link.delivery === 'copy' ? made.link.url : null;
  const said =
    made === null
      ? null
      : t(url === null ? 'admin.passwordLink.made.mailed' : 'admin.passwordLink.made.copy', {
          email: made.email,
          until: format.absolute(made.link.expiresAt),
        });
  // The button that made it is gone.
  useEffect(() => {
    if (said === null) return;
    next.current?.focus();
    announce('polite', said);
  }, [announce, said]);
  if (said === null) return null;
  const done = (): void => {
    setCopied('yes');
    setLeaving(false);
    announce('polite', t('admin.passwordLink.copied'));
  };
  const leave = (): void => {
    if (url === null || copied === 'yes') onClose();
    else setLeaving(true);
  };
  return {
    dismiss: leave,
    title: t(
      url === null ? 'admin.passwordLink.made.mailedTitle' : 'admin.passwordLink.made.copyTitle',
    ),
    description: said,
    footer:
      url === null ? (
        <Button ref={next} variant="primary" onClick={onClose}>
          {t('common.close')}
        </Button>
      ) : (
        // The Turkish words are wider than the narrowest window: the buttons stand one over the other there.
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={leaving ? onClose : leave}>
            {t(leaving ? 'admin.passwordLink.closeAnyway' : 'common.close')}
          </Button>
          <Button
            ref={next}
            variant="primary"
            glyph={copied === 'yes' ? 'confirm' : 'copy'}
            onClick={() => {
              void copy(url).then(done, () => {
                setCopied('refused');
              });
            }}
          >
            {t(copied === 'yes' ? 'admin.passwordLink.copied' : 'admin.passwordLink.copy')}
          </Button>
        </div>
      ),
    body: (
      <>
        {url !== null && (
          <TextField
            label={t('admin.passwordLink.link')}
            value={url}
            readOnly
            className="font-mono"
            onFocus={(event) => {
              event.target.select();
            }}
            // Copied by hand, where the browser gives the button no clipboard.
            onCopy={({ currentTarget: { selectionStart, selectionEnd } }) => {
              if (selectionStart === 0 && selectionEnd === url.length) done();
            }}
          />
        )}
        {copied === 'refused' && (
          <p role="alert" className="text-pretty text-label text-danger-text">
            {t('admin.passwordLink.copyRefused')}
          </p>
        )}
        {leaving && (
          <p role="alert" className="text-pretty text-label text-danger-text">
            {t('admin.passwordLink.notCopied')}
          </p>
        )}
      </>
    ),
  };
};

export const PasswordLinkDialog = ({
  target,
  onClose,
  onShowAccount,
}: {
  readonly target: LinkFor;
  readonly onClose: () => void;
  /** To the account that has the typed address already. */
  readonly onShowAccount: (email: string) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const [made, setMade] = useState<Made | null>(null);
  const question = useQuestion({ target, onClose, onMade: setMade, onShowAccount });
  const face = useAnswer(made, onClose) ?? question;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) face.dismiss();
      }}
      title={face.title}
      description={face.description}
      closeLabel={t('common.close')}
      footer={face.footer}
    >
      {face.body}
    </Dialog>
  );
};
