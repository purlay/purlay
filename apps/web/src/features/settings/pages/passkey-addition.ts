/**
 * The steps of adding a passkey (#2517, D-566): the proof, the wait while the browser's own prompt is open, and then the key,
 * or why there is none. `add-passkey-dialog.tsx` draws them.
 *
 * - **A code typed once is not asked again** while the options it bought live: trying again asks the device with the same
 *   ones, for what is left of their time. Past it, or once the server has had an answer to them, the proof is asked anew and
 *   the screen says which.
 * - **The list is asked before a refusal is believed**: a request sent twice is kept and then refused, and a key that came to the
 *   list is added, whatever was answered.
 * - **A key the server surely refused** is on the device and on no account: the device's password manager is told, without being
 *   waited for, and the person that it may still be listed there. Where the answer and the list leave it open, the key is left
 *   as it is and the step says so.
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
import { isApiError, type ApiError } from '../../../data/errors';
import { useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { createPasskey, forgetPasskey, type PasskeyRefusal } from '../../../data/webauthn';
import { useI18n } from '../../../i18n/i18n-provider';
import { systemClock } from '../../../system-clock';
import { useStillHere } from '../../../ui/per-opening';
import { settleArrival } from '../../shell/arrival';
import { refusedWait } from '../../sign-in/wait-words';
import { useProofRefusal, useTypedProof, type ProofSaid, type TypedProof } from './own-proof';

/** As long as the server keeps a challenge, where the options do not say. */
const OPTIONS_LIFETIME_MS = 5 * 60 * 1000;

export type AdditionStep =
  /** `again`: why the proof is asked a second time. */
  | { readonly at: 'proof'; readonly again?: 'expired' | 'spent' }
  | { readonly at: 'waiting' }
  | { readonly at: 'saving' }
  /** `unsure`: the server's answer, and its list, leave open whether it kept the key. */
  | { readonly at: 'not-added' | 'unsure'; readonly why: string; readonly again: boolean }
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

/** With these the server kept nothing of the request it answers: not understood, no session, not allowed, too many. */
const KEPT_NOTHING: readonly number[] = [400, 401, 403, 429];

const isRefusal = (caught: unknown): caught is ApiError =>
  isApiError(caught) && (KEPT_NOTHING.includes(caught.status) || isNotTaken(caught.code));

const isSessionOver = (caught: unknown): boolean => isApiError(caught) && caught.status === 401;

/** The list on both sides of an addition, each as the server had it; nothing where it could not be read. */
interface Lists {
  readonly before: readonly Passkey[] | undefined;
  readonly after: readonly Passkey[] | undefined;
}

/** The key that came to the list with the addition; `unknown` where the two cannot be compared. */
const keyBetween = ({ before, after }: Lists): Passkey | 'none' | 'unknown' => {
  if (before === undefined || after === undefined) return 'unknown';
  const held = new Set(before.map(({ id }) => id));
  return after.find(({ id }) => !held.has(id)) ?? 'none';
};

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

/** The account's keys on both sides of an addition. */
const useKeysAround = (): {
  readonly keysBefore: () => Promise<readonly Passkey[] | undefined>;
  readonly keysAfter: (caught: unknown) => Promise<readonly Passkey[] | undefined>;
} => {
  const api = useApi();
  const client = useQueryClient();

  /**
   * The keys before the addition: read now and not taken from the page, which may not know of one added elsewhere while the
   * prompt was open. Beside the page's own read, since a refusal of that one takes the card away, and this dialog with it.
   */
  const keysBefore = async (): Promise<readonly Passkey[] | undefined> => {
    try {
      return (await api.mySignIn()).passkeys;
    } catch {
      // The addition is sent all the same; without this list its answer alone says less.
      return undefined;
    }
  };

  /** The keys after it, as the page draws them from now on. */
  const keysAfter = async (caught: unknown): Promise<readonly Passkey[] | undefined> => {
    // A session that ended lists nothing either: asking would only take the card away, and with it what is said here.
    if (isSessionOver(caught)) return undefined;
    await client.invalidateQueries({ queryKey: keys.mySignIn });
    const read = client.getQueryState<MySignIn>(keys.mySignIn);
    // Only an answer makes it valid again: a read that failed leaves the old list, and it marked.
    return read?.isInvalidated === false ? read.data?.passkeys : undefined;
  };

  return { keysBefore, keysAfter };
};

export const usePasskeyAddition = (signIn: MySignIn): PasskeyAddition => {
  const { t } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const describe = useDescribeFailure();
  const { keysBefore, keysAfter } = useKeysAround();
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

  const unsure = (caught: unknown): AdditionStep => {
    const look = t('settings.account.passkeys.unsure.body');
    // A refusal's own sentence would say what this step does not know.
    return {
      at: 'unsure',
      why: isRefusal(caught) ? look : `${look} ${describe(caught)}`,
      again: true,
    };
  };

  const refused = (refusal: ApiError): AdditionStep => {
    const { code, status } = refusal;
    const sentences = [
      t(isNotTaken(code) ? NOT_TAKEN[code] : 'settings.account.passkeys.notAdded.refused'),
    ];
    // Not `describe`, which has the session read again: the sign-in screen would come before this is read.
    if (isSessionOver(refusal)) sentences.push(t('failure.session'));
    if (status === 429) {
      const { key, count } = refusedWait(refusal, 'settings.account.twoFactor.tooMany');
      sentences.push(t(key, { count }));
    }
    sentences.push(t('settings.account.passkeys.notAdded.leftOnDevice'));
    return { at: 'not-added', why: sentences.join(' '), again: !isNotTaken(code) };
  };

  /** What an addition that was not answered with its key came to, by the list first and by the answer after it. */
  const unanswered = (caught: unknown, lists: Lists, tellDevice: () => void): AdditionStep => {
    const made = keyBetween(lists);
    if (typeof made === 'object') return { at: 'named', passkey: made };
    if (!isRefusal(caught)) return unsure(caught);
    if (made === 'none') tellDevice();
    // Nothing is looked at without a session, so that refusal stands without a list.
    else if (!isSessionOver(caught)) return unsure(caught);
    return refused(caught);
  };

  const save = async (
    answer: PasskeyAdditionRequest,
    { rp }: PasskeyCreationOptions,
  ): Promise<void> => {
    setBusy(true);
    setStep({ at: 'saving' });
    const before = await keysBefore();
    let next: AdditionStep;
    try {
      next = { at: 'named', passkey: await api.addPasskey(answer) };
      await client.invalidateQueries({ queryKey: keys.mySignIn });
    } catch (caught) {
      // Whatever it answered, the list may hold the key: an answer can be lost on its way back, and the request sent again.
      next = unanswered(caught, { before, after: await keysAfter(caught) }, () => {
        forgetPasskey({ rpId: rp.id ?? globalThis.location.hostname, credentialId: answer.id });
      });
    }
    // The server has had an answer to these options: it takes no second one.
    held.current = undefined;
    settleArrival();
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
