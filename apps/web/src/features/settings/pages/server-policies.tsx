/**
 * Administration → Server's rules about people: who may make an account, how they sign in, how long a session
 * lasts, and who may make a workspace (D-179 §4.7, D-155, D-169, D-239, D-244). Each touches everybody, and an arrow
 * key moves a choice, so nothing is sent until Save; a choice left unsaved is let go with the page, as it decides who
 * gets in (D-520). Each says in one sentence what it means, and is read by the server on the next request, so nothing
 * needs a restart.
 */
import {
  SESSION_IDLE_TIMEOUT_HOURS,
  SESSION_MAX_AGE_DAYS,
  type ServerSettingsAnswer,
  type SessionIdleTimeoutHours,
  type SessionMaxAgeDays,
} from '@purlay/types';
import { useId, useState } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { Button } from '../../../ui/button';
import { Select } from '../../../ui/select';
import { isSetupFailure } from '../../setup/client';
import { Note } from '../../setup/parts';
import { Choices } from '../choices';
import { SaveOutcome, SettingsCard, SettingsRow, SettingsTextRow } from '../page';
import {
  PolicyFooter,
  PolicyNotes,
  usePolicySave,
  useWaitingChoice,
  type Outcome,
  type PolicyStep,
  type WaitingChoice,
} from '../policy-choice';
import { useServerClient, type CreatorsChoice } from '../server-context';
import { ChangeFailure, useRefresh } from '../server-parts';
import {
  isSignInTooOld,
  SignInAgainButton,
  SignInAgainPanel,
  useSignInAge,
} from '../sign-in-again';

export const PolicyCard = ({
  view,
}: {
  readonly view: ServerSettingsAnswer;
}): React.JSX.Element => {
  const { t } = useI18n();
  const signUp = useWaitingChoice(view.settings.signUp);
  const { busy, failure, outcome, edited, save } = usePolicySave(t('settings.server.policy.saved'));

  return (
    <SettingsCard
      title={t('settings.server.policy.title')}
      description={t('settings.server.policy.description')}
      footer={
        <PolicyFooter
          waits={signUp.waits}
          busy={busy}
          outcome={outcome}
          onSave={() => {
            void save([{ change: { signUp: signUp.value }, settle: signUp.settle }]);
          }}
        />
      }
    >
      <SettingsRow label={t('settings.server.policy.label')} wide>
        <Choices
          label={t('settings.server.policy.label')}
          disabled={busy}
          value={signUp.value}
          choices={[
            {
              value: 'invite-only',
              label: t('settings.server.policy.invite-only'),
              description: t('settings.server.policy.invite-only.body'),
            },
            {
              value: 'open',
              label: t('settings.server.policy.open'),
              description: t('settings.server.policy.open.body'),
            },
          ]}
          onChange={(value) => {
            edited();
            signUp.choose(value);
          }}
        />
      </SettingsRow>
      <PolicyNotes>
        {signUp.waits && (
          <Note tone={signUp.value === 'open' ? 'warn' : 'info'}>
            {t(`settings.server.policy.${signUp.value}.effect`)}
          </Note>
        )}
        {failure !== null && <ChangeFailure failure={failure} />}
      </PolicyNotes>
    </SettingsCard>
  );
};

interface SignInChoices {
  readonly twoFactor: WaitingChoice<boolean>;
  readonly passwords: WaitingChoice<boolean>;
}

/** The step that may hold the administrator back goes last: after it, the server would refuse the other. */
const signInSteps = ({ twoFactor, passwords }: SignInChoices): readonly PolicyStep[] => {
  const passwordStep: PolicyStep[] = passwords.waits
    ? [{ change: { passwordSignIn: passwords.value }, settle: passwords.settle }]
    : [];
  const twoFactorStep: PolicyStep[] = twoFactor.waits
    ? [{ change: { requireTwoFactor: twoFactor.value }, settle: twoFactor.settle }]
    : [];
  return twoFactor.value
    ? [...passwordStep, ...twoFactorStep]
    : [...twoFactorStep, ...passwordStep];
};

