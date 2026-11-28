/**
 * The messages a password reset sends (D-363): the link to choose a new password, and — once one is
 * chosen — the word that it was changed, with what to do if it was not its owner. In the language the
 * person asked in (D-41), as a letter (`composeLetter`): a short note and one button.
 */
import { PASSWORD_RESET_TTL_MINUTES, type PasswordResetRequest } from '@purlay/types';
import { composeLetter } from '../../platform/letter';
import type { MailMessage } from '../../platform/mail';

export type ResetLocale = PasswordResetRequest['locale'];

const MINUTES = String(PASSWORD_RESET_TTL_MINUTES);

const WORDS = {
  en: {
    linkSubject: 'Choose a new password for Purlay',
    link: `Use the button below to choose a new password for Purlay. It works once, for ${MINUTES} minutes, and signs you out everywhere.`,
    linkButton: 'Choose a new password',
    linkIgnore:
      'If you did not ask for it, you can ignore this email: your password stays as it is, and nobody can use the link without this mailbox.',
    changedSubject: 'Your Purlay password was changed',
    changed:
      'The password of your Purlay account was just changed with a link sent to this address, and every device was signed out.',
    changedButton: 'Sign in to Purlay',
    changedIgnore:
      'If it was not you, ask your server’s administrator to reset the password on the server and sign in again as soon as you can.',
  },
  tr: {
    linkSubject: 'Purlay için yeni parola seçin',
    link: `Purlay için yeni bir parola seçmek üzere aşağıdaki düğmeye basın. Bağlantı bir kez ve ${MINUTES} dakika boyunca çalışır, her yerdeki oturumlarınızı kapatır.`,
    linkButton: 'Yeni parola seç',
    linkIgnore:
      'Siz istemediyseniz bu e-postayı görmezden gelebilirsiniz: parolanız olduğu gibi kalır ve bu posta kutusu olmadan bağlantıyı kimse kullanamaz.',
    changedSubject: 'Purlay parolanız değiştirildi',
    changed:
      'Purlay hesabınızın parolası bu adrese gönderilen bir bağlantıyla az önce değiştirildi ve tüm cihazlardaki oturumlar kapatıldı.',
    changedButton: 'Purlay’da oturum aç',
    changedIgnore:
      'Siz yapmadıysanız sunucunuzun yöneticisinden parolayı sunucuda sıfırlamasını isteyin ve en kısa sürede yeniden oturum açın.',
  },
} as const;

/** The reset link: `url` is the page it opens, its token in the fragment (D-363 §3). */
export const resetLetter = (to: string, locale: ResetLocale, url: string): MailMessage => {
  const words = WORDS[locale];
  return composeLetter({
    to,
    subject: words.linkSubject,
    locale,
    blocks: [
      { kind: 'paragraph', text: words.link },
      { kind: 'button', label: words.linkButton, url },
      { kind: 'note', text: words.linkIgnore },
    ],
  });
};

/** The word after a reset: the password was changed, every device was signed out. */
export const changedLetter = (to: string, locale: ResetLocale, appUrl: string): MailMessage => {
  const words = WORDS[locale];
  return composeLetter({
    to,
    subject: words.changedSubject,
    locale,
    blocks: [
      { kind: 'paragraph', text: words.changed },
      { kind: 'button', label: words.changedButton, url: appUrl },
      { kind: 'note', text: words.changedIgnore },
    ],
  });
};
