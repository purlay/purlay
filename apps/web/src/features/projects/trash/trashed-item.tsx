/**
 * An item opened by its address while it is in the trash (D-508): said as that rather than as missing, with Restore for whoever may,
 * and the way to the trash it is in. A guest has no trash, so for them it is not there.
 */
import { useQuery } from '@tanstack/react-query';
import type { TrashedItem } from '@purlay/types';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { href } from '../../../router/routes';
import { useRoute } from '../../../router/router-provider';
import { systemClock } from '../../../system-clock';
import { useWorkspace } from '../../shell/workspace';
import { WorkButton } from '../parts/work-button';
import { useCanEditProjects, useProjectsApi } from '../projects-api';
import { useRestoreDeletion } from '../trash-acts';
import { useWorkspaceDays } from '../workspace-days';
import { daysLeft } from './trash-model';

/** Where an item that is not among the items is: `looking` until the trash has answered, then in it, or null for nowhere. */
export const useTrashedItem = (itemId: string | null): TrashedItem | 'looking' | null => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const asked = useCanEditProjects() && itemId !== null;
  const trashed = useQuery({
    queryKey: [...keys.workItems(workspace.id), 'trash', 'item', itemId],
    queryFn: ({ signal }) => api.trashedItem(workspace.id, itemId ?? '', signal),
    enabled: asked,
    // Restored or purged since it was last asked: what is held is never the answer.
    gcTime: 0,
  });
  if (!asked || trashed.isError) return null;
  return trashed.data ?? 'looking';
};

/** Opens the trash an item is in. */
export const useOpenTrash = (): ((projectId: string | null) => void) => {
  const { workspace } = useWorkspace();
  const { navigate } = useRoute();
  return (projectId) => {
    navigate(
      projectId === null
        ? href('projectsNoneTrash', { slug: workspace.slug })
        : href('projectTrash', { slug: workspace.slug, projectId }),
    );
  };
};

/** Says an item is in the trash, in the place it was opened in. */
export const InTheTrash = ({
  trashed,
  onClose,
}: {
  readonly trashed: TrashedItem;
  /** Takes it off the screen, where it stands over other things. */
  readonly onClose?: () => void;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const { dayOf } = useWorkspaceDays();
  const restore = useRestoreDeletion();
  const openTrash = useOpenTrash();
  const { entry, projectId } = trashed;
  const now = systemClock.now();
  const left = daysLeft(entry, now, dayOf);
  return (
    <div className="flex flex-col items-start gap-3">
      <div role="status" className="flex flex-col gap-1">
        <p className="m-0 text-row text-ink wrap-anywhere">
          {t('projects.trash.isIn', { title: entry.title })}
        </p>
        <p className="m-0 text-meta text-ink-secondary">
          {t('projects.trash.deletedOn', { when: format.absolute(entry.deletedAt) })}{' '}
          {left === 0
            ? t('projects.trash.leftTodaySaid')
            : t('projects.trash.leftSaid', { count: left })}
        </p>
        {entry.mayRestore ? null : (
          <p className="m-0 text-meta text-ink-secondary">
            {t(
              projectId === null
                ? 'projects.trash.whoRestoresNoProject'
                : 'projects.trash.whoRestores',
            )}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {entry.mayRestore ? (
          <WorkButton
            tier="primary"
            height="control"
            phone="touch"
            onClick={() => void restore(entry)}
          >
            {t('projects.trash.restore')}
          </WorkButton>
        ) : null}
        <WorkButton
          phone="touch"
          onClick={() => {
            openTrash(projectId);
          }}
        >
          {t('projects.trash.open')}
        </WorkButton>
        {onClose === undefined ? null : (
          <WorkButton tier="ghost" phone="touch" onClick={onClose}>
            {t('projects.opened.close')}
          </WorkButton>
        )}
      </div>
    </div>
  );
};