/** Whom the waiting choices touch, and what happens to those signed in now. */
const SignInEffects = ({ twoFactor, passwords }: SignInChoices): React.JSX.Element => {
  const { t } = useI18n();
  /** Whoever has a password and no second step is held back once this is saved. */
  const holdsBack = (twoFactor.waits || passwords.waits) && twoFactor.value && passwords.value;
  return (
    <>
      {twoFactor.waits && !twoFactor.value && (
        <Note>{t('settings.server.signIn.twoFactor.off.effect')}</Note>
      )}
      {twoFactor.waits && twoFactor.value && !passwords.value && (
        <Note>{t('settings.server.signIn.twoFactor.on.idle')}</Note>
      )}
      {passwords.waits && (
        <Note tone={passwords.value ? 'info' : 'warn'}>
          {t(`settings.server.signIn.passwords.${passwords.value ? 'on' : 'off'}.effect`)}
        </Note>
      )}
      {holdsBack && <Note tone="warn">{t('settings.server.signIn.twoFactor.on.effect')}</Note>}
    </>
  );
};

/**
 * How people sign in (D-239): whether an account with a password must turn on two-step verification, and
 * whether a password signs in at all. A choice waits for Save, and says before it whom it touches. Passwords can be
 * turned off only while GitHub, Google or single sign-on serves, and the server refuses it otherwise — said here in its
 * words, as is a refusal because somebody else changed the page in between. Requiring the second step may hold the
 * administrator back too: the identity is read again, and the session gate says what to do. Letting passwords sign in
 * opens a way in, so it asks for a recent sign-in (D-517): said as it is chosen, and nothing is sent.
 */
export const SignInPolicyCard = ({
  view,
}: {
  readonly view: ServerSettingsAnswer;
}): React.JSX.Element => {
  const { t } = useI18n();
  const twoFactor = useWaitingChoice(view.settings.requireTwoFactor);
  const passwords = useWaitingChoice(view.settings.passwordSignIn);
  const { busy, failure, outcome, edited, save } = usePolicySave(t('settings.server.signIn.saved'));
  const signInAge = useSignInAge();
  const [signInFirst, setSignInFirst] = useState(false);
  const providers = view.channels.github || view.channels.oidc || view.channels.google;
  const waits = twoFactor.waits || passwords.waits;

  const submit = (): void => {
    const asksFirst = passwords.waits && passwords.value && signInAge() === 'old';
    setSignInFirst(asksFirst);
    if (asksFirst) return;
    void save(signInSteps({ twoFactor, passwords }));
  };

  return (
    <SettingsCard
      title={t('settings.server.signIn.title')}
      description={t('settings.server.signIn.description')}
      footer={
        <PolicyFooter
          waits={waits}
          blocked={signInFirst}
          busy={busy}
          outcome={outcome}
          onSave={submit}
        />
      }
    >
      <SettingsRow label={t('settings.server.signIn.twoFactor')} wide>
        <Choices
          label={t('settings.server.signIn.twoFactor')}
          disabled={busy}
          value={twoFactor.value ? 'on' : 'off'}
          choices={[
            {
              value: 'off',
              label: t('settings.server.signIn.twoFactor.off'),
              description: t('settings.server.signIn.twoFactor.off.body'),
            },
            {
              value: 'on',
              label: t('settings.server.signIn.twoFactor.on'),
              description: t('settings.server.signIn.twoFactor.on.body'),
            },
          ]}
          onChange={(value) => {
            edited();
            twoFactor.choose(value === 'on');
          }}
        />
      </SettingsRow>
      <SettingsRow
        label={t('settings.server.signIn.passwords')}
        wide
        {...(providers || !view.settings.passwordSignIn
          ? {}
          : { description: t('settings.server.signIn.passwords.needsProvider') })}
      >
        <Choices
          label={t('settings.server.signIn.passwords')}
          disabled={busy}
          value={passwords.value ? 'on' : 'off'}
          choices={[
            {
              value: 'on',
              label: t('settings.server.signIn.passwords.on'),
              description: t('settings.server.signIn.passwords.on.body'),
            },
            {
              value: 'off',
              label: t('settings.server.signIn.passwords.off'),
              description: t('settings.server.signIn.passwords.off.body'),
            },
          ]}
          onChange={(value) => {
            edited();
            passwords.choose(value === 'on');
            setSignInFirst(
              value === 'on' && !view.settings.passwordSignIn && signInAge() === 'old',
            );
          }}
        />
      </SettingsRow>
      <PolicyNotes>
        <SignInEffects twoFactor={twoFactor} passwords={passwords} />
        {signInFirst && (
          <SignInAgainPanel
            onCancel={() => {
              setSignInFirst(false);
              passwords.settle();
            }}
          />
        )}
        {failure !== null && <ChangeFailure failure={failure} />}
        {isSignInTooOld(failure) && <SignInAgainButton />}
      </PolicyNotes>
    </SettingsCard>
  );
};

