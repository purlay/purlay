/**
 * What the sign-in card asks for, one step at a time: the address and password, the second step's code where the account asks
 * for one (D-236), the code before a provider is linked (D-506), and the sentence that a link is on its way. Each step has its own title, which is the page's heading. What
 * stands beside the password — the other ways in, the company's door, the line about new accounts (`beside`) — belongs to
 * that step and leaves with it. What was typed is kept here, so coming back to the password finds it.
 */
import { SIGN_IN_LINK_TTL_MINUTES, type LinkedProvider } from '@purlay/types';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/icon';
import { useI18n } from '../../i18n/i18n-provider';
import { Button } from '../../ui/button';
import { useOnline } from '../../ui/online';
import { DoorSteps } from './door-steps';
import { FirstLinkStep } from './first-link-step';
import { LinkSentRule } from './link-sent-rule';
import { OfflineLine } from './offline-line';
import { PasswordStep, type Typed } from './password-step';
import { pointsFinely } from './pointer';
import { heldAddress, releaseAddress } from './reset-handoff';
import { SecondStepForm } from './second-step-form';
import { useFieldInView } from './use-field-in-view';

type Step =
  | {
      readonly at: 'password';
      readonly focus: 'email' | 'password' | null;
      readonly said: string | null;
    }
  | { readonly at: 'code' }
  | { readonly at: 'first-link'; readonly provider: LinkedProvider }
  | { readonly at: 'sent' };

interface SignInStepsProps {
  /** The provider that sent the person here for their code, before it is linked; the first step then. */
  readonly firstLink: LinkedProvider | null;
  /** The person went back from that step: the address no longer says it. */
  readonly onFirstLinkLeft: () => void;
  readonly withPassword: boolean;
  /** Whether this server can send a link, as the page's own read of `/api/auth/methods` says. */
  readonly mail: boolean;
  /**
   * What the password form says of a forgotten password (D-363 §8): `reset` offers the link's page where the server
   * can mail one, `administrator` says once, quietly, that the server's administrator resets it where it cannot,
   * and nothing where the page could not ask.
   */
  readonly forgot?: 'reset' | 'administrator';
  /** Why the person is here again; it stays above every step. The address is read with it (`noteId`). */
  readonly note: React.ReactNode;
  readonly noteId?: string;
  /** Under the first step's title. */
  readonly lead: React.ReactNode;
  /** Given what moves focus to the sentence that says there is no connection. */
  readonly beside: (onOffline: () => void) => React.ReactNode;
  /** Reads who a sign-in just made here belongs to, and answers whether it could. */
  readonly identify: () => Promise<boolean>;
  readonly onSignedIn: () => void;
}

/** With a pointer the address is where the person is wanted; on touch a keyboard nobody asked for would cover the card. */
const focusOnArrival = (address: string): 'email' | 'password' | null => {
  if (!pointsFinely()) return null;
  return address === '' ? 'email' : 'password';
};

