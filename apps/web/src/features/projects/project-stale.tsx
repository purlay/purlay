/** Says a project's screen shows what is old, once a second read of it in a row has failed (D-515). */
import { useStaleRead } from '../../data/held-read';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { StaleBanner } from '../../ui/stale-banner';
import { useWorkspace } from '../shell/workspace';
import type { ProjectSource } from './project-source';
import { projectSnapshotKey } from './project-store';

export const ProjectStale = ({
  projectId,
  source,
}: {
  readonly projectId: string;
  readonly source: ProjectSource;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const project = useStaleRead(keys.project(workspace.id, projectId), source.project);
  const items = useStaleRead(projectSnapshotKey(workspace.id, projectId), source.snapshot);
  if (!project && !items) return null;
  return (
    <StaleBanner
      // On a phone the sentence may take two lines, where a dot between it and Retry would hang alone.
      className="max-phone:[&>[data-separator]]:hidden"
      message={t('projects.staleFailed')}
      onRetry={() => {
        void source.project.refetch();
        void source.snapshot.refetch();
      }}
    />
  );
};
