/**
 * The word that an outside identity now signs in to an account (D-506), sent once the account's own code linked it, and
 * that one was removed (D-507). In the person's language, as a letter (`composeLetter`): what happened, one button, and
 * what to do if it was not them.
 */
import type { LinkedProvider } from '@purlay/types';
import { composeLetter } from '../../platform/letter';
import type { MailMessage } from '../../platform/mail';
import type { FirstLink } from './authentication-evidence';
import type { SignInLocale } from './sign-in-letters';
import { isRemovable, type RemovableProvider } from './ways-in';

interface Linked {
  readonly link: FirstLink;
  readonly passwordWithdrawn: boolean;
  /** What this server calls its single sign-on; `undefined` for the default in the person's language. */
  readonly oidcName: string | undefined;
}

const SINGLE_SIGN_ON: Readonly<Record<SignInLocale, string>> = {
  en: 'Single sign-on',
  tr: 'Tek oturum açma',
};

const providerName = (
  provider: LinkedProvider,
  locale: SignInLocale,
  oidcName: string | undefined,
): string => {
  if (provider === 'github') return 'GitHub';
  if (provider === 'google') return 'Google';
  return oidcName ?? SINGLE_SIGN_ON[locale];
};

const WORDS = {
  en: {
    subject: (provider: string) => `${provider} now signs in to your Purlay account`,
    text: (provider: string, name: string) =>
      `${provider} (${name}) was just linked to your Purlay account, with a code from your two-step verification. From now on it signs in to your account without asking for a code.`,
    withdrawn: 'Your Purlay password no longer signs in.',
    ignore: (provider: string, removable: boolean) =>
      removable
        ? `If it was not you, remove ${provider} in Settings, under Sessions & account, and tell your server’s administrator now.`
        : 'If it was not you, sign out everywhere in Settings and tell your server’s administrator now.',
    removedSubject: (provider: string) => `${provider} no longer signs in to your Purlay account`,
    removed: (provider: string) =>
      `${provider} was just removed from your Purlay account, from a device signed in to it. It no longer signs you in, and your other devices were signed out. Signing in with ${provider} again links it again.`,
    removedIgnore:
      'If it was not you, sign out everywhere in Settings and tell your server’s administrator now.',
    button: 'Open Purlay',
  },
  tr: {
    subject: (provider: string) => `Purlay hesabınıza artık ${provider} ile giriş yapılabiliyor`,
    text: (provider: string, name: string) =>
      `${provider} (${name}), iki adımlı doğrulama kodunuzla az önce Purlay hesabınıza bağlandı. Bundan sonra hesabınıza kod istenmeden giriş yapabilir.`,
    withdrawn: 'Purlay parolanızla artık giriş yapılamaz.',
    ignore: (provider: string, removable: boolean) =>
      removable
        ? `Siz yapmadıysanız Ayarlar’daki Oturumlar ve hesap bölümünden ${provider} bağlantısını kaldırın ve sunucunuzun yöneticisine hemen haber verin.`
        : 'Siz yapmadıysanız Ayarlar’dan her yerde oturumu kapatın ve sunucunuzun yöneticisine hemen haber verin.',
    removedSubject: (provider: string) =>
      `Purlay hesabınıza artık ${provider} ile giriş yapılamıyor`,
    removed: (provider: string) =>
      `${provider}, hesabınızda oturumu açık olan bir cihazdan az önce Purlay hesabınızdan kaldırıldı. Artık bu yolla giriş yapılamaz ve diğer cihazlarınızdaki oturumlar kapatıldı. ${provider} ile yeniden giriş yaparsanız yeniden bağlanır.`,
    removedIgnore:
      'Siz yapmadıysanız Ayarlar’dan her yerde oturumu kapatın ve sunucunuzun yöneticisine hemen haber verin.',
    button: 'Purlay’i aç',
  },
} as const;

export const identityLinkedLetter = (
  to: string,
  locale: SignInLocale,
  { link, passwordWithdrawn, oidcName }: Linked,
  appUrl: string,
): MailMessage => {
  const words = WORDS[locale];
  const provider = providerName(link.provider, locale, oidcName);
  const name = link.provider === 'github' ? link.profile.login : link.address;
  return composeLetter({
    to,
    subject: words.subject(provider),
    locale,
    blocks: [
      { kind: 'paragraph', text: words.text(provider, name) },
      ...(passwordWithdrawn ? [{ kind: 'paragraph' as const, text: words.withdrawn }] : []),
      { kind: 'button', label: words.button, url: appUrl },
      { kind: 'note', text: words.ignore(provider, isRemovable(link.provider)) },
    ],
  });
};

/** The word that a provider was removed from the account and signs in to it no more (D-507). */
export const identityRemovedLetter = (
  to: string,
  locale: SignInLocale,
  removed: RemovableProvider,
  appUrl: string,
): MailMessage => {
  const words = WORDS[locale];
  const provider = providerName(removed, locale, undefined);
  return composeLetter({
    to,
    subject: words.removedSubject(provider),
    locale,
    blocks: [
      { kind: 'paragraph', text: words.removed(provider) },
      { kind: 'button', label: words.button, url: appUrl },
      { kind: 'note', text: words.removedIgnore },
    ],
  });
};
