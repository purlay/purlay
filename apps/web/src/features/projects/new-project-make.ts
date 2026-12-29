/**
 * What Create project does: the project is asked for, or the one an earlier press made after all is said in its place
 * (`new-project-sent.ts`), and the screen says which, with Open beside its name.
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
import type { EarlierProject, SentProject } from './new-project-sent';
import { useWorkToast } from './parts/work-toast';
import { useProjectsApi } from './projects-api';

/** One make's words take the place of the last ones said of it. */
const MADE_TAG = 'new-project';

/** Whether something was written since that is a draft of its own. */
const writtenSince = (now: NewProject, sent: NewProject): boolean =>
  (now.name.trim() !== '' && now.name.trim() !== sent.name.trim()) ||
  ((now.ownKey ?? '') !== '' && now.ownKey !== sent.ownKey);

export const useMakeProject = (
  begun: BegunDraft<NewProject>,
  sent: SentProject,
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
    { project, draft: first }: EarlierProject,
    making: MakingDraft<NewProject>,
  ): Promise<void> => {
    making.made({ next: false, as: first });
    await say(project.id, {
      message: t('projects.newProject.madeEarlier', { name: project.name }),
      ...(writtenSince(making.draft, first)
        ? { detail: t('projects.newProject.madeEarlierKept') }
        : {}),
    });
  };

  const send = async (
    making: MakingDraft<NewProject>,
    leadId: string | null,
  ): Promise<ProjectDetail> => {
    const { template, name, ownKey, start, due } = making.draft;
    const project = await api.createProject(workspace.id, {
      templateId: template,
      name: name.trim(),
      // Only a key the person wrote is sent: the one suggested from the name is left to the server, which makes one no
      // other project of the workspace holds.
      ...(ownKey === null || ownKey === '' ? {} : { key: ownKey }),
      leadId,
      startsOn: start,
      dueOn: due,
    });
    making.made();
    const stages = template === 'staged-delivery' ? STAGED_DELIVERY_STAGE_DUE_DAYS.length : 0;
    await say(project.id, {
      message: t('projects.newProject.created', { name: name.trim() }),
      ...(stages === 0 || start === null
        ? {}
        : {
            detail: t('projects.newProject.createdStages', {
              count: stages,
              start: shortDay(locale, start),
            }),
          }),
    });
    return project;
  };

  return async (leadId): Promise<void> => {
    const making = begun.press();
    const earlier = await sent.earlier(making);
    if (earlier !== null) {
      await sayEarlier(earlier, making);
      return;
    }
    const work = send(making, leadId);
    sent.note(making, work);
    await work;
  };
};
