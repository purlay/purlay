/**
 * "Sign in with a passkey" (#2517, D-566): one press asks the server for a challenge, the device for its answer and the server
 * whether it stands, and the card goes on as after a password. No address is typed and no code is asked for.
 *
 * - The browser library is read as the button is drawn, so that at a press one request alone stands between it and the
 *   browser's prompt: some browsers want the prompt close behind the press.
 * - A challenge is asked for at every press, since an answer spends it.
 * - A prompt that was closed is no mistake and is said quietly. A refusal is one sentence whatever its reason, as the server's is.
 *   Past the limit the button is held until the wait is over.
 * - A card that is left closes the prompt.
 * - It takes the card from the press to its end (`one-way.tsx`), so that no other way of signing in goes with it.
 * - With no connection nothing is asked and nothing of its own is said: the card's one sentence is there already, as for a
 *   password.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { PASSKEY_REFUSED } from '@purlay/types';
import { Icon } from '../../components/icon';
import { useApi } from '../../data/api-provider';
import { isLibraryFailure } from '../../data/errors';
import { keys } from '../../data/keys';
import { preparePasskeys, signWithPasskey, type PasskeyRefusal } from '../../data/webauthn';
import { useI18n } from '../../i18n/i18n-provider';
import type { PlainKey } from '../../i18n/types';
import { announce } from '../../ui/announcer';
import { Button } from '../../ui/button';
import { AnswerLine } from './answer-line';
import { takenToSend, useWay } from './one-way';
import { useWait } from './use-wait';
import { waitedFor } from './wait-words';

interface Said {
  readonly key: PlainKey;
  readonly tone: 'refused' | 'quiet';
}

const UNREACHABLE: Said = { key: 'signIn.password.unreachable', tone: 'refused' };
const FAILED: Said = { key: 'signIn.password.failed', tone: 'refused' };

/** What is said where the device gave no answer. A sign-in's prompt cannot say `held`: that is an addition's. */
const NOT_ANSWERED: Readonly<Record<PasskeyRefusal, Said>> = {
  cancelled: { key: 'signIn.passkey.cancelled', tone: 'quiet' },
  unloaded: UNREACHABLE,
  held: FAILED,
  failed: FAILED,
};

export interface PasskeyButtonProps {
  /** Reads who a sign-in just made here belongs to, and answers whether it could. */
  readonly identify: () => Promise<boolean>;
  /** With the button it was made with. */
  readonly onSignedIn: (pressed: HTMLElement | null) => void;
  /** Moves focus to the sentence that says there is no connection. */
  readonly onOffline: () => void;
}

export const PasskeyButton = ({
  identify,
  onSignedIn,
  onOffline,
}: PasskeyButtonProps): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const answerId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const way = useWay();
  const [said, setSaid] = useState<Said | null>(null);
  const wait = useWait();
  const leaving = useRef<AbortController | null>(null);
  useEffect(() => {
    preparePasskeys();
    return (): void => {
      leaving.current?.abort();
    };
  }, []);

  const stop = (what: Said | null): void => {
    way.free();
    setBusy(false);
    setSaid(what);
    if (what !== null) announce(what.tone === 'quiet' ? 'polite' : 'assertive', t(what.key));
  };

  const refused = (caught: unknown): void => {
    if (!isLibraryFailure(caught)) {
      stop(FAILED);
      return;
    }
    if (caught.status === 429) {
      stop(null);
      const { key, count } = wait.start(waitedFor(caught), caught.retryAfter);
      announce('polite', t(key, { count }));
      return;
    }
    // The server takes no passkeys since this card asked how to sign in: asked again, it draws no button.
    if (caught.status === 404) void client.invalidateQueries({ queryKey: keys.authMethods });
    if (caught.code === PASSKEY_REFUSED) stop({ key: 'signIn.passkey.refused', tone: 'refused' });
    else stop(caught.code === 'NETWORK' ? UNREACHABLE : FAILED);
  };

  const signIn = async (): Promise<void> => {
    announce('assertive', '');
    setSaid(null);
    // Known before asking: no request that cannot leave.
    if (!takenToSend(way, onOffline)) return;
    setBusy(true);
    const giving = new AbortController();
    leaving.current = giving;
    try {
      const signed = await signWithPasskey(await api.askPasskeySignIn(), giving.signal);
      // The card was left: nothing of it is there to say anything to.
      if (giving.signal.aborted) return;
      if ('refused' in signed) {
        stop(NOT_ANSWERED[signed.refused]);
        return;
      }
      announce('polite', t('signIn.password.busy'));
      await api.signInWithPasskey(signed.response);
      // Still busy once the person is known: the card is on its way out, and the button is not pressed twice.
      if (await identify()) {
        onSignedIn(button.current);
        return;
      }
      announce('polite', '');
      stop(FAILED);
    } catch (caught) {
      announce('polite', '');
      refused(caught);
    }
  };

  const words =
    wait.told === null
      ? said === null
        ? null
        : t(said.key)
      : t(wait.told.key, { count: wait.told.count });

  return (
    // One item of the ways in, so that the line it keeps nothing for adds no gap.
    <div className="flex flex-col">
      <Button
        ref={button}
        data-door="control"
        busy={busy}
        waiting={wait.told !== null || way.held}
        className="w-full gap-2"
        {...(words === null ? {} : { 'aria-describedby': answerId })}
        onClick={() => {
          void signIn();
        }}
      >
        <Icon name="lock" />
        {t('signIn.passkey')}
      </Button>
      <AnswerLine
        id={answerId}
        reserved={false}
        tone={wait.told === null ? (said?.tone ?? 'quiet') : 'wait'}
        words={words}
      />
    </div>
  );
};
