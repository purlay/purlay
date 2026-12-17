/**
 * What the List's sorts read beyond the items (D-432): titles and names in the screen's language, a status's place in the
 * project's order, and a person's name. One object for as long as those are the same, so a tree built under it is not built again
 * for a render that changed none of them.
 */
import { useRef } from 'react';
import type { ProjectDetail, SortContext, WorkspaceMember } from '@purlay/types';

/** The context of a project's sorts: its statuses in their order, the workspace's people by name. */
export const sortContextOf = (
  compareTitles: (a: string, b: string) => number,
  statuses: ProjectDetail['statuses'],
  members: readonly WorkspaceMember[],
): SortContext => {
  const place = new Map(statuses.map((status, at) => [status.id, at]));
  const names = new Map(members.map((member) => [member.user.id, member.user.displayName]));
  return {
    compareTitles,
    statusPlace: (statusId) => place.get(statusId),
    nameOf: (personId) => names.get(personId),
  };
};

/** The statuses' order and the people's names as one string: what decides whether the context is still the same. */
const keyOf = (statuses: ProjectDetail['statuses'], members: readonly WorkspaceMember[]): string =>
  JSON.stringify([
    statuses.map((status) => status.id),
    members.map((member) => [member.user.id, member.user.displayName]),
  ]);

/** `sortContextOf`, the same object while the collator, the statuses' order and the names are the same. */
export const useSortContext = (
  collator: Intl.Collator,
  statuses: ProjectDetail['statuses'],
  members: readonly WorkspaceMember[],
): SortContext => {
  const held = useRef<{
    statuses: ProjectDetail['statuses'];
    members: readonly WorkspaceMember[];
    key: string;
    collator: Intl.Collator;
    context: SortContext;
  } | null>(null);
  const last = held.current;
  // The same lists as last render: nothing to compare (the key costs ~10 µs a render for 200 people, measured).
  if (last?.statuses === statuses && last.members === members && last.collator === collator)
    return last.context;
  const key = keyOf(statuses, members);
  // A new project object with the same statuses and people keeps the context, and every tree built on it.
  held.current =
    last?.key === key && last.collator === collator
      ? { ...last, statuses, members }
      : {
          statuses,
          members,
          key,
          collator,
          context: sortContextOf(collator.compare, statuses, members),
        };
  return held.current.context;
};
