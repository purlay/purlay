/**
 * The people a project's screen knows: the workspace's members, and those the project names besides. A guest's members list holds
 * only the people of their conversations, and the project's answer names the rest (its leads and assignees), so they are read by
 * name and not as former members.
 */
import { useCallback, useMemo } from 'react';
import type { ProjectDetail, User, WorkspaceMember } from '@purlay/types';
import { useMembers } from '../../data/queries';
import { useWorkspace } from '../shell/workspace';
import { knownPeople } from './projects-api';

export interface ProjectPeople {
  /** The workspace's members as they are read; none until then. */
  readonly members: readonly WorkspaceMember[] | undefined;
  /** Everyone the screen knows; none until the members are read. */
  readonly known: readonly User[] | undefined;
  /** The same people as members, which the views draw them as. */
  readonly asMembers: readonly WorkspaceMember[] | undefined;
  readonly nameOf: (userId: string) => string | null;
}

export const useProjectPeople = (project: ProjectDetail | undefined): ProjectPeople => {
  const { workspace } = useWorkspace();
  const members = useMembers(workspace.id).data;
  const known = useMemo(() => knownPeople(members, project?.people), [members, project]);
  const asMembers = useMemo((): readonly WorkspaceMember[] | undefined => {
    if (known === undefined || members === undefined) return undefined;
    const told = known.slice(members.length);
    return [
      ...members,
      ...told.map((user): WorkspaceMember => ({
        user,
        role: 'member',
        joinedAt: project?.createdAt ?? '',
        profile: { title: null, timeZone: null, status: null },
      })),
    ];
  }, [known, members, project]);
  const nameOf = useCallback(
    (userId: string): string | null =>
      known?.find((person) => person.id === userId)?.displayName ?? null,
    [known],
  );
  return { members, known, asMembers, nameOf };
};
