/**
 * The letters of an administrator's link to choose a password (D-503): the link, and the word that a password was chosen
 * with it, each for an account there is and for a new one. The first in the language the administrator chose, the second in
 * the person's own; a new person's are both in the administrator's choice, since nobody has said theirs.
 */
import { PASSWORD_LINK_TTL_HOURS, type ServerPasswordLinkRequest } from '@purlay/types';
import { composeLetter } from '../../platform/letter';
import type { MailMessage } from '../../platform/mail';

type Locale = ServerPasswordLinkRequest['locale'];

const HOURS = String(PASSWORD_LINK_TTL_HOURS);

const WORDS = {
  en: {
    linkSubject: 'Choose a password for Purlay',
    link: `An administrator of your Purlay server sent you this link to choose a password for your account. It works once, for ${HOURS} hours, and signs you out everywhere. The administrator does not see the password.`,
    linkButton: 'Choose a password',
    personSubject: 'Your account on Purlay',
    person: `An administrator of a Purlay server made this link for you. Choose a password with it and your account on the server is made. It works once, for ${HOURS} hours. The administrator does not see the password.`,
    personIgnore:
      'Until you use it there is no account. If you did not expect this email, you can ignore it.',
    madeSubject: 'Your Purlay account was made',
    made: 'Your account on the Purlay server was just made, and a password chosen for it, with the link that an administrator sent to this address.',
    linkIgnore:
      'Until you use it nothing changes: how you sign in now goes on working. If you did not expect this email, ask your server’s administrator before you use the link.',
    chosenSubject: 'A password was chosen for your Purlay account',
    chosen:
      'A password was just chosen for your Purlay account with a link that an administrator of your server made. Every device was signed out.',
    chosenButton: 'It was not me: choose another password',
    chosenIgnore:
      'If it was you, there is nothing to do. If it was not, use the button above, which signs every device out again, and tell your server’s administrator.',
  },
  tr: {
    linkSubject: 'Purlay için parola seçin',
    link: `Purlay sunucunuzun bir yöneticisi, hesabınıza parola seçmeniz için size bu bağlantıyı gönderdi. Bağlantı bir kez ve ${HOURS} saat boyunca çalışır, her yerdeki oturumlarınızı kapatır. Yönetici parolayı görmez.`,
    linkButton: 'Parola seç',
    personSubject: 'Purlay hesabınız',
    person: `Bir Purlay sunucusunun yöneticisi bu bağlantıyı sizin için oluşturdu. Bağlantıyla bir parola seçtiğinizde sunucudaki hesabınız açılır. Bağlantı bir kez ve ${HOURS} saat boyunca çalışır. Yönetici parolayı görmez.`,
    personIgnore:
      'Kullanana kadar bir hesap açılmaz. Bu e-postayı beklemiyorduysanız yok sayabilirsiniz.',
    madeSubject: 'Purlay hesabınız açıldı',
    made: 'Bir yöneticinin bu adrese gönderdiği bağlantıyla Purlay sunucusundaki hesabınız az önce açıldı ve bir parola seçildi.',
    linkIgnore:
      'Kullanana kadar hiçbir şey değişmez: şu an nasıl oturum açıyorsanız öyle açmaya devam edersiniz. Bu e-postayı beklemiyorduysanız bağlantıyı kullanmadan önce sunucunuzun yöneticisine sorun.',
    chosenSubject: 'Purlay hesabınız için bir parola seçildi',
    chosen:
      'Sunucunuzun bir yöneticisinin oluşturduğu bağlantıyla Purlay hesabınız için az önce bir parola seçildi. Tüm cihazlardaki oturumlar kapatıldı.',
    chosenButton: 'Ben yapmadım: başka bir parola seç',
    chosenIgnore:
      'Siz yaptıysanız yapmanız gereken bir şey yok. Siz yapmadıysanız yukarıdaki düğmeyi kullanın; tüm cihazlardaki oturumlar yeniden kapatılır. Sonra sunucunuzun yöneticisine haber verin.',
  },
} as const;

/** The link itself: `url` is the page it opens, its token in the fragment. */
export const passwordLinkLetter = (to: string, locale: Locale, url: string): MailMessage => {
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

/** The link for a person who has no account yet. */
export const personLinkLetter = (to: string, locale: Locale, url: string): MailMessage => {
  const words = WORDS[locale];
  return composeLetter({
    to,
    subject: words.personSubject,
    locale,
    blocks: [
      { kind: 'paragraph', text: words.person },
      { kind: 'button', label: words.linkButton, url },
      { kind: 'note', text: words.personIgnore },
    ],
  });
};

/** The word after a link's use, with the way to undo it. */
const afterUse = (
  to: string,
  locale: Locale,
  appUrl: string,
  { subject, text }: { readonly subject: string; readonly text: string },
): MailMessage => {
  const words = WORDS[locale];
  return composeLetter({
    to,
    subject,
    locale,
    blocks: [
      { kind: 'paragraph', text },
      { kind: 'button', label: words.chosenButton, url: `${appUrl}/sign-in/reset` },
      { kind: 'note', text: words.chosenIgnore },
    ],
  });
};

/** To an account there was. */
export const passwordChosenLetter = (to: string, locale: Locale, appUrl: string): MailMessage =>
  afterUse(to, locale, appUrl, {
    subject: WORDS[locale].chosenSubject,
    text: WORDS[locale].chosen,
  });

/** To the account the link made. */
export const accountMadeLetter = (to: string, locale: Locale, appUrl: string): MailMessage =>
  afterUse(to, locale, appUrl, { subject: WORDS[locale].madeSubject, text: WORDS[locale].made });
