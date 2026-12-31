/**
 * What a person who waits for a sign-in link that will not come needs to know: this server makes accounts only for addresses of
 * some domains, and theirs is none of them. Said of the address as typed and the list every visitor may read, never of whether an
 * account has it, so it tells a stranger nothing.
 */
import { emailDomain } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { useInstanceInfo } from '../session/admission';

export const LinkSentRule = ({ email }: { readonly email: string }): React.JSX.Element | null => {
  const { t } = useI18n();
  const domains = useInstanceInfo()?.allowedEmailDomains ?? [];
  if (domains.length === 0) return null;
  if (domains.includes(emailDomain(email))) return null;
  return (
    <p className="mb-4 text-pretty break-words text-label text-ink-muted">
      {t('signIn.email.domains', { domains: domains.join(', ') })}
    </p>
  );
};