/** What a select says for a rule that is off: no number is a duration. */
const OFF = 'off';

/** Whether `next` ends sessions sooner than `held`: a rule that is off ends none. */
const sooner = (next: number | null, held: number | null): boolean =>
  next !== null && (held === null || next < held);

/**
 * How long a session lasts (D-244): signed out after so long unused, and signed in again after so long whatever
 * is done. Each a select of the durations the server takes (`@purlay/types`); a choice waits for Save. Sessions already
 * open follow from their next request, the native application's too.
 */
export const SessionLifetimeCard = ({
  view,
}: {
  readonly view: ServerSettingsAnswer;
}): React.JSX.Element => {
  const { t } = useI18n();
  const idleId = useId();
  const maxAgeId = useId();
  const held = view.settings;
  const idle = useWaitingChoice<SessionIdleTimeoutHours | null>(held.sessionIdleTimeoutHours);
  const maxAge = useWaitingChoice<SessionMaxAgeDays | null>(held.sessionMaxAgeDays);
  const { busy, failure, outcome, edited, save } = usePolicySave(t('settings.server.signIn.saved'));
  const waits = idle.waits || maxAge.waits;
  const shortens =
    sooner(idle.value, held.sessionIdleTimeoutHours) ||
    sooner(maxAge.value, held.sessionMaxAgeDays);

  const submit = (): void => {
    // The longest a session may last goes last: it may end this one, and the time without use does not.
    void save([
      ...(idle.waits
        ? [{ change: { sessionIdleTimeoutHours: idle.value }, settle: idle.settle }]
        : []),
      ...(maxAge.waits
        ? [{ change: { sessionMaxAgeDays: maxAge.value }, settle: maxAge.settle }]
        : []),
    ]);
  };

  /** A duration in the words a person uses: weeks, days or hours, whichever divides it. */
  const hoursNamed = (hours: number): string =>
    hours % (24 * 7) === 0
      ? t('settings.server.lifetime.weeks', { count: hours / (24 * 7) })
      : hours % 24 === 0
        ? t('settings.server.lifetime.days', { count: hours / 24 })
        : t('settings.server.lifetime.hours', { count: hours });

  return (
    <SettingsCard
      title={t('settings.server.lifetime.title')}
      description={t('settings.server.lifetime.description')}
      footer={<PolicyFooter waits={waits} busy={busy} outcome={outcome} onSave={submit} />}
    >
      <SettingsRow
        label={t('settings.server.lifetime.idle')}
        description={t('settings.server.lifetime.idle.hint')}
        htmlFor={idleId}
        fill
      >
        <Select
          id={idleId}
          disabled={busy}
          className="w-full"
          value={idle.value === null ? OFF : String(idle.value)}
          onChange={(event) => {
            const chosen = SESSION_IDLE_TIMEOUT_HOURS.find(
              (hours) => String(hours) === event.target.value,
            );
            edited();
            idle.choose(chosen ?? null);
          }}
        >
          <option value={OFF}>{t('settings.server.lifetime.idle.off')}</option>
          {SESSION_IDLE_TIMEOUT_HOURS.map((hours) => (
            <option key={hours} value={String(hours)}>
              {hoursNamed(hours)}
            </option>
          ))}
        </Select>
      </SettingsRow>
      <SettingsRow
        label={t('settings.server.lifetime.maxAge')}
        description={t('settings.server.lifetime.maxAge.hint')}
        htmlFor={maxAgeId}
        fill
      >
        <Select
          id={maxAgeId}
          disabled={busy}
          className="w-full"
          value={maxAge.value === null ? OFF : String(maxAge.value)}
          onChange={(event) => {
            const chosen = SESSION_MAX_AGE_DAYS.find((days) => String(days) === event.target.value);
            edited();
            maxAge.choose(chosen ?? null);
          }}
        >
          <option value={OFF}>{t('settings.server.lifetime.maxAge.off')}</option>
          {SESSION_MAX_AGE_DAYS.map((days) => (
            <option key={days} value={String(days)}>
              {hoursNamed(days * 24)}
            </option>
          ))}
        </Select>
      </SettingsRow>
      <PolicyNotes>
        {waits && (
          <Note tone={shortens ? 'warn' : 'info'}>
            {t(`settings.server.lifetime.${shortens ? 'shorter' : 'longer'}.effect`)}
          </Note>
        )}
        {failure !== null && <ChangeFailure failure={failure} />}
      </PolicyNotes>
    </SettingsCard>
  );
};

