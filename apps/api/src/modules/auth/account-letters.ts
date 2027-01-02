/**
 * The word to a person that an administrator of the server decided about their account (D-560): approved, denied, made
 * an administrator, or no longer one. In the person's language, as a letter (`composeLetter`). It names nobody who
 * decided and gives no reason, and holds nothing anybody typed. A denial has no button: there is nowhere to go.
 */
import { composeLetter, momentInWords, type LetterBlock } from '../../platform/letter';
import type { MailMessage } from '../../platform/mail';
import type { SignInLocale } from './sign-in-letters';

/** What an administrator decided about an account. */
type AccountDecision = 'approved' | 'denied' | 'admin-granted' | 'admin-revoked';

/** Whether the account is still as the decision left it. */
const decisionStands = (
  decision: AccountDecision,
  account: { readonly admission_state: string; readonly is_server_admin: boolean },
): boolean => {
  if (decision === 'approved' || decision === 'denied') return account.admission_state === decision;
  return account.is_server_admin === (decision === 'admin-granted');
};

interface Words {
  readonly subject: string;
  readonly text: string;
}

const WORDS: Readonly<Record<SignInLocale, Readonly<Record<AccountDecision, Words>>>> = {
  en: {
    approved: {
      subject: 'Your Purlay account was approved',
      text: 'Your account was approved. You can open Purlay now.',
    },
    denied: {
      subject: 'Your Purlay account was not approved',
      text: 'Your account was not approved, so you cannot use this Purlay server with it.',
    },
    'admin-granted': {
      subject: 'You are now an administrator of your Purlay server',
      text: 'You were made an administrator of your Purlay server. Server administration is in your account menu.',
    },
    'admin-revoked': {
      subject: 'You are no longer an administrator of your Purlay server',
      text: 'You are no longer an administrator of your Purlay server. Your account and your workspaces stay as they were.',
    },
  },
  tr: {
    approved: {
      subject: 'Purlay hesabınız onaylandı',
      text: 'Hesabınız onaylandı. Purlay’i artık açabilirsiniz.',
    },
    denied: {
      subject: 'Purlay hesabınız onaylanmadı',
      text: 'Hesabınız onaylanmadı; bu Purlay sunucusunu bu hesapla kullanamazsınız.',
    },
    'admin-granted': {
      subject: 'Artık Purlay sunucunuzun yöneticisisiniz',
      text: 'Purlay sunucunuzun yöneticisi yapıldınız. Sunucu yönetimi hesap menünüzdedir.',
    },
    'admin-revoked': {
      subject: 'Artık Purlay sunucunuzun yöneticisi değilsiniz',
      text: 'Artık Purlay sunucunuzun yöneticisi değilsiniz. Hesabınız ve çalışma alanlarınız olduğu gibi duruyor.',
    },
  },
};

const BUTTON: Readonly<Record<SignInLocale, string>> = { en: 'Open Purlay', tr: 'Purlay’i aç' };

/** Under a denial, which has no button: which server this was about. */
const ABOUT_SERVER: Readonly<Record<SignInLocale, string>> = {
  en: 'This is about your account on this server:',
  tr: 'Bu e-posta şu sunucudaki hesabınızla ilgilidir:',
};

const accountLetter = (
  to: string,
  locale: SignInLocale,
  decision: AccountDecision,
  appUrl: string,
): MailMessage => {
  const { subject, text } = WORDS[locale][decision];
  const next: LetterBlock =
    decision === 'denied'
      ? { kind: 'note', text: ABOUT_SERVER[locale], url: appUrl }
      : { kind: 'button', label: BUTTON[locale], url: appUrl };
  return composeLetter({ to, subject, locale, blocks: [{ kind: 'paragraph', text }, next] });
};

/** The word to a person that an administrator made a workspace for them (D-567): its name, and the way to it. */
const workspaceLetter = (
  to: string,
  locale: SignInLocale,
  workspace: { readonly name: string; readonly slug: string },
  appUrl: string,
): MailMessage => {
  const words = {
    en: {
      subject: 'A workspace was made for you on Purlay',
      text: `An administrator of your Purlay server made the workspace “${workspace.name}” for you. You are its owner.`,
      button: 'Open the workspace',
    },
    tr: {
      subject: 'Purlay’de sizin için bir çalışma alanı açıldı',
      text: `Purlay sunucunuzun bir yöneticisi sizin için “${workspace.name}” çalışma alanını açtı. Alanın sahibi sizsiniz.`,
      button: 'Çalışma alanını aç',
    },
  }[locale];
  return composeLetter({
    to,
    subject: words.subject,
    locale,
    blocks: [
      { kind: 'paragraph', text: words.text },
      { kind: 'button', label: words.button, url: `${appUrl}/w/${workspace.slug}` },
    ],
  });
};

/**
 * The word to a person that the server's administrator handed a workspace over (D-567): to its new owner with the
 * way to it, and to a former one with nothing to open, as they may not be able to. Neither names who else.
 */
