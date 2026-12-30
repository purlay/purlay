/**
 * A project's own menu, in its head: edit it, open its trash, archive it or bring it back, and delete it after asking with what goes with it. A
 * guest sees the project and changes nothing in it, so there is no menu for them.
 */
import { useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { ProjectDetail, SnapshotItem } from '@purlay/types';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import type { Translate } from '../../i18n/types';
import { useRoute } from '../../router/router-provider';
import { href } from '../../router/routes';
import { useWorkspace } from '../shell/workspace';
import { WorkIconButton } from './parts/work-button';
import { WorkConfirmDialog } from './parts/work-dialog';
import { WorkMenu, WorkMenuItem, WorkMenuSeparator } from './parts/work-menu';
import { requestDetail, useWorkToast } from './parts/work-toast';
import { useCanGovernProject, workCountOf } from './project-work';
import { useCanEditProjects, useDescribeWorkFailure, useProjectsApi } from './projects-api';

/** What the delete says goes with the project: its tasks and their sub-tasks, never the stages (G0a). */
const deleteWords = (
  t: Translate,
  name: string,
  work: ReturnType<typeof workCountOf> | null,
): string => {
  if (work === null || work.tasks + work.subTasks === 0)
    return t('projects.work.deleteBodyNoWork', { name });
  const items = t('projects.work.deleteItems', { count: work.tasks });
  if (work.subTasks === 0) return t('projects.work.deleteBodyTasks', { name, items });
  const sub = t('projects.work.deleteSub', { count: work.subTasks });
  return t('projects.work.deleteBody', { name, items, sub });
};

export const ProjectMenu = ({
  project,
  itemsNow,
  onEdit,
  onTemplates,
  onRepeats,
}: {
  readonly project: ProjectDetail;
  /** The project's items as they are now, read only when the delete asks what goes with the project. */
  readonly itemsNow: () => readonly SnapshotItem[];
  readonly onEdit: () => void;
  readonly onTemplates: () => void;
  readonly onRepeats: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { navigate } = useRoute();
  const { show } = useWorkToast();
  // A refusal here is of the person's right, said as one, never as the project being gone while it is on the screen.
  const describe = useDescribeWorkFailure();
  const [asking, setAsking] = useState(false);
  const canEdit = useCanEditProjects();
  const canGovern = useCanGovernProject(project);
  const archived = project.archivedAt !== null;
  // Counted when the delete asks, not on every change of 5 000 items for a dialog that is closed; kept while the dialog leaves,
  // so its words do not change under it.
  const counted = useRef<ReturnType<typeof workCountOf> | null>(null);
  const work = useMemo(() => {
    if (asking) counted.current = workCountOf(project, itemsNow());
    return counted.current;
  }, [asking, project, itemsNow]);

  const refresh = async (): Promise<void> => {
    await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
  };
  const sayRefused = (words: string, failure: unknown): void => {
    show({ message: `${words} ${describe(failure)}`, ...requestDetail(t, failure) });
  };

  return (
    <>
      {canEdit ? (
        <WorkMenu
          align="end"
          label={t('projects.work.menu')}
          trigger={<WorkIconButton glyph="more" label={t('projects.work.menu')} />}
        >
          <WorkMenuItem glyph="edit" onSelect={onEdit}>
            {t('projects.work.edit')}
          </WorkMenuItem>
          <WorkMenuItem glyph="template" onSelect={onTemplates}>
            {t('projects.itemTemplates.open')}
          </WorkMenuItem>
          {/* In an archived project nothing repeats: there is no way in to them, as on its items (D-521). */}
          {archived ? null : (
            <WorkMenuItem glyph="repeat" onSelect={onRepeats}>
              {t('projects.itemRepeats.list.open')}
            </WorkMenuItem>
          )}
          <WorkMenuItem
            glyph="trash"
            onSelect={() => {
              navigate(href('projectTrash', { slug: workspace.slug, projectId: project.id }));
            }}
          >
            {t('projects.trash.title')}
          </WorkMenuItem>
          {canGovern && (
            <>
              <WorkMenuSeparator />
              <WorkMenuItem
                glyph="archive"
                onSelect={() => {
                  void api
                    .updateProject(workspace.id, project.id, { archived: !archived })
                    .then(refresh)
                    .catch((failure: unknown) => {
                      sayRefused(t('projects.work.archiveFailed'), failure);
                    });
                }}
              >
                {t(archived ? 'projects.work.unarchive' : 'projects.work.archive')}
              </WorkMenuItem>
              <WorkMenuItem
                glyph="trash"
                danger
                onSelect={() => {
                  setAsking(true);
                }}
              >
                {t('projects.work.delete')}
              </WorkMenuItem>
            </>
          )}
        </WorkMenu>
      ) : null}
      <WorkConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t('projects.work.deleteTitle')}
        description={deleteWords(t, project.name, work)}
        confirmLabel={t('projects.work.delete')}
        confirmGlyph="trash"
        onConfirm={() => {
          void api
            .deleteProject(workspace.id, project.id)
            .then(async () => {
              navigate(href('projectsOverview', { slug: workspace.slug }), { replace: true });
              await refresh();
            })
            .catch((failure: unknown) => {
              sayRefused(t('projects.work.deleteFailed'), failure);
            });
        }}
      />
    </>
  );
};
