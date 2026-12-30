/**
 * The words that name the application which asked (#1735). A platform this page knows is named from the
 * table below; one that said nothing, or something else, gets sentences of its own that call it "the
 * Purlay app" — never a guess, and never a word from the address. Sentences, not a name put into the
 * gap: "the Purlay app" begins some of them and not others, and Turkish already says *uygulama* after
 * the name.
 */
import type { NativeSignInPlatform } from '@purlay/types';
import type { Translate } from '../../i18n/types';

const APP_NAMES: Readonly<Record<NativeSignInPlatform, string>> = {
  macos: 'Purlay for Mac',
  ios: 'Purlay for iOS',
  windows: 'Purlay for Windows',
};

/** The sentences that name the application and nothing else. */
type NamingKey =
  | 'signIn.native'
  | 'native.title'
  | 'native.again.body'
  | 'native.authorize'
  | 'native.failed'
  | 'native.done.title'
  | 'native.done.again';

/** Whom the application will be signed in as, and on which server. */
interface SignedIn {
  readonly name: string;
  readonly email: string;
  readonly host: string;
}

export const nativeWords = (
  t: Translate,
  platform: NativeSignInPlatform | undefined,
): {
  readonly say: (key: NamingKey) => string;
  readonly body: (who: SignedIn) => string;
} => {
  const app = platform === undefined ? null : APP_NAMES[platform];
  return {
    say: (key) => (app === null ? t(`${key}.unnamed`) : t(key, { app })),
    body: (who) =>
      app === null ? t('native.body.unnamed', who) : t('native.body', { app, ...who }),
  };
};
