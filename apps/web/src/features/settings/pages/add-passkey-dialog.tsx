/**
 * Adding a passkey (#2517, D-566), one dialog whose words, body and buttons are the step it is at (`passkey-addition.ts`).
 * Each step takes the focus and says its name, since what had the focus goes with the step before it. Closed at the name, the
 * key stays and is called *Passkey*.
 */
import type { MySignIn } from '@purlay/types';
import { useEffect, useId, useRef } from 'react';
import { Icon } from '../../../components/icon';
import { useI18n } from '../../../i18n/i18n-provider';
import { useAnnounce } from '../../../ui/announcer';
import { Button } from '../../../ui/button';
import { Dialog } from '../../../ui/dialog';
import { perOpening } from '../../../ui/per-opening';
import { ProofFields, ProofRefused } from './own-proof';
import { FIRST_STEP, usePasskeyAddition, type PasskeyAddition } from './passkey-addition';
import { NameFields, useNaming } from './passkey-name';

interface Head {
  readonly title: string;
  readonly description: string;
}

const useHead = ({ step }: PasskeyAddition, proves: boolean): Head => {
  const { t } = useI18n();
  switch (step.at) {
    case 'proof':
      return {
        title: t('settings.account.passkeys.addDialog.title'),
        description: t(
          proves
            ? 'settings.account.passkeys.addDialog.proof'
            : 'settings.account.passkeys.addDialog.noProof',
        ),
      };
    case 'waiting':
      return {
        title: t('settings.account.passkeys.waiting.title'),
        description: t('settings.account.passkeys.waiting.body'),
      };
    case 'saving':
      return {
        title: t('settings.account.passkeys.saving.title'),
        description: t('settings.account.passkeys.saving.body'),
      };
    case 'not-added':
      return { title: t('settings.account.passkeys.notAdded.title'), description: step.why };
    case 'unsure':
      return { title: t('settings.account.passkeys.unsure.title'), description: step.why };
    case 'named':
      return {
        title: t('settings.account.passkeys.added.title'),
        description: t('settings.account.passkeys.added.body'),
      };
  }
};

interface Targets {
  readonly form: React.RefObject<HTMLFormElement | null>;
  readonly proceed: React.RefObject<HTMLButtonElement | null>;
  readonly cancel: React.RefObject<HTMLButtonElement | null>;
  readonly name: React.RefObject<HTMLInputElement | null>;
}

/** The focus goes with each step after the first, and the step's words are read out. */
const useStepFocus = ({ step }: PasskeyAddition, head: Head): Targets => {
  const announce = useAnnounce();
  const form = useRef<HTMLFormElement>(null);
  const proceed = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const name = useRef<HTMLInputElement>(null);
  const words = useRef(head);
  words.current = head;

  useEffect(() => {
    if (step === FIRST_STEP) return;
    const target = {
      // Not the name a password manager reads, which takes no focus.
      proof:
        form.current?.querySelector<HTMLInputElement>('input:not([tabindex])') ?? proceed.current,
      waiting: cancel.current,
      saving: cancel.current,
      'not-added': cancel.current,
      unsure: cancel.current,
      named: name.current,
    }[step.at];
    target?.focus();
    const { title, description } = words.current;
    announce('why' in step ? 'assertive' : 'polite', `${title}. ${description}`);
  }, [step, announce]);

  return { form, proceed, cancel, name };
};

interface AddPasskeyDialogProps {
  readonly signIn: MySignIn;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** The way to a fresh sign-in, when the session is too old for this. */
  readonly onSignOut: () => void;
  /** The button that asked, which takes the focus afterwards where it still stands. */
  readonly addButton: () => HTMLElement | null;
  /** The card's list, which takes it where that button, or the key just added, has gone. */
  readonly listFocus: () => HTMLElement | null;
}

const AddPasskeyForm = ({
  signIn,
  open,
  onOpenChange,
  onSignOut,
  addButton,
  listFocus,
}: AddPasskeyDialogProps): React.JSX.Element => {
  const { t } = useI18n();
  const formId = useId();
  const addition = usePasskeyAddition(signIn);
  const naming = useNaming('');
  const head = useHead(addition, signIn.hasPassword || signIn.twoFactor);
  const targets = useStepFocus(addition, head);
  const { step, busy, proof, said } = addition;

  const close = (): void => {
    if (!naming.busy && addition.giveUp()) onOpenChange(false);
  };

  const submit = (): void => {
    if (step.at === 'proof') void addition.prove();
    if (step.at !== 'named') return;
    void naming.save(step.passkey.id).then((done) => {
      if (done) onOpenChange(false);
    });
  };

  const buttons =
    step.at === 'named' ? (
      <Button type="submit" form={formId} variant="primary" busy={naming.busy}>
        {t('settings.account.passkeys.name.save')}
      </Button>
    ) : (
      <>
        <Button ref={targets.cancel} waiting={busy} onClick={close}>
          {t('common.cancel')}
        </Button>
        {step.at === 'proof' && (
          <Button ref={targets.proceed} type="submit" form={formId} variant="primary" busy={busy}>
            {t('settings.account.passkeys.addDialog.continue')}
          </Button>
        )}
        {'why' in step && step.again && (
          <Button variant="primary" onClick={addition.tryAgain}>
            {t('common.retry')}
          </Button>
        )}
      </>
    );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
      title={head.title}
      description={head.description}
      closeLabel={t('common.close')}
      // With the last key an account takes the button goes too, and the dialog finds the list itself.
      returnFocus={() => (naming.wentAway() ? listFocus() : addButton())}
      footer={buttons}
    >
      {(step.at === 'waiting' || step.at === 'saving') && (
        <p role="status" className="flex items-center gap-2 text-body text-ink">
          <span aria-hidden="true" className="action-spin inline-flex">
            <Icon name="working" />
          </span>
          {t(
            step.at === 'waiting'
              ? 'settings.account.passkeys.waiting.status'
              : 'settings.account.passkeys.saving.status',
          )}
        </p>
      )}
      {(step.at === 'proof' || step.at === 'named') && (
        <form
          ref={targets.form}
          id={formId}
          aria-label={head.title}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
          className="flex flex-col gap-4 empty:hidden"
        >
          {step.at === 'named' ? (
            <NameFields naming={naming} ref={targets.name} />
          ) : (
            <>
              {step.again !== undefined && (
                <p role="alert" className="text-label text-danger-text">
                  {t(`settings.account.passkeys.addDialog.${step.again}`)}
                </p>
              )}
              <ProofFields signIn={signIn} said={said} proof={proof} onTyped={addition.typed} />
              <ProofRefused
                said={said}
                onSignOut={() => {
                  close();
                  onSignOut();
                }}
              />
            </>
          )}
        </form>
      )}
    </Dialog>
  );
};

/** Each opening starts anew, at the proof. */
export const AddPasskeyDialog = perOpening(AddPasskeyForm);
