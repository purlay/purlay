/**
 * The letters of a change of address (D-565), each to one mailbox and about no other person: the link to the address asked
 * for; the word to whoever has that address on an account of theirs already; and what the address being left is told, when
 * the change is asked for and when it is done.
 *
 * The address being left reads the new one in part (`partOf`): enough to know one's own by, not enough to write to. Nothing
 * in its letters takes the change back, since whoever reads that mailbox now may be the reason it is left.
 */
import { EMAIL_CHANGE_TTL_MINUTES } from '@purlay/types';
import { composeLetter } from '../../platform/letter';
import type { MailMessage } from '../../platform/mail';

export type LetterLocale = 'en' | 'tr';

const MINUTES = String(EMAIL_CHANGE_TTL_MINUTES);

/** How many of the letters before the `@` are shown: of a short name one, so that it is never shown whole. */
const SHOWN = 2;

/** An address in part: how it begins and its domain. */
export const partOf = (address: string): string => {
  const at = address.lastIndexOf('@');
  return `${address.slice(0, at > SHOWN ? SHOWN : Math.min(1, at - 1))}•••${address.slice(at)}`;
};

const WORDS = {
  en: {
    confirmSubject: 'Confirm your new address for Purlay',
    confirm: `You asked to use this address for your Purlay account. Use the button below in a browser where you are signed in to that account, and confirm the address on the page it opens. It works once, for ${MINUTES} minutes. Until then nothing changes.`,
    confirmButton: 'Confirm the address',
    confirmIgnore:
      'If you did not ask for it, you can ignore this email: only the person who asked, signed in to their account, can confirm the address.',
    takenSubject: 'Your address was asked for on Purlay',
    taken:
      'Somebody signed in to Purlay asked to use this address for their account. It is the address of your account already, so nothing was changed and nothing will be.',
    takenIgnore:
      'If it was you, sign in to that other account of yours. If it was not, there is nothing to do.',
    askedSubject: 'A new address was asked for on your Purlay account',
    asked: (part: string) =>
      `Your Purlay account is asked to use another address: ${part}. Nothing changes until it is confirmed with the link sent there.`,
    askedIgnore:
      'If it was not you, open Settings in Purlay, give the change up under Sessions & account and sign out everywhere. Then choose another password, if you have one, and tell your server’s administrator.',
    doneSubject: 'The address of your Purlay account was changed',
    done: (part: string) =>
      `Your Purlay account now uses another address: ${part}. This one no longer belongs to it, and your other devices were signed out. This is the last email about the account here.`,
    doneIgnore: 'If it was not you, tell your server’s administrator now.',
    server: 'This is about your account on this server:',
  },
  tr: {
    confirmSubject: 'Purlay için yeni adresinizi onaylayın',
    confirm: `Purlay hesabınızda bu adresi kullanmak istediniz. Aşağıdaki düğmeye o hesapta oturumunuzun açık olduğu bir tarayıcıda basın ve açılan sayfada adresi onaylayın. Bağlantı bir kez ve ${MINUTES} dakika boyunca çalışır. O zamana kadar hiçbir şey değişmez.`,
    confirmButton: 'Adresi onayla',
    confirmIgnore:
      'Siz istemediyseniz bu e-postayı görmezden gelebilirsiniz: adresi yalnızca isteyen kişi, kendi hesabında oturumu açıkken onaylayabilir.',
    takenSubject: 'Purlay’de adresiniz istendi',
    taken:
      'Purlay’de oturumu açık olan biri, hesabında bu adresi kullanmak istedi. Bu adres zaten sizin hesabınızın adresi; bu yüzden hiçbir şey değişmedi ve değişmeyecek.',
    takenIgnore:
      'Siz istediyseniz öteki hesabınızla oturum açın. Siz istemediyseniz yapmanız gereken bir şey yok.',
    askedSubject: 'Purlay hesabınız için yeni bir adres istendi',
    asked: (part: string) =>
      `Purlay hesabınızın başka bir adres kullanması istendi: ${part}. O adrese gönderilen bağlantıyla onaylanana kadar hiçbir şey değişmez.`,
    askedIgnore:
      'Siz istemediyseniz Purlay’de Ayarlar’ı açın, Oturumlar ve hesap bölümünde değişiklikten vazgeçin ve her yerde oturumu kapatın. Ardından parolanız varsa yenisini seçin ve sunucunuzun yöneticisine haber verin.',
    doneSubject: 'Purlay hesabınızın adresi değişti',
    done: (part: string) =>
      `Purlay hesabınız artık başka bir adres kullanıyor: ${part}. Bu adres artık hesabınıza ait değil ve diğer cihazlarınızdaki oturumlar kapatıldı. Hesabınızla ilgili bu adrese gelen son e-posta budur.`,
    doneIgnore: 'Siz yapmadıysanız sunucunuzun yöneticisine hemen haber verin.',
    server: 'Bu e-posta şu sunucudaki hesabınızla ilgilidir:',
  },
} as const;

/** To the address asked for: `url` is the page it opens, its token in the fragment. */
export const confirmLetter = (to: string, locale: LetterLocale, url: string): MailMessage => {
  const words = WORDS[locale];
  return composeLetter({
    to,
    subject: words.confirmSubject,
    locale,
    blocks: [
      { kind: 'paragraph', text: words.confirm },
      { kind: 'button', label: words.confirmButton, url },
      { kind: 'note', text: words.confirmIgnore },
    ],
  });
};

/** What a letter that asks for nothing says: what happened, what to do if it was not them, and which server it is about. */
const word = (
  to: string,
  locale: LetterLocale,
  appUrl: string,
  said: { readonly subject: string; readonly text: string; readonly ignore: string },
): MailMessage =>
  composeLetter({
    to,
    subject: said.subject,
    locale,
    blocks: [
      { kind: 'paragraph', text: said.text },
      { kind: 'note', text: said.ignore },
      { kind: 'note', text: WORDS[locale].server, url: appUrl },
    ],
  });

/** To an address that is somebody's already: it was asked for, and nothing came of it. Never who asked. */
export const takenLetter = (to: string, locale: LetterLocale, appUrl: string): MailMessage => {
  const { takenSubject, taken, takenIgnore } = WORDS[locale];
  return word(to, locale, appUrl, { subject: takenSubject, text: taken, ignore: takenIgnore });
};

/** To the address the account has, as another is asked for. */
export const askedLetter = (
  to: string,
  locale: LetterLocale,
  asked: string,
  appUrl: string,
): MailMessage => {
  const words = WORDS[locale];
  return word(to, locale, appUrl, {
    subject: words.askedSubject,
    text: words.asked(partOf(asked)),
    ignore: words.askedIgnore,
  });
};

/** To the address the account had, once it has another. */
export const changedAddressLetter = (
  to: string,
  locale: LetterLocale,
  now: string,
  appUrl: string,
): MailMessage => {
  const words = WORDS[locale];
  return word(to, locale, appUrl, {
    subject: words.doneSubject,
    text: words.done(partOf(now)),
    ignore: words.doneIgnore,
  });
};
