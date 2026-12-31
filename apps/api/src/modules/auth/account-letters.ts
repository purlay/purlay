/**
 * The word to a person that an administrator of the server decided about their account (D-560): approved, denied, made
 * an administrator, or no longer one. In the person's language, as a letter (`composeLetter`). It names nobody who
 * decided and gives no reason, and holds nothing anybody typed. A denial has no button: there is nowhere to go.
 */
import { composeLetter, type LetterBlock } from '../../platform/letter';
import type { MailMessage } from '../../platform/mail';
import type { SignInLocale } from './sign-in-letters';

/** What an administrator decided about an account. */
export type AccountDecision = 'approved' | 'denied' | 'admin-granted' | 'admin-revoked';

/** Whether the account is still as the decision left it. */
export const decisionStands = (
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

export const accountLetter = (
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
