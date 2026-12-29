/**
 * A project sent and not yet answered, kept until it is (#2483). The server gives a project its id, so the same make asked
 * twice makes two: while an earlier press may have made it, by this form or by one closed since, Create project waits for that
 * answer, and where the answer was lost it looks whether the project is there before anything is sent again.
 */
import type { Project, ProjectDetail } from '@purlay/types';
import { isUnconfirmedMutation } from '../../data/errors';
import type { MakingDraft } from '../../data/use-begun-draft';
import { ofThePerson } from '../../lib/page-person';
import { useSession } from '../session/session';
import { useWorkspace } from '../shell/workspace';
import type { NewProject } from './new-project-form';
import { useProjectOverview } from './overview-query';
import { useProjectsApi } from './projects-api';

type Answer = { readonly project: ProjectDetail } | 'refused' | 'lost';

interface Sent {
  readonly id: string;
  readonly draft: NewProject;
  /** The projects that were there as it was sent; `null` where they had not been read. */
  readonly known: ReadonlySet<string> | null;
  readonly answer: Promise<Answer>;
  /** Whether the person was told that the look could not tell. */
  readonly told: boolean;
}

/** By person and workspace. */
const sentProjects = ofThePerson(new Map<string, Sent>());

/** A project of the name is there and may or may not be the one sent: nothing was sent now, and the person decides. */
export class PerhapsMade extends Error {
  readonly projectName: string;

  constructor(projectName: string) {
    super('a project of this name is there');
    this.projectName = projectName;
  }
}

/** What an earlier press made, and what the form held as it was pressed. */
export interface EarlierProject {
  readonly project: Pick<Project, 'id' | 'name'>;
  readonly draft: NewProject;
}

export interface SentProject {
  /** The key the unanswered one was sent with, if the person wrote one: taken, it may be by that one. */
  readonly ownKey: string | null;
  /** The project an earlier press made after all, or `null` where this press may send. Rejects where that cannot be known. */
  readonly earlier: (making: MakingDraft<NewProject>) => Promise<EarlierProject | null>;
  /** Notes what is sent now until `work`, which ends with the project once the screen has said it. */
  readonly note: (making: MakingDraft<NewProject>, work: Promise<ProjectDetail>) => void;
}

export const useSentProject = (): SentProject => {
  const { workspace } = useWorkspace();
  const { user } = useSession();
  const api = useProjectsApi();
  const rows = useProjectOverview().data?.rows;
  const at = `${user.id}/${workspace.id}`;

  /** The one made by \`sent\`, whose answer was lost, if the workspace holds it: its newest projects are read, newest first. */
  const look = async (sent: Sent): Promise<Project | null> => {
    const { data } = await api.projects(workspace.id);
    const name = sent.draft.name.trim();
    const alike = data.filter((each) => each.name === name && sent.known?.has(each.id) !== true);
    const mine = alike.find((each) => each.createdBy === user.id);
    if (sent.known !== null && mine !== undefined) return mine;
    if (alike.length === 0 || sent.told) return null;
    sentProjects.set(at, { ...sent, told: true });
    throw new PerhapsMade(name);
  };

  return {
    ownKey: sentProjects.get(at)?.draft.ownKey ?? null,
    earlier: async ({ id, draft }): Promise<EarlierProject | null> => {
      const sent = sentProjects.get(at);
      if (sent === undefined) return null;
      // Another project, begun after that one was let go: it is not a try again.
      if (sent.id !== id && sent.draft.name.trim() !== draft.name.trim()) return null;
      const answer = await sent.answer;
      if (answer === 'refused') return null;
      const project = answer === 'lost' ? await look(sent) : answer.project;
      if (project === null) return null;
      sentProjects.delete(at);
      return { project, draft: sent.draft };
    },
    note: ({ id, draft }, work): void => {
      const forget = (): void => {
        if (sentProjects.get(at)?.id === id) sentProjects.delete(at);
      };
      const answer = work.then(
        (project): Answer => {
          forget();
          return { project };
        },
        (failure: unknown): Answer => {
          if (isUnconfirmedMutation(failure)) return 'lost';
          forget();
          return 'refused';
        },
      );
      const known = rows === undefined ? null : new Set(rows.map((row) => row.projectId));
      sentProjects.set(at, { id, draft, known, answer, told: false });
    },
  };
};
