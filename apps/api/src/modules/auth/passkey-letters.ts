/**
 * The words to a person that a passkey was added to their account or removed from it (D-566), in their language, as letters
 * (`composeLetter`). Written here, and sent as every word about how a person signs in is (`account-tellers.ts`).
 */
import { composeLetter } from '../../platform/letter';
import type { MailMessage } from '../../platform/mail';
import type { SignInLocale } from './sign-in-letters';

export type PasskeyChange = 'added' | 'removed';

interface Words {
  readonly subject: string;
  readonly text: string;
  readonly ignore: string;
}

const WORDS: Readonly<
  Record<SignInLocale, Readonly<Record<PasskeyChange, Words> & { button: string }>>
> = {
  en: {
    added: {
      subject: 'A passkey was added to your Purlay account',
      text: 'A passkey was just added to your Purlay account, from a device signed in to it. It signs in to your account without asking for a code.',
      ignore:
        'If it was not you, remove it in Settings, under Sessions & account, and tell your server’s administrator now.',
    },
    removed: {
      subject: 'A passkey was removed from your Purlay account',
      text: 'A passkey was just removed from your Purlay account and no longer signs in to it. Your other devices were signed out.',
      ignore:
        'If it was not you, change how you sign in under Sessions & account in Settings, and tell your server’s administrator now.',
    },
    button: 'Open Purlay',
  },
  tr: {
    added: {
      subject: 'Purlay hesabınıza bir geçiş anahtarı eklendi',
      text: 'Oturumu açık olan bir cihazdan az önce Purlay hesabınıza bir geçiş anahtarı eklendi. Bu anahtarla hesabınıza kod istenmeden giriş yapılabilir.',
      ignore:
        'Siz yapmadıysanız Ayarlar’daki Oturumlar ve hesap bölümünden anahtarı kaldırın ve sunucunuzun yöneticisine hemen haber verin.',
    },
    removed: {
      subject: 'Purlay hesabınızdan bir geçiş anahtarı kaldırıldı',
      text: 'Az önce Purlay hesabınızdan bir geçiş anahtarı kaldırıldı; bu anahtarla artık hesabınıza giriş yapılamaz. Diğer cihazlarınızdaki oturumlar kapatıldı.',
      ignore:
        'Siz yapmadıysanız Ayarlar’daki Oturumlar ve hesap bölümünden giriş yöntemlerinizi değiştirin ve sunucunuzun yöneticisine hemen haber verin.',
    },
    button: 'Purlay’i aç',
  },
};

export const passkeyLetter = (
  to: string,
  locale: SignInLocale,
  change: PasskeyChange,
  appUrl: string,
): MailMessage => {
  const { subject, text, ignore } = WORDS[locale][change];
  return composeLetter({
    to,
    subject,
    locale,
    blocks: [
      { kind: 'paragraph', text },
      { kind: 'button', label: WORDS[locale].button, url: appUrl },
      { kind: 'note', text: ignore },
    ],
  });
};
