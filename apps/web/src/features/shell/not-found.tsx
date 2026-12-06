/**
 * An address that leads nowhere the person may go; one screen for every reason, as the API's 404 is. The way home is said as
 * where it leads: the channels where chat runs, the start page anywhere else.
 */
import { useI18n } from '../../i18n/i18n-provider';
import { Link } from '../../router/router-provider';
import { buttonStyle } from '../../ui/button';
import { Notice } from '../../ui/notice';
import { useRunsIfAny } from '../session/session';
import { StandaloneCard, StandaloneScreen } from './standalone';

export const NotFound = (): React.JSX.Element => {
  const { t } = useI18n();
  const chat = useRunsIfAny('chat');
  return (
    <StandaloneScreen>
      <StandaloneCard>
        <Notice
          as="h1"
          glyph="info"
          title={t('app.notFound.title')}
          body={t('app.notFound.body')}
          action={
            <Link to="home" className={buttonStyle('primary')}>
              {t(chat ? 'app.notFound.home' : 'app.notFound.start')}
            </Link>
          }
        />
      </StandaloneCard>
    </StandaloneScreen>
  );
};
