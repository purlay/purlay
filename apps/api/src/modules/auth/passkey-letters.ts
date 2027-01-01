/**
 * The word to a person that a passkey was added to their account (D-566), in their language, as a letter (`composeLetter`).
 * Sent after the addition is committed: a server that sends no mail sends none, and nothing here fails the addition.
 */
import type { Executor } from '@purlay/db';
import { composeLetter } from '../../platform/letter';
import type { Logger } from '../../platform/logging';
import type { MailMessage, Outbox } from '../../platform/mail';
import type { SignInLocale } from './sign-in-letters';

const WORDS = {
  en: {
    subject: 'A passkey was added to your Purlay account',
    added:
      'A passkey was just added to your Purlay account, from a device signed in to it. It signs in to your account without asking for a code.',
    ignore:
      'If it was not you, remove it in Settings, under Sessions & account, and tell your server’s administrator now.',
    button: 'Open Purlay',
  },
  tr: {
    subject: 'Purlay hesabınıza bir geçiş anahtarı eklendi',
    added:
      'Oturumu açık olan bir cihazdan az önce Purlay hesabınıza bir geçiş anahtarı eklendi. Bu anahtarla hesabınıza kod istenmeden giriş yapılabilir.',
    ignore:
      'Siz yapmadıysanız Ayarlar’daki Oturumlar ve hesap bölümünden anahtarı kaldırın ve sunucunuzun yöneticisine hemen haber verin.',
    button: 'Purlay’i aç',
  },
} as const;

export const passkeyAddedLetter = (
  to: string,
  locale: SignInLocale,
  appUrl: string,
): MailMessage => {
  const words = WORDS[locale];
  return composeLetter({
    to,
    subject: words.subject,
    locale,
    blocks: [
      { kind: 'paragraph', text: words.added },
      { kind: 'button', label: words.button, url: appUrl },
      { kind: 'note', text: words.ignore },
    ],
  });
};

export interface PasskeyTelling {
  readonly database: Executor;
  readonly log: Logger;
  readonly appUrl: string;
  /** Absent where the server sends no mail. */
  readonly outbox: Outbox | undefined;
}

export const tellPasskeyAdded = async (
  { database, log, appUrl, outbox }: PasskeyTelling,
  userId: string,
): Promise<void> => {
  if (outbox === undefined) return;
  try {
    const person = await database
      .selectFrom('users')
      .select(['email', 'locale'])
      .where('id', '=', userId)
      .where('deleted_at', 'is', null)
      .executeTakeFirst();
    if (person === undefined) return;
    const locale = person.locale === 'tr' ? 'tr' : 'en';
    outbox.post(passkeyAddedLetter(person.email, locale, appUrl), 'passkey');
  } catch (error) {
    log.error('a passkey added to an account could not be told by mail', { err: error });
  }
};
