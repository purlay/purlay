/**
 * A stand-in for the browser's passkey prompt: `navigator.credentials`, `PublicKeyCredential` and its signal, which happy-dom has
 * none of. A ceremony stays open until the test answers or refuses it, and an `AbortSignal` closes it as a browser would, which
 * Playwright's virtual authenticator does not (`docs/spikes/webauthn.md`). The browser library itself runs.
 */
interface Prompt {
  readonly answer: () => void;
  /** Refused as a browser refuses: by the name of what it throws. */
  readonly refuse: (name: string) => void;
  aborted: boolean;
}

export interface PasskeyDevice {
  /** The challenge of each ceremony begun, in order, as the text it came as. */
  readonly asked: string[];
  /** The ceremony that was begun last. */
  readonly prompt: () => Prompt;
  /** How long each ceremony was given. */
  readonly timeouts: (number | undefined)[];
  /** The credential ids the page said are gone. */
  readonly gone: { rpId: string; credentialId: string }[];
  readonly remove: () => void;
}

const bytes = (text: string): ArrayBufferLike => new TextEncoder().encode(text).buffer;

const credential = (): unknown => ({
  id: 'Y3JlZC0x',
  rawId: bytes('cred-1'),
  type: 'public-key',
  authenticatorAttachment: 'platform',
  getClientExtensionResults: () => ({}),
  response: {
    clientDataJSON: bytes('client-data'),
    attestationObject: bytes('attestation'),
    authenticatorData: bytes('authenticator-data'),
    signature: bytes('signature'),
    userHandle: null,
    getTransports: () => ['internal'],
  },
});

interface Asked {
  readonly publicKey?: { readonly challenge: BufferSource; readonly timeout?: number };
  readonly signal?: AbortSignal;
}

/** `signal` is what `signalUnknownCredential` answers with: kept open for ever unless a test says. */
export const aPasskeyDevice = (
  signal: () => Promise<void> = () => new Promise<void>(() => undefined),
): PasskeyDevice => {
  const asked: string[] = [];
  const timeouts: (number | undefined)[] = [];
  const prompts: Prompt[] = [];
  const gone: { rpId: string; credentialId: string }[] = [];

  const ceremony = ({ publicKey, signal: aborting }: Asked): Promise<unknown> =>
    new Promise((resolve, reject) => {
      timeouts.push(publicKey?.timeout);
      asked.push(
        publicKey === undefined
          ? ''
          : Buffer.from(publicKey.challenge as ArrayBuffer).toString('base64url'),
      );
      const refuse = (name: string): void => {
        const error = new Error(name);
        error.name = name;
        reject(error);
      };
      const prompt: Prompt = {
        answer: () => {
          resolve(credential());
        },
        refuse,
        aborted: false,
      };
      aborting?.addEventListener('abort', () => {
        prompt.aborted = true;
        refuse('AbortError');
      });
      prompts.push(prompt);
    });

  const before = {
    credentials: Object.getOwnPropertyDescriptor(navigator, 'credentials'),
    publicKeyCredential: Object.getOwnPropertyDescriptor(globalThis, 'PublicKeyCredential'),
  };
  Object.defineProperty(navigator, 'credentials', {
    configurable: true,
    value: { create: ceremony, get: ceremony },
  });
  const StandIn = Object.assign((): undefined => undefined, {
    signalUnknownCredential: async (said: {
      rpId: string;
      credentialId: string;
    }): Promise<void> => {
      gone.push(said);
      await signal();
    },
  });
  Object.defineProperty(globalThis, 'PublicKeyCredential', {
    configurable: true,
    writable: true,
    value: StandIn,
  });

  const restore = (target: object, name: string, held: PropertyDescriptor | undefined): void => {
    if (held === undefined) Reflect.deleteProperty(target, name);
    else Object.defineProperty(target, name, held);
  };

  return {
    asked,
    timeouts,
    gone,
    prompt: (): Prompt => {
      const last = prompts.at(-1);
      if (last === undefined) throw new Error('the device was not asked');
      return last;
    },
    remove: (): void => {
      restore(navigator, 'credentials', before.credentials);
      restore(globalThis, 'PublicKeyCredential', before.publicKeyCredential);
    },
  };
};
