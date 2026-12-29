/**
 * What Create project does: the project is asked for under the id its draft was begun with, so asked again after a lost answer it is
 * made once (#2830). The answer is then the project the first press made, which the screen says where it is not what was asked now.
 */
import { useQueryClient } from '@tanstack/react-query';
import { STAGED_DELIVERY_STAGE_DUE_DAYS, type ProjectDetail } from '@purlay/types';
import { keys } from '../../data/keys';
import type { BegunDraft, MakingDraft } from '../../data/use-begun-draft';
import { useI18n } from '../../i18n/i18n-provider';
import { href } from '../../router/routes';
import { useRoute } from '../../router/router-provider';
import { useWorkspace } from '../shell/workspace';
import { shortDay } from './health-words';
import type { NewProject } from './new-project-form';
import { useWorkToast } from './parts/work-toast';
import { useProjectsApi } from './projects-api';

/** One make's words take the place of the last ones said of it. */
const MADE_TAG = 'new-project';

/** What of the draft is not in the project answered: an earlier press had made it, and this was written since. */
const writtenSince = (
  { name, ownKey }: NewProject,
  project: ProjectDetail,
): { readonly name: boolean; readonly key: boolean } => ({
  name: name.trim() !== project.name,
  key: ownKey !== null && ownKey !== '' && ownKey !== project.key,
});

export const useMakeProject = (
  begun: BegunDraft<NewProject>,
): ((leadId: string | null) => Promise<void>) => {
  const { t, locale } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { navigate } = useRoute();
  const { show } = useWorkToast();

  // Back on the Overview, where the new project takes its place among the others, with Open beside its name (the owner's
  // answer, 2026-12-02; design §12 question 19).
  const say = async (
    projectId: string,
    words: { message: string; detail?: string },
  ): Promise<void> => {
    await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
    show({
      glyph: 'check',
      tag: MADE_TAG,
      ...words,
      actionLabel: t('projects.newProject.open'),
      onAction: (): void => {
        navigate(href('project', { slug: workspace.slug, projectId }));
      },
    });
  };

  const sayEarlier = async (
    project: ProjectDetail,
    making: MakingDraft<NewProject>,
    since: ReturnType<typeof writtenSince>,
  ): Promise<void> => {
    making.made({
      next: false,
      as: {
        ...(since.name ? { name: project.name } : {}),
        ...(since.key ? { ownKey: project.key } : {}),
      },
    });
    await say(project.id, {
      message: t('projects.newProject.madeEarlier', { name: project.name }),
      detail: t(
        since.name || since.key
          ? 'projects.newProject.madeEarlierKept'
          : 'projects.newProject.madeEarlierAsFirst',
      ),
    });
  };

  const sayMade = async (
    project: ProjectDetail,
    { template, start }: NewProject,
  ): Promise<void> => {
    const stages = template === 'staged-delivery' ? STAGED_DELIVERY_STAGE_DUE_DAYS.length : 0;
    await say(project.id, {
      message: t('projects.newProject.created', { name: project.name }),
      ...(stages === 0 || start === null
        ? {}
        : {
            detail: t('projects.newProject.createdStages', {
              count: stages,
              start: shortDay(locale, start),
            }),
          }),
    });
  };

  return async (leadId): Promise<void> => {
    const making = begun.press();
    const { template, name, ownKey, start, due } = making.draft;
    const project = await api.createProject(workspace.id, {
      id: making.id,
      templateId: template,
      name: name.trim(),
      // Only a key the person wrote is sent: the one suggested from the name is left to the server, which makes one no
      // other project of the workspace holds.
      ...(ownKey === null || ownKey === '' ? {} : { key: ownKey }),
      leadId,
      startsOn: start,
      dueOn: due,
    });
    const since = writtenSince(making.draft, project);
    const asAsked =
      !since.name &&
      !since.key &&
      project.leadId === leadId &&
      project.startsOn === start &&
      project.dueOn === due;
    if (asAsked) {
      making.made();
      await sayMade(project, making.draft);
    } else await sayEarlier(project, making, since);
  };
};
