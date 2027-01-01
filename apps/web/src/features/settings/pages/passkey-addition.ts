/**
 * The steps of adding a passkey (#2517, D-566): the proof, the wait while the browser's own prompt is open, and then the key,
 * or why there is none. `add-passkey-dialog.tsx` draws them.
 *
 * - **A code typed once is not asked again** while the options it bought live: trying again asks the device with the same
 *   ones, for what is left of their time. Past it, or once the server has had an answer to them, the proof is asked anew and
 *   the screen says which.
 * - **A key the server surely refused** is on the device and on no account: the device's password manager is told, without being
 *   waited for, and the person that it may still be listed there. An answer that does not say leaves the key as it is.
 * - **Giving up closes the prompt**, by the dialog's own buttons and by leaving the page. While the device's answer is on its
 *   way to the server there is nothing to give up.
 * - The key is there from the moment it is added, named or not.
 */
import type {
  MySignIn,
  Passkey,
  PasskeyAdditionRequest,
  PasskeyCreationOptions,
} from '@purlay/types';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useApi } from '../../../data/api-provider';
import { isApiError } from '../../../data/errors';
import { useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { createPasskey, forgetPasskey, type PasskeyRefusal } from '../../../data/webauthn';
import { useI18n } from '../../../i18n/i18n-provider';
import { systemClock } from '../../../system-clock';
import { useStillHere } from '../../../ui/per-opening';
import { settleArrival } from '../../shell/arrival';
import { useProofRefusal, useTypedProof, type ProofSaid, type TypedProof } from './own-proof';

/** As long as the server keeps a challenge, where the options do not say. */
const OPTIONS_LIFETIME_MS = 5 * 60 * 1000;

export type AdditionStep =
  /** `again`: why the proof is asked a second time. */
  | { readonly at: 'proof'; readonly again?: 'expired' | 'spent' }
  | { readonly at: 'waiting' }
  | { readonly at: 'saving' }
  | { readonly at: 'not-added'; readonly why: string; readonly again: boolean }
  | { readonly at: 'named'; readonly passkey: Passkey };

/** The step an opening begins at: the one whose focus is the dialog's own. */
export const FIRST_STEP: AdditionStep = { at: 'proof' };
const NOTHING_SAID: ProofSaid = {};

/** What the device is asked with, and until when. */
interface Held {
  readonly options: PasskeyCreationOptions;
  readonly until: number;
}

const REFUSALS = {
  cancelled: 'settings.account.passkeys.notAdded.cancelled',
  held: 'settings.account.passkeys.notAdded.held',
  failed: 'settings.account.passkeys.notAdded.failed',
  unloaded: 'settings.account.passkeys.notAdded.unloaded',
} as const satisfies Record<PasskeyRefusal, string>;

/** What the server says of an account that may take no key, here as at the end: trying again changes nothing. */
const NOT_TAKEN = {
  PASSKEYS_LIMIT: 'settings.account.passkeys.notAdded.limit',
  PASSKEY_NOT_OFFERED: 'settings.account.passkeys.notAdded.organisation',
} as const;

const isNotTaken = (code: string): code is keyof typeof NOT_TAKEN => Object.hasOwn(NOT_TAKEN, code);

const codeOf = (caught: unknown): string => (isApiError(caught) ? caught.code : '');

/** Whether the server's answer to an addition leaves no doubt that it kept nothing. */
const isSurelyRefused = (caught: unknown): boolean =>
  isApiError(caught) && (caught.status === 400 || isNotTaken(caught.code));

export interface PasskeyAddition {
  readonly step: AdditionStep;
  readonly proof: TypedProof;
  readonly said: ProofSaid;
  /** The proof is on its way, or the device's answer is. */
  readonly busy: boolean;
  /** What was said of the proof is old: something was typed. */
  readonly typed: () => void;
  readonly prove: () => Promise<void>;
  readonly tryAgain: () => void;
  /** Closes the prompt; false while the answer is on its way, which nothing takes back. */
  readonly giveUp: () => boolean;
}

export const usePasskeyAddition = (signIn: MySignIn): PasskeyAddition => {
  const { t } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const describe = useDescribeFailure();
  const stillHere = useStillHere();
  const proof = useTypedProof(signIn);
  const proofRefusal = useProofRefusal();
  const [step, setStep] = useState<AdditionStep>(FIRST_STEP);
  const [said, setSaid] = useState<ProofSaid>(NOTHING_SAID);
  const [busy, setBusy] = useState(false);
  const held = useRef<Held>(undefined);
  const prompt = useRef<AbortController>(undefined);
  /** One prompt at a time, whatever was pressed before the page was drawn again. */
  const asking = useRef(false);

  useEffect(
    () => (): void => {
      prompt.current?.abort();
    },
    [],
  );

  const notAdded = (caught: unknown): AdditionStep => {
    if (!isSurelyRefused(caught)) {
      const why = `${t('settings.account.passkeys.notAdded.unknown')} ${describe(caught)}`;
      return { at: 'not-added', why, again: true };
    }
    const code = codeOf(caught);
    const reason = isNotTaken(code)
      ? NOT_TAKEN[code]
      : 'settings.account.passkeys.notAdded.refused';
    const why = `${t(reason)} ${t('settings.account.passkeys.notAdded.leftOnDevice')}`;
    return { at: 'not-added', why, again: !isNotTaken(code) };
  };

  const save = async (
    answer: PasskeyAdditionRequest,
    { rp }: PasskeyCreationOptions,
  ): Promise<void> => {
    setBusy(true);
    setStep({ at: 'saving' });
    let next: AdditionStep;
    try {
      next = { at: 'named', passkey: await api.addPasskey(answer) };
    } catch (caught) {
      next = notAdded(caught);
      if (isSurelyRefused(caught))
        forgetPasskey({ rpId: rp.id ?? globalThis.location.hostname, credentialId: answer.id });
    }
    // The server has had an answer to these options: it takes no second one.
    held.current = undefined;
    settleArrival();
    // Whatever it answered, the list may hold the key: an answer can be lost on its way back.
    await client.invalidateQueries({ queryKey: keys.mySignIn });
    setBusy(false);
    setStep(next);
  };

  const askDevice = async ({ options, until }: Held): Promise<void> => {
    if (asking.current) return;
    asking.current = true;
    const giving = new AbortController();
    prompt.current = giving;
    setStep({ at: 'waiting' });
    // The server counts from the first ask, so the device is given what is left of that and not the whole time anew.
    const timeout = until - systemClock.now().getTime();
    const ceremony = await createPasskey({ ...options, timeout }, giving.signal);
    asking.current = false;
    if (giving.signal.aborted || !stillHere()) return;
    if ('refused' in ceremony)
      setStep({ at: 'not-added', why: t(REFUSALS[ceremony.refused]), again: true });
    else await save(ceremony.response, options);
  };

  const prove = async (): Promise<void> => {
    if (busy) return;
    const unfilled = proof.missing();
    setSaid(unfilled);
    if (Object.keys(unfilled).length > 0) return;
    setBusy(true);
    const asked = systemClock.now().getTime();
    let options: PasskeyCreationOptions;
    try {
      options = await api.askPasskeyOptions(proof.sent());
    } catch (caught) {
      const code = codeOf(caught);
      setSaid(
        isNotTaken(code)
          ? { form: t(NOT_TAKEN[code]) }
          : proofRefusal(caught, t('settings.account.passkeys.addDialog.notStarted')),
      );
      // It may not be as this page has it: a password or a step set elsewhere, or no room for another key.
      if (isApiError(caught) && caught.status < 500)
        await client.invalidateQueries({ queryKey: keys.mySignIn });
      setBusy(false);
      return;
    }
    if (!stillHere()) return;
    // The code is used; the password stays, should the proof be asked again.
    proof.setCode('');
    const kept = { options, until: asked + (options.timeout ?? OPTIONS_LIFETIME_MS) };
    held.current = kept;
    setBusy(false);
    await askDevice(kept);
  };

  return {
    step,
    proof,
    said,
    busy,
    typed: (): void => {
      setSaid(NOTHING_SAID);
    },
    prove,
    tryAgain: (): void => {
      const kept = held.current;
      if (kept !== undefined && systemClock.now().getTime() < kept.until) {
        void askDevice(kept);
        return;
      }
      setSaid(NOTHING_SAID);
      // Nothing held: the server has had an answer to those options. Held and past: their time is up.
      setStep({ at: 'proof', again: kept === undefined ? 'spent' : 'expired' });
    },
    giveUp: (): boolean => {
      if (busy) return false;
      prompt.current?.abort();
      return true;
    },
  };
};
