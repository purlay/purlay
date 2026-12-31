/**
 * `/account` (D-534): Sessions & account for somebody the workspace settings cannot serve, because they are in no
 * workspace — added and not invited yet, left, or removed. The same cards on the ground the other screens without the shell
 * stand on, with the way back to the front door above them.
 *
 * A company session belongs to its workspace and has its own page there.
 */
import { Icon } from '../../components/icon';
import { useI18n } from '../../i18n/i18n-provider';
import { Link } from '../../router/router-provider';
import { buttonStyle } from '../../ui/button';
import { NotFound } from '../shell/not-found';
import { useSession } from '../session/session';
import { ReturnedNotice } from '../shell/returned-notice';
import { StandaloneScreen } from '../shell/standalone';
import { AccountCards } from './pages/account-cards';

export const AccountScreen = (): React.JSX.Element => {
  const { t } = useI18n();
  const { companyWorkspaceId } = useSession();
  if (companyWorkspaceId !== undefined) return <NotFound />;
  return (
    <StandaloneScreen placement="top">
      <div className="flex w-full max-w-feed min-w-0 flex-col gap-8">
        <header className="flex flex-col items-start gap-4">
          <Link to="home" className={buttonStyle('secondary')}>
            <Icon name="back" size="sm" />
            {t('admin.back')}
          </Link>
          <div className="flex flex-col gap-1">
            <h1 className="text-page-title max-phone:text-page-title-narrow text-ink">
              {t('settings.account.title')}
            </h1>
            <p className="text-body text-ink-muted">{t('settings.account.description')}</p>
          </div>
        </header>
        <ReturnedNotice />
        <AccountCards />
      </div>
    </StandaloneScreen>
  );
};
