/**
 * The browser's side of a passkey (#2517, D-566): the one place the browser library is imported, read when a ceremony is first
 * wanted, so it is in no first load. A ceremony the browser refuses comes back as one word, never as what it threw.
 */
import type {
  PasskeyAdditionRequest,
  PasskeyCreationOptions,
  PasskeyRequestOptions,
  PasskeySignInRequest,
  RemovedPasskey,
} from '@purlay/types';
import type * as Library from '@simplewebauthn/browser';

const library = async (): Promise<typeof Library> => await import('@simplewebauthn/browser');

/** Whether this browser makes and uses passkeys: answered at once, so nothing on the page jumps. */
export const supportsPasskeys = (): boolean => typeof globalThis.PublicKeyCredential === 'function';

/** For what nobody waits on and nothing can be done about. */
const ignored = (): undefined => undefined;

/** Reads the library ahead of a press that will ask the device: a browser wants its prompt close behind the press. */
export const preparePasskeys = (): void => {
  // A page that cannot read it now says so when the ceremony asks again.
  library().catch(ignored);
};

/**
 * `cancelled`: the prompt was closed, ran out of time or was given up. `held`: this device has a key of the account already.
 * `unloaded`: the browser library did not come, so the device was never asked.
 */
export type PasskeyRefusal = 'cancelled' | 'held' | 'failed' | 'unloaded';

export type Ceremony<Response> =
  { readonly response: Response } | { readonly refused: PasskeyRefusal };

const refusalOf = (caught: unknown): PasskeyRefusal => {
  const name = caught instanceof Error ? caught.name : '';
  if (name === 'NotAllowedError' || name === 'AbortError') return 'cancelled';
  return name === 'InvalidStateError' ? 'held' : 'failed';
};

const ceremony = async <Response>(
  run: (the: typeof Library) => Promise<Response>,
  signal: AbortSignal,
): Promise<Ceremony<Response>> => {
  let the: typeof Library;
  try {
    the = await library();
  } catch {
    return { refused: 'unloaded' };
  }
  if (signal.aborted) return { refused: 'cancelled' };
  const giveUp = (): void => {
    the.WebAuthnAbortService.cancelCeremony();
  };
  try {
    const running = run(the);
    signal.addEventListener('abort', giveUp, { once: true });
    return { response: await running };
  } catch (caught) {
    return { refused: refusalOf(caught) };
  } finally {
    signal.removeEventListener('abort', giveUp);
  }
};

/**
 * What the contract declares of a browser's answer, picked field by field: the server refuses a field it did not declare (D-57),
 * and a browser answers with more, and may with others yet.
 */
const additionOf = ({
  id,
  rawId,
  type,
  response,
}: Library.RegistrationResponseJSON): PasskeyAdditionRequest => {
  const { clientDataJSON, attestationObject, transports } = response;
  return {
    id,
    rawId,
    type,
    response: {
      clientDataJSON,
      attestationObject,
      ...(transports === undefined ? {} : { transports }),
    },
  };
};

/** Asks the device for a new key. `signal` closes its prompt. */
export const createPasskey = (
  options: PasskeyCreationOptions,
  signal: AbortSignal,
): Promise<Ceremony<PasskeyAdditionRequest>> =>
  ceremony(
    async ({ startRegistration }) =>
      additionOf(
        await startRegistration({
          // The contract says these words as strings; the browser refuses one it does not know.
          optionsJSON: options as Library.PublicKeyCredentialCreationOptionsJSON,
        }),
      ),
    signal,
  );

/** The same of a sign-in's answer. A device that names nobody sends no `userHandle`. */
const answerOf = ({
  id,
  rawId,
  type,
  response,
}: Library.AuthenticationResponseJSON): PasskeySignInRequest => {
  const { clientDataJSON, authenticatorData, signature, userHandle } = response;
  return {
    id,
    rawId,
    type,
    response: {
      clientDataJSON,
      authenticatorData,
      signature,
      ...(userHandle === undefined ? {} : { userHandle }),
    },
  };
};

/** Asks the device to sign in with a key it holds. */
export const signWithPasskey = (
  options: PasskeyRequestOptions,
  signal: AbortSignal,
): Promise<Ceremony<PasskeySignInRequest>> =>
  ceremony(
    async ({ startAuthentication }) =>
      answerOf(
        await startAuthentication({
          optionsJSON: options as Library.PublicKeyCredentialRequestOptionsJSON,
        }),
      ),
    signal,
  );

type SignalsUnknown = (credential: RemovedPasskey) => Promise<void>;

/**
 * Tells the device's password manager that a key is gone (WebAuthn's signal of an unknown credential), where the browser can.
 * Nothing waits for it: Safari's answer may never come, and a refusal leaves the key listed there, which the person was told.
 */
export const forgetPasskey = ({ rpId, credentialId }: RemovedPasskey): void => {
  const credentials = globalThis.PublicKeyCredential as
    { readonly signalUnknownCredential?: SignalsUnknown } | undefined;
  const say = async (): Promise<void> => {
    await credentials?.signalUnknownCredential?.({ rpId, credentialId });
  };
  say().catch(ignored);
};
