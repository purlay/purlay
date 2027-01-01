/**
 * The word to a person that a passkey was added to their account (D-566), in their language, as a letter (`composeLetter`).
 * Written here, and sent as every word about how a person signs in is (`account-tellers.ts`).
 */
import { composeLetter } from '../../platform/letter';
import type { MailMessage } from '../../platform/mail';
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