const LinkSent = ({
  email,
  onAnother,
}: {
  readonly email: string;
  readonly onAnother: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const said = useRef<HTMLParagraphElement>(null);
  // The button pressed is gone: focus is on what replaced it, so a screen reader reads it.
  useEffect(() => {
    said.current?.focus();
  }, []);
  return (
    <section className="flex w-full flex-col items-start text-left">
      <span
        aria-hidden="true"
        className="sign-in-mark mb-4 inline-flex size-avatar-lg items-center justify-center rounded-pill bg-accent-subtle text-accent-text"
      >
        <Icon name="send" />
      </span>
      <h1 className="sign-in-title">{t('signIn.reset.sentTitle')}</h1>
      <p
        ref={said}
        tabIndex={-1}
        className="mt-1 mb-4 text-pretty break-words text-body text-ink-muted outline-none"
      >
        {t('signIn.email.sent', { email, minutes: SIGN_IN_LINK_TTL_MINUTES })}
      </p>
      <LinkSentRule email={email} />
      <Button variant="ghost" data-door="control" className="-ml-4" onClick={onAnother}>
        {t('signIn.email.another')}
      </Button>
    </section>
  );
};

interface Visit {
  readonly key: number;
  readonly step: Step;
  readonly back: boolean;
}

export const SignInSteps = ({
  firstLink,
  onFirstLinkLeft,
  withPassword,
  mail,
  forgot,
  note,
  noteId,
  lead,
  beside,
  identify,
  onSignedIn,
}: SignInStepsProps): React.JSX.Element => {
  const { t } = useI18n();
  const online = useOnline();
  useFieldInView();
  const offline = useRef<HTMLParagraphElement>(null);
  // An address carried from the reset card, when a person came back from it (`reset-handoff.ts`).
  const [typed, setTyped] = useState<Typed>(() => ({ email: heldAddress(), password: '' }));
  const [visit, setVisit] = useState<Visit>(() => ({
    key: 0,
    step:
      firstLink === null
        ? { at: 'password', focus: focusOnArrival(heldAddress()), said: null }
        : { at: 'first-link', provider: firstLink },
    back: false,
  }));
  const go = (step: Step, back: boolean): void => {
    setVisit((from) => ({ key: from.key + 1, step, back }));
  };
  // What was carried here is used; it is not kept for the next visit.
  useEffect(() => {
    releaseAddress();
  }, []);
  // The field the person was in when a press went to the offline sentence, to come back to.
  const cameFrom = useRef<HTMLInputElement | null>(null);
  const goToOffline = (): void => {
    const active = document.activeElement;
    cameFrom.current = active instanceof HTMLInputElement ? active : null;
    offline.current?.focus();
  };
  const backFromOffline = useCallback((): void => {
    const field =
      cameFrom.current?.isConnected === true
        ? cameFrom.current
        : offline.current?.parentElement?.querySelector<HTMLInputElement>(
            '[data-step]:not([inert]) input',
          );
    field?.focus();
  }, []);

  const content = (step: Step): React.JSX.Element => {
    switch (step.at) {
      case 'password':
        return (
          <div className="sign-in-columns">
            <div className="sign-in-head">
              <h1 className="sign-in-title">{t('signIn.title')}</h1>
              {lead}
            </div>
            <PasswordStep
              typed={typed}
              focus={step.focus}
              said={step.said}
              withPassword={withPassword}
              mail={mail}
              {...(forgot === undefined ? {} : { forgot })}
              {...(noteId === undefined ? {} : { noteId })}
              identify={identify}
              onSignedIn={onSignedIn}
              onSecondStep={(now) => {
                setTyped(now);
                go({ at: 'code' }, false);
              }}
              onLinkSent={(now) => {
                setTyped(now);
                go({ at: 'sent' }, false);
              }}
              onOffline={goToOffline}
            />
            <div data-glides="">{beside(goToOffline)}</div>
          </div>
        );
      case 'code':
        return (
          <SecondStepForm
            whose={{ email: typed.email }}
            identify={identify}
            onSignedIn={onSignedIn}
            onRestart={(over) => {
              const said = over ? t('signIn.code.expired') : null;
              go({ at: 'password', focus: 'password', said }, true);
            }}
            onOffline={goToOffline}
          />
        );
      case 'first-link':
        return (
          <FirstLinkStep
            provider={step.provider}
            identify={identify}
            onSignedIn={onSignedIn}
            onRestart={(said) => {
              go({ at: 'password', focus: 'email', said }, true);
              onFirstLinkLeft();
            }}
            onOffline={goToOffline}
          />
        );
      case 'sent':
        return (
          <LinkSent
            email={typed.email}
            onAnother={() => {
              go({ at: 'password', focus: 'email', said: null }, true);
            }}
          />
        );
    }
  };

  return (
    <>
      {!online && <OfflineLine line={offline} onGone={backFromOffline} />}
      {note}
      <DoorSteps step={{ key: visit.key, content: content(visit.step) }} back={visit.back} />
    </>
  );
};
