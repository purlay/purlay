/**
 * `/w/:slug/updates` — what the modules the workspace has told the person (design §8.1), as a screen of the core: the rail's
 * place for it where the workspace has no chat, and the same view as the inbox's Updates where it does. A server where no
 * running module writes notices has none, and the address is not found there.
 */
import { useI18n } from '../../i18n/i18n-provider';
import { Icon } from '../../components/icon';
import { hasNotices } from '../../modules/registry';
import { ListColumn, ListHeader } from '../../ui/list-column';
import { useModules } from '../session/session';
import { NavToggle } from '../shell/nav';
import { NotFound } from '../shell/not-found';
import { useWorkspace } from '../shell/workspace';
import { Updates, UpdatesReadAll } from './updates';

export const UpdatesScreen = (): React.JSX.Element => {
  const { t } = useI18n();
  const { role } = useWorkspace();
  const written = hasNotices(useModules(), role);
  if (!written) return <NotFound />;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ListHeader>
        <div data-header-title="" className="flex min-w-0 flex-1 items-center gap-2">
          <NavToggle />
          <span
            aria-hidden="true"
            className="inline-flex shrink-0 text-ink-subtle max-narrow:hidden"
          >
            <Icon name="notifications" size="lg" />
          </span>
          <h1
            tabIndex={-1}
            className="whitespace-nowrap text-page-title max-phone:text-page-title-narrow text-ink"
          >
            {t('inbox.category.updates')}
          </h1>
        </div>
        <UpdatesReadAll />
      </ListHeader>
      <ListColumn>
        <Updates />
      </ListColumn>
    </div>
  );
};
