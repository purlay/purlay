/**
 * What the convert's first step holds (D-450 §11), kept while the idea is not turned into work yet (#2483), and what it stands
 * for now: the project in use and the open status it falls to, for a choice brought back may be gone since.
 */
import { useRef } from 'react';
import type { Idea, ProjectDetail, OverviewRow, ProjectStatus } from '@purlay/types';
import { begunDraft, useBegunDraft, type BegunDraft } from '../../../data/use-begun-draft';
import { ofThePerson } from '../../../lib/page-person';
import { useSession } from '../../session/session';
import { useWorkspace } from '../../shell/workspace';
import { useProjectOverview } from '../overview-query';
import { NO_PROJECT } from '../parts/item-pickers';
import { useProject } from '../project-work';
import { hasEpicType, namedChildren, openStatuses, type ConvertDraft } from './convert-model';

/**
 * The project the person last turned an idea into work in, by person and workspace, for the page's life: the next convert opens
 * there, as ideas of one product mostly go to one project. Never stored.
 */
const lastProject = ofThePerson(new Map<string, string>());

/** What was chosen and named, by idea, under the one id its convert is sent with. */
interface BegunConvert extends Pick<ConvertDraft, 'shape' | 'statusId' | 'children'> {
  /** `null` for the project the dialog opens on. */
  readonly chosenProject: string | null;
}

const CONVERT = begunDraft<BegunConvert>({
  keeps: ['shape', 'chosenProject', 'statusId', 'children'],
  typed: ({ children = [] }) => namedChildren(children).length > 0,
});
const NO_CONVERT: BegunConvert = {
  shape: 'single',
  chosenProject: null,
  statusId: null,
  children: [],
};

const useBegunConvert = (ideaId: string): BegunDraft<BegunConvert> =>
  useBegunDraft(CONVERT, { userId: useSession().user.id, about: ideaId, empty: NO_CONVERT });

/** The sub-items named for an idea that is work by now, which that work may lack. */
export const useLeftSubItems = (ideaId: string): readonly string[] =>
  namedChildren(useBegunConvert(ideaId).draft.children);

export interface ConvertState {
  readonly begun: BegunDraft<BegunConvert>;
  /** The projects in use, once read. */
  readonly rows: readonly OverviewRow[] | undefined;
  readonly project: ProjectDetail | undefined;
  readonly projectFailed: boolean;
  readonly statuses: readonly ProjectStatus[];
  /** The status the work starts in: the one chosen while it is open, else the project's first open one. */
  readonly status: ProjectStatus | undefined;
  readonly draft: ConvertDraft;
  readonly epicAllowed: boolean;
  /** A preview names the project's key and its status: it waits for the project's read. */
  readonly ready: boolean;
  readonly newKey: () => number;
  /** The next convert opens on this project. */
  readonly rememberProject: () => void;
}

export const useConvertDraft = (idea: Pick<Idea, 'id'>): ConvertState => {
  const { workspace } = useWorkspace();
  const { user } = useSession();
  const rows = useProjectOverview().data?.rows;
  // Its id is made once: a try again after a lost answer is the same convert (`200`, the work it made).
  const begun = useBegunConvert(idea.id);
  const { shape, chosenProject, children } = begun.draft;
  const nextKey = useRef(1 + Math.max(-1, ...children.map((row) => row.key)));

  // The one chosen, the one last used, each while it is still in use; else the first the Overview lists.
  const rememberedAt = `${user.id}/${workspace.id}`;
  const inUse = (id: string | null | undefined): string | undefined =>
    rows?.find((row) => row.projectId === id)?.projectId;
  const projectId =
    (rows === undefined ? chosenProject : inUse(chosenProject)) ??
    inUse(lastProject.get(rememberedAt)) ??
    rows?.[0]?.projectId ??
    NO_PROJECT;
  const read = useProject(projectId);
  const project = read.data;
  const statuses = project === undefined ? [] : openStatuses(project);
  const chosenStatus = statuses.find((each) => each.id === begun.draft.statusId);

  return {
    begun,
    rows,
    project,
    projectFailed: read.isError,
    statuses,
    status: chosenStatus ?? statuses[0],
    draft: { shape, projectId, statusId: chosenStatus?.id ?? null, children },
    epicAllowed: project !== undefined && hasEpicType(project),
    ready: projectId === NO_PROJECT || project !== undefined,
    newKey: () => nextKey.current++,
    rememberProject: (): void => {
      lastProject.set(rememberedAt, projectId);
    },
  };
};