const handoverLetter = (
  to: string,
  locale: SignInLocale,
  news: HandedOver,
  appUrl: string,
): MailMessage => {
  const { name, slug } = news.workspace;
  const words = {
    en: {
      new: {
        subject: 'You were made the owner of a workspace on Purlay',
        text: `No owner of the workspace “${name}” could sign in, so an administrator of your Purlay server made you its owner.`,
        button: 'Open the workspace',
      },
      former: {
        subject: 'A workspace you own was handed over on Purlay',
        text: `An administrator of your Purlay server made another member an owner of the workspace “${name}”, as none of its owners could sign in.`,
      },
    },
    tr: {
      new: {
        subject: 'Purlay’de bir çalışma alanının sahibi yapıldınız',
        text: `“${name}” çalışma alanının hiçbir sahibi oturum açamıyordu; Purlay sunucunuzun bir yöneticisi sizi alanın sahibi yaptı.`,
        button: 'Çalışma alanını aç',
      },
      former: {
        subject: 'Sahibi olduğunuz bir çalışma alanı Purlay’de devredildi',
        text: `“${name}” çalışma alanının hiçbir sahibi oturum açamadığı için Purlay sunucunuzun bir yöneticisi başka bir üyeyi alanın sahibi yaptı.`,
      },
    },
  }[locale];
  const { subject, text } = news.to === 'new-owner' ? words.new : words.former;
  const next: LetterBlock =
    news.to === 'new-owner'
      ? { kind: 'button', label: words.new.button, url: `${appUrl}/w/${slug}` }
      : { kind: 'note', text: ABOUT_SERVER[locale], url: appUrl };
  return composeLetter({ to, subject, locale, blocks: [{ kind: 'paragraph', text }, next] });
};

/** A workspace that changed hands, and which of the two is written to. */
interface HandedOver {
  readonly to: 'new-owner' | 'former-owner';
  readonly workspace: { readonly name: string; readonly slug: string };
}

/** A workspace whose deletion the server's administrator asked for, as its owner is written to (D-570). */
interface Deleted {
  readonly to: 'owner-of-deleted';
  readonly workspace: { readonly name: string };
  readonly purgeAt: string;
  readonly timeZone: string | null;
}

/**
 * The word to an owner that the server's administrator asked for the workspace's deletion: until when it can be taken back,
 * and that an owner does it where they sign in, under the name that button has there. It names nobody who asked.
 */
const deletionLetter = (
  to: string,
  locale: SignInLocale,
  { workspace: { name }, purgeAt, timeZone }: Deleted,
  appUrl: string,
): MailMessage => {
  const until = momentInWords(purgeAt, locale, timeZone);
  const words = {
    en: {
      subject: 'A workspace you own is to be deleted on Purlay',
      text: `An administrator of your Purlay server asked for the deletion of the workspace “${name}”. It is closed to everybody now, and everything in it is erased after ${until}.`,
      undo: `Until then any of its owners can take the deletion back: sign in and choose “Keep ${name}”. If you cannot sign in, write to your server’s administrator, who can take this deletion back.`,
    },
    tr: {
      subject: 'Sahibi olduğunuz bir çalışma alanı Purlay’de silinecek',
      text: `Purlay sunucunuzun bir yöneticisi “${name}” çalışma alanının silinmesini istedi. Alan şu anda herkese kapalı; içindeki her şey ${until} tarihinden sonra kalıcı olarak silinir.`,
      undo: `O zamana kadar sahiplerinden herhangi biri silmeyi geri alabilir: oturum açıp “${name} çalışma alanını koru” düğmesini seçin. Oturum açamıyorsanız sunucunuzun yöneticisine yazın; silmeyi o geri alabilir.`,
    },
  }[locale];
  return composeLetter({
    to,
    subject: words.subject,
    locale,
    blocks: [
      { kind: 'paragraph', text: words.text },
      { kind: 'paragraph', text: words.undo },
      { kind: 'button', label: BUTTON[locale], url: appUrl },
    ],
  });
};

/**
 * What an account is written about: a decision on it, a workspace made for it, one that changed hands, or one of its own
 * that is to be deleted.
 */
export type AccountNews =
  AccountDecision | { readonly name: string; readonly slug: string } | HandedOver | Deleted;

/**
 * The letter for it, or none where it no longer stands: a suspended person could not open what a letter offers. A
 * former owner's offers nothing, so they are told whatever keeps them out; and an owner learns of a deletion whatever
 * does, since what is theirs is erased at the end of it.
 */
export const accountNewsLetter = (
  to: string,
  locale: SignInLocale,
  news: AccountNews,
  account: {
    readonly admission_state: string;
    readonly is_server_admin: boolean;
    readonly suspended_at: Date | null;
  },
  appUrl: string,
): MailMessage | undefined => {
  if (typeof news !== 'string' && 'to' in news && news.to === 'former-owner')
    return handoverLetter(to, locale, news, appUrl);
  if (typeof news !== 'string' && 'to' in news && news.to === 'owner-of-deleted')
    return deletionLetter(to, locale, news, appUrl);
  if (account.suspended_at !== null) return undefined;
  if (typeof news !== 'string')
    return 'to' in news
      ? handoverLetter(to, locale, news, appUrl)
      : workspaceLetter(to, locale, news, appUrl);
  return decisionStands(news, account) ? accountLetter(to, locale, news, appUrl) : undefined;
};
