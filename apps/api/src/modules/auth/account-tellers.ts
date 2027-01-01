/**
 * The letters that tell a person what changed about how they sign in, or what an administrator decided about their
 * account: one way of sending them all, to an address that was proven.
 */
import type { Executor } from '@purlay/db';
import type { Logger } from '../../platform/logging';
import type { MailMessage, Outbox } from '../../platform/mail';
import { accountNewsLetter, type AccountNews } from './account-letters';
import { identityRemovedLetter } from './identity-letters';
import { passkeyLetter, type PasskeyChange } from './passkey-letters';
import { secondStepLetter, type SecondStepChange } from './second-step-letters';
import type { SignInLocale } from './sign-in-letters';
import type { RemovableProvider } from './ways-in';

/** The recipient's account as a letter is about to be made. */
interface AccountNow {
  readonly admission_state: string;
  readonly is_server_admin: boolean;
  readonly suspended_at: Date | null;
}

export interface AccountTellers {
  /** `letter` to the person, once what it says is committed; `told` names it for the outbox and the log. */
  readonly write: (
    userId: string,
    letter: (to: string, locale: SignInLocale, account: AccountNow) => MailMessage | undefined,
    told?: { readonly purpose: string; readonly failed: string },
  ) => Promise<void>;
  /** A change of the second step. */
  readonly tell: (userId: string, change: SecondStepChange) => Promise<void>;
  /** A passkey added to the account or removed from it (D-566). */
  readonly tellPasskey: (userId: string, change: PasskeyChange) => Promise<void>;
  /** A provider the person removed (D-507). */
  readonly tellRemoved: (userId: string, provider: RemovableProvider) => Promise<void>;
  /** What an administrator decided about the account (D-560), or made for it (D-567). */
  readonly tellDecision: (userId: string, news: AccountNews) => Promise<void>;
}

export const accountTellers = (deps: {
  readonly database: Executor;
  readonly log: Pick<Logger, 'error'>;
  readonly mailer: Outbox | undefined;
  readonly baseUrl: string;
}): AccountTellers => {
  const { database, log, mailer } = deps;

  /**
   * Tells the person by a letter what changed about their sign-in, once that is committed: in their language, to an
   * address that was proven, and nothing where the server sends no mail. Never thrown: the change is made. `letter`
   * sees the account as it is just before sending, and may find that there is nothing to say any more.
   */
  const write = async (
    userId: string,
    letter: (to: string, locale: SignInLocale, account: AccountNow) => MailMessage | undefined,
    told = {
      purpose: 'second-step',
      failed: 'a change of how a person signs in could not be told by mail',
    },
  ): Promise<void> => {
    if (mailer === undefined) return;
    try {
      const person = await database
        .selectFrom('users')
        .select(['email', 'locale', 'admission_state', 'is_server_admin', 'suspended_at'])
        .where('id', '=', userId)
        .where('email_verified', '=', true)
        .where('deleted_at', 'is', null)
        .executeTakeFirst();
      if (person === undefined) return;
      const message = letter(person.email, person.locale === 'tr' ? 'tr' : 'en', person);
      if (message !== undefined) mailer.post(message, told.purpose);
    } catch (error) {
      log.error(told.failed, { err: error });
    }
  };

  const tell: AccountTellers['tell'] = async (userId, change) => {
    await write(userId, (to, locale) => secondStepLetter(to, locale, change, deps.baseUrl));
  };

  const tellPasskey: AccountTellers['tellPasskey'] = async (userId, change) => {
    await write(userId, (to, locale) => passkeyLetter(to, locale, change, deps.baseUrl), {
      purpose: 'passkey',
      failed: 'a change of an account’s passkeys could not be told by mail',
    });
  };

  const tellRemoved: AccountTellers['tellRemoved'] = async (userId, provider) => {
    await write(userId, (to, locale) => identityRemovedLetter(to, locale, provider, deps.baseUrl));
  };

  /**
   * Read just before the letter is made: a denial and an approval committed one after the other must not arrive the other
   * way round, and a suspended person could not open what a letter offers (D-560).
   */
  const tellDecision: AccountTellers['tellDecision'] = async (userId, news) => {
    await write(
      userId,
      (to, locale, account) => accountNewsLetter(to, locale, news, account, deps.baseUrl),
      {
        purpose: 'account-decision',
        failed: 'an administrator’s decision could not be told by mail',
      },
    );
  };

  return { write, tell, tellPasskey, tellRemoved, tellDecision };
};
