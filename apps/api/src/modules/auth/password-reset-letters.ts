/**
 * The messages about an account's password: the link to choose a new one and — once one is chosen — the word that
 * it was changed (D-363), the letter that proves the mailbox before a first one (D-540), and the word that an account
 * which had none was given its first (D-481). Each says what to do
 * if it was not its owner. In the language the person asked in (D-41), as a letter (`composeLetter`): a short
 * note and one button.
 */
import {
  FIRST_PASSWORD_SIGN_IN_MINUTES,
  PASSWORD_RESET_TTL_MINUTES,
  type PasswordResetRequest,
} from '@purlay/types';
import { composeLetter } from '../../platform/letter';
import type { MailMessage } from '../../platform/mail';

export type ResetLocale = PasswordResetRequest['locale'];

const MINUTES = String(PASSWORD_RESET_TTL_MINUTES);
const SIGN_IN_MINUTES = String(FIRST_PASSWORD_SIGN_IN_MINUTES);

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
      'If it was not you, choose another one with “Forgot your password?” on the sign-in screen, and tell your server’s administrator.',
    proofSubject: 'Set a password for Purlay',
    proof: `You asked to set a password for your Purlay account. Use the button below on a device where you are signed in to Purlay. It works once, for ${MINUTES} minutes. You must have signed in less than ${SIGN_IN_MINUTES} minutes before you set the password: if it was longer ago, sign out and in again first.`,
    proofButton: 'Set a password',
    proofIgnore:
      'If you did not ask for it, you can ignore this email: nothing changes in your account.',
    firstSubject: 'A password was set for your Purlay account',
    first:
      'Your Purlay account had no password, and one was just set from a device signed in to it. Every other device was signed out. From now on the password signs in to the account too.',
    firstButton: 'It was not me: choose another password',
    firstIgnore:
      'If you set it yourself, there is nothing to do. If you did not, use the button above: choosing another password signs every device out, the one that set it too. Then tell your server’s administrator.',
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
    changedButton: 'Purlay’de oturum aç',
    changedIgnore:
      'Siz yapmadıysanız oturum açma ekranındaki “Parolanızı mı unuttunuz?” ile başka bir parola seçin ve sunucunuzun yöneticisine haber verin.',
    proofSubject: 'Purlay için parola belirleyin',
    proof: `Purlay hesabınıza parola belirlemek istediniz. Aşağıdaki düğmeyi, Purlay’de oturumunuzun açık olduğu bir cihazda kullanın. Bağlantı bir kez ve ${MINUTES} dakika boyunca çalışır. Parolayı belirlerken en fazla ${SIGN_IN_MINUTES} dakika önce oturum açmış olmalısınız: daha eskiyse önce oturumu kapatıp yeniden açın.`,
    proofButton: 'Parola belirle',
    proofIgnore:
      'Siz istemediyseniz bu e-postayı görmezden gelebilirsiniz: hesabınızda hiçbir şey değişmez.',
    firstSubject: 'Purlay hesabınıza bir parola belirlendi',
    first:
      'Purlay hesabınızın parolası yoktu; hesabınızda oturumu açık olan bir cihazdan az önce bir parola belirlendi. Diğer tüm cihazlardaki oturumlar kapatıldı. Bundan sonra hesabınızda bu parolayla da oturum açılır.',
    firstButton: 'Ben yapmadım: başka bir parola seç',
    firstIgnore:
      'Parolayı siz belirlediyseniz yapmanız gereken bir şey yok. Siz belirlemediyseniz yukarıdaki düğmeyi kullanın: başka bir parola seçmek, onu belirleyen dahil tüm cihazlardaki oturumları kapatır. Sonra sunucunuzun yöneticisine haber verin.',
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

/** The letter before a first password (D-540): `url` is the page it opens, its token in the fragment. */
export const mailboxProofLetter = (to: string, locale: ResetLocale, url: string): MailMessage => {
  const words = WORDS[locale];
  return composeLetter({
    to,
    subject: words.proofSubject,
    locale,
    blocks: [
      { kind: 'paragraph', text: words.proof },
      { kind: 'button', label: words.proofButton, url },
      { kind: 'note', text: words.proofIgnore },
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

/** The word after a first password (D-481): it was set, every other device was signed out, and how to undo it. */
export const firstPasswordLetter = (
  to: string,
  locale: ResetLocale,
  appUrl: string,
): MailMessage => {
  const words = WORDS[locale];
  return composeLetter({
    to,
    subject: words.firstSubject,
    locale,
    blocks: [
      { kind: 'paragraph', text: words.first },
      { kind: 'button', label: words.firstButton, url: `${appUrl}/sign-in/reset` },
      { kind: 'note', text: words.firstIgnore },
    ],
  });
};