/** A GitHub login, as the server takes one (D-155). */
const LOGIN = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;

/** The logins typed, trimmed and without the empty ones. */
const loginsOf = (typed: string): string[] =>
  typed
    .split(',')
    .map((login) => login.trim())
    .filter((login) => login !== '');

export const CreatorsCard = ({
  view,
}: {
  readonly view: ServerSettingsAnswer;
}): React.JSX.Element => {
  const { t } = useI18n();
  const client = useServerClient();
  const refresh = useRefresh();
  const now = view.settings.workspaceCreators;
  const [draft, setDraft] = useState<{
    readonly kind: 'first' | 'anyone' | 'listed';
    readonly typed: string;
  } | null>(null);
  const kind = draft?.kind ?? now.kind;
  const typed = draft?.typed ?? (now.kind === 'listed' ? now.logins.join(', ') : '');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [wrong, setWrong] = useState(false);

  const logins = loginsOf(typed);
  const listProblem =
    kind === 'listed' && (logins.length === 0 || !logins.every((login) => LOGIN.test(login)));
  const unchanged =
    kind === now.kind &&
    (kind !== 'listed' ||
      (now.kind === 'listed' &&
        [...now.logins].sort().join(',') ===
          [...new Set(logins.map((login) => login.toLowerCase()))].sort().join(',')));

  const save = async (): Promise<void> => {
    if (busy) return;
    if (listProblem) {
      setWrong(true);
      return;
    }
    const choice: CreatorsChoice = kind === 'listed' ? { kind, logins } : { kind };
    setBusy(true);
    setFailure(null);
    setOutcome(null);
    try {
      await client.creators(choice);
      await refresh({
        workspaceCreators:
          choice.kind === 'listed'
            ? {
                kind: 'listed',
                logins: [...new Set(choice.logins.map((login) => login.toLowerCase()))].sort(),
              }
            : choice,
      });
      setDraft(null);
      setOutcome({ ok: true, words: t('settings.server.creators.saved') });
    } catch (caught) {
      if (isSetupFailure(caught) && 'workspaceCreators' in caught.fields) setWrong(true);
      else setFailure(caught);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsCard
      title={t('settings.server.creators.title')}
      description={t('settings.server.creators.description')}
      footer={
        <>
          {failure === null ? (
            <SaveOutcome outcome={outcome} />
          ) : (
            <ChangeFailure failure={failure} />
          )}
          <Button
            variant="primary"
            busy={busy}
            disabled={busy || unchanged}
            onClick={() => {
              void save();
            }}
          >
            {t('settings.server.creators.save')}
          </Button>
        </>
      }
    >
      <SettingsRow label={t('settings.server.creators.label')} wide>
        <Choices
          label={t('settings.server.creators.label')}
          disabled={busy}
          value={kind}
          choices={[
            {
              value: 'first',
              label: t('settings.server.creators.first'),
              description: t('settings.server.creators.first.body'),
            },
            {
              value: 'anyone',
              label: t('settings.server.creators.anyone'),
              description: t('settings.server.creators.anyone.body'),
            },
            {
              value: 'listed',
              label: t('settings.server.creators.listed'),
              description: t('settings.server.creators.listed.body'),
            },
          ]}
          onChange={(value) => {
            setDraft({ kind: value, typed });
            setWrong(false);
            setOutcome(null);
          }}
        />
      </SettingsRow>
      {kind === 'listed' && (
        <SettingsTextRow
          readOnly={busy}
          label={t('settings.server.creators.logins')}
          hint={t('settings.server.creators.loginsHint')}
          value={typed}
          autoComplete="off"
          spellCheck={false}
          className="font-mono"
          {...(wrong && listProblem ? { error: t('settings.server.creators.loginsError') } : {})}
          onChange={(event) => {
            setDraft({ kind, typed: event.target.value });
            setWrong(false);
            setOutcome(null);
          }}
        />
      )}
    </SettingsCard>
  );
};
