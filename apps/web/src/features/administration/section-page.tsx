/** A section's title and what it is for, with its one primary action beside them where it has one, above its cards. */
import { useI18n } from '../../i18n/i18n-provider';
import type { PlainKey } from '../../i18n/types';
import { ReturnedNotice } from '../shell/returned-notice';

export const SectionPage = ({
  label,
  body,
  action,
  children,
}: {
  readonly label: PlainKey;
  readonly body: PlainKey;
  readonly action?: React.ReactNode;
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    // The settings pages' shape (`SettingsPage`): the title and its sentence as one group, further from the cards than the cards are from each other.
    <div className="flex w-full flex-col gap-8 max-narrow:gap-6">
      <header className="flex items-start justify-between gap-6 max-narrow:flex-col max-narrow:gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-page-title max-phone:text-page-title-narrow text-ink">{t(label)}</h1>
          <p className="text-body text-ink-muted">{t(body)}</p>
        </div>
        {action !== undefined && (
          <div className="flex shrink-0 max-narrow:w-full max-narrow:flex-col">{action}</div>
        )}
      </header>
      <div className="flex flex-col gap-6">
        <ReturnedNotice />
        {children}
      </div>
    </div>
  );
};
