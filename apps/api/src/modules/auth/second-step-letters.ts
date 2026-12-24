/**
 * The word that an account's two-step verification changed (D-504): turned on, turned off, or given new backup codes, by
 * the person or by an administrator of the server. In the person's language, as a letter (`composeLetter`): what
 * happened, one button, and what to do if it was not them. Never a code, a key or an address in it.
 */
import { composeLetter } from '../../platform/letter';
import type { MailMessage } from '../../platform/mail';
import type { SignInLocale } from './sign-in-letters';

/** What became of an account's two-step verification. */
export type SecondStepChange = 'on' | 'off' | 'off-by-administrator' | 'new-codes';

interface Words {
  readonly subject: string;
  readonly text: string;
  readonly ignore: string;
}

const NOT_YOU = {
  en: 'If it was not you, choose another password now and tell your server’s administrator.',
  tr: 'Siz yapmadıysanız hemen başka bir parola seçin ve sunucunuzun yöneticisine haber verin.',
} as const;

const OFF_SUBJECT = {
  en: 'Two-step verification is off for Purlay',
  tr: 'Purlay’da iki adımlı doğrulama kapatıldı',
} as const;

const WORDS: Readonly<Record<SignInLocale, Readonly<Record<SecondStepChange, Words>>>> = {
  en: {
    on: {
      subject: 'Two-step verification is on for Purlay',
      text: 'Two-step verification was just turned on for your Purlay account. From now on, signing in with your password or with a link sent to this address also asks for a code from your authenticator app, or one of your backup codes. Keep the backup codes somewhere safe.',
      ignore: NOT_YOU.en,
    },
    off: {
      subject: OFF_SUBJECT.en,
      text: 'Two-step verification was just turned off for your Purlay account, from a device signed in to it. Signing in no longer asks for a code, and your backup codes no longer work.',
      ignore: NOT_YOU.en,
    },
    'off-by-administrator': {
      subject: OFF_SUBJECT.en,
      text: 'An administrator of your server just turned off two-step verification for your Purlay account. Signing in no longer asks for a code, and your backup codes no longer work. You can turn it on again in Settings, under Account.',
      ignore: 'If you did not ask for it, tell your server’s administrator.',
    },
    'new-codes': {
      subject: 'Your Purlay backup codes were replaced',
      text: 'New backup codes were just made for your Purlay account, from a device signed in to it. The old ones no longer work.',
      ignore: NOT_YOU.en,
    },
  },
  tr: {
    on: {
      subject: 'Purlay’da iki adımlı doğrulama açıldı',
      text: 'Purlay hesabınızda iki adımlı doğrulama az önce açıldı. Bundan sonra parolanızla ya da bu adrese gönderilen bir bağlantıyla oturum açarken kimlik doğrulama uygulamanızdaki kod veya yedek kodlarınızdan biri de istenir. Yedek kodlarınızı güvenli bir yerde saklayın.',
      ignore: NOT_YOU.tr,
    },
    off: {
      subject: OFF_SUBJECT.tr,
      text: 'Purlay hesabınızda iki adımlı doğrulama, hesabınızda oturumu açık olan bir cihazdan az önce kapatıldı. Oturum açarken artık kod istenmez ve yedek kodlarınız çalışmaz.',
      ignore: NOT_YOU.tr,
    },
    'off-by-administrator': {
      subject: OFF_SUBJECT.tr,
      text: 'Sunucunuzun bir yöneticisi Purlay hesabınızdaki iki adımlı doğrulamayı az önce kapattı. Oturum açarken artık kod istenmez ve yedek kodlarınız çalışmaz. Ayarlar’daki Hesap bölümünden yeniden açabilirsiniz.',
      ignore: 'Siz istemediyseniz sunucunuzun yöneticisine haber verin.',
    },
    'new-codes': {
      subject: 'Purlay yedek kodlarınız yenilendi',
      text: 'Purlay hesabınız için, hesabınızda oturumu açık olan bir cihazdan az önce yeni yedek kodlar oluşturuldu. Eskileri artık çalışmaz.',
      ignore: NOT_YOU.tr,
    },
  },
};

const BUTTON: Readonly<Record<SignInLocale, string>> = { en: 'Open Purlay', tr: 'Purlay’ı aç' };

export const secondStepLetter = (
  to: string,
  locale: SignInLocale,
  change: SecondStepChange,
  appUrl: string,
): MailMessage => {
  const { subject, text, ignore } = WORDS[locale][change];
  return composeLetter({
    to,
    subject,
    locale,
    blocks: [
      { kind: 'paragraph', text },
      { kind: 'button', label: BUTTON[locale], url: appUrl },
      { kind: 'note', text: ignore },
    ],
  });
};
