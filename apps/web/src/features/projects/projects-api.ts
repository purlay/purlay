/**
 * Projects' client, built when the module's chunk loads (D-250): its endpoints and the contract's schemas they decode with
 * are not in the first page. It is made from the `Http` the shell made, so it shares the shell's errors, the access
 * refusal's handling and the active workspace; a test's hand-written `Api` already holds its methods.
 *
 * A project is made in the language the person reads Purlay in: the client names it (`locale`), since the person's choice
 * lives in this browser (`i18n/locale.ts`) and the server would otherwise copy a template's words in its own guess.
 */
import { useCallback } from 'react';
import type {
  ChangedWorkItem,
  ChangedWorkItems,
  ProjectDetail,
  User,
  WorkspaceMember,
} from '@purlay/types';
import { codeOf, useDescribeFailure } from '../../data/failure';
import { createProjectsApi, type ProjectsApi } from '../../data/endpoints/projects';
import { useApiSource } from '../../data/api-provider';
import type { Http } from '../../data/http';
import { useI18n } from '../../i18n/i18n-provider';
import type { Locale } from '../../i18n/types';
import { wroteOwn } from './own-writes';
import { broughtBack, tookAway } from './taken-away';
import type { FieldPerson } from './fields/field-text';
import { useWorkspace } from '../shell/workspace';

const built = new WeakMap<Http, ProjectsApi>();

/** One client per `Http`, so every screen of the module holds the same one. */
const clientOf = (http: Http): ProjectsApi => {
  const known = built.get(http);
  if (known !== undefined) return known;
  const made = createProjectsApi(http);
  built.set(http, made);
  return made;
};

const inLanguages = new WeakMap<ProjectsApi, Map<Locale, ProjectsApi>>();

/** The refusal of a write of an item that is no more: every screen says it. */
const GONE = 'WORK_ITEM_NOT_FOUND';

/**
 * The writes of items, each heard of once the server has taken it (`own-writes.ts`) or refused it because the item is gone
 * (`taken-away.ts`), and those of the trash that bring items back: here, where every one of them passes, whichever screen
 * sent it.
 */
const heard = (
  client: ProjectsApi,
): Pick<
  ProjectsApi,
  'updateWorkItem' | 'changeWorkItems' | 'restoreFromTrash' | 'restoreWorkItems'
> => ({
  updateWorkItem: async (workspaceId, itemId, input): Promise<ChangedWorkItem> => {
    try {
      const answer = await client.updateWorkItem(workspaceId, itemId, input);
      wroteOwn(itemId, input.expectedUpdatedAt, answer.updatedAt);
      return answer;
    } catch (failure) {
      if (codeOf(failure) === GONE) tookAway(itemId, input.expectedUpdatedAt);
      throw failure;
    }
  },
  changeWorkItems: async (workspaceId, input): Promise<ChangedWorkItems> => {
    const answer = await client.changeWorkItems(workspaceId, input);
    const guards = new Map(input.changes.map((each) => [each.itemId, each.expectedUpdatedAt]));
    for (const result of answer.results)
      if (result.outcome === 'changed')
        wroteOwn(result.itemId, guards.get(result.itemId), result.updatedAt);
      else if (result.outcome === 'refused' && result.error.code === GONE)
        tookAway(result.itemId, guards.get(result.itemId));
    return answer;
  },
  restoreFromTrash: async (...asked): ReturnType<ProjectsApi['restoreFromTrash']> => {
    const answer = await client.restoreFromTrash(...asked);
    broughtBack();
    return answer;
  },
  restoreWorkItems: async (...asked): ReturnType<ProjectsApi['restoreWorkItems']> => {
    const answer = await client.restoreWorkItems(...asked);
    broughtBack();
    return answer;
  },
});

/** The client with every project it makes named in `locale`, unless the caller named one: one per client and language. */
const inLanguage = (client: ProjectsApi, locale: Locale): ProjectsApi => {
  const byLocale = inLanguages.get(client) ?? new Map<Locale, ProjectsApi>();
  inLanguages.set(client, byLocale);
  const known = byLocale.get(locale);
  if (known !== undefined) return known;
  const made: ProjectsApi = {
    ...client,
    ...heard(client),
    createProject: (workspaceId, input) => client.createProject(workspaceId, { locale, ...input }),
  };
  byLocale.set(locale, made);
  return made;
};

export const useProjectsApi = (): ProjectsApi => {
  const source = useApiSource();
  const { locale } = useI18n();
  const client = source.kind === 'given' ? source.api : clientOf(source.http);
  return inLanguage(client, locale);
};

/**
 * Whether the person may change what projects hold (design §6.7): a member makes and edits projects, items and comments; a
 * guest, even one let into projects, only sees them, and the server refuses their writes (`403`). Screens hide what would
 * be refused.
 */
export const useCanEditProjects = (): boolean => useWorkspace().access.kind !== 'guest';

/**
 * The sentence for a failure in the Projects screens. A `403` here is a refusal of the person's right, never a thing hidden
 * from them (what is out of reach answers `404`), so it says why — a guest only reads projects — and is never the shared
 * "no longer available"; everything else is said as anywhere else.
 */
export const useDescribeWorkFailure = (): ((error: unknown) => string) => {
  const describe = useDescribeFailure();
  const { t } = useI18n();
  const guest = !useCanEditProjects();
  return useCallback(
    (error: unknown): string =>
      codeOf(error) === 'FORBIDDEN'
        ? t(guest ? 'projects.failure.guest' : 'projects.failure.forbidden')
        : describe(error),
    [describe, t, guest],
  );
};

/**
 * The people a screen names, by id: the workspace's members as the person's members list has them, and those a project's
 * answers tell (`ProjectDetail.people`, `ProjectOverview.people`), which a guest's members list leaves out since it holds only
 * the people of their conversations. `undefined` while the members load: a former member is not yet known to be one. An id
 * in neither is a former member.
 */
export const knownPeople = (
  members: readonly WorkspaceMember[] | undefined,
  told: readonly User[] | undefined,
): readonly User[] | undefined => {
  if (members === undefined) return undefined;
  const users = members.map((member) => member.user);
  const known = new Set(users.map((user) => user.id));
  return [...users, ...(told ?? []).filter((user) => !known.has(user.id))];
};

/**
 * Who a person field's value is named from in its cell and in the item panel: the people a screen names, and those a
 * project's fields still name who have left (`ProjectDetail.formerPeople`), marked so. No picker offers from it.
 */
export const fieldPeople = (
  members: readonly WorkspaceMember[] | undefined,
  project: Pick<ProjectDetail, 'people' | 'formerPeople'>,
): readonly FieldPerson[] | undefined => {
  const left = (project.formerPeople ?? []).map((person) => ({ ...person, left: true }));
  return knownPeople(members, [...(project.people ?? []), ...left]);
};
