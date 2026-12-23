/**
 * `/w/:slug/updates` — what the modules the workspace has told the person (design §8.1), as a screen of the core: the rail's
 * place for it where the workspace has no chat, and the same view as the inbox's Updates where it does. A server where no
 * running module writes notices has none, and the address is not found there.
 */
import { useI18n } from '../../i18n/i18n-provider';
import { hasNotices } from '../../modules/registry';
import { useModules } from '../session/session';
import { ListPage } from '../shell/list-page';
import { NotFound } from '../shell/not-found';
import { useWorkspace } from '../shell/workspace';
import { Updates, UpdatesReadAll } from './updates';

export const UpdatesScreen = (): React.JSX.Element => {
  const { t } = useI18n();
  const { role } = useWorkspace();
  const written = hasNotices(useModules(), role);
  if (!written) return <NotFound />;
  return (
    <ListPage title={t('inbox.category.updates')} actions={<UpdatesReadAll />}>
      <Updates />
    </ListPage>
  );
};
