/**
 * What the List's sorts read beyond the items (D-432): titles and names in the screen's language, a status's place in the
 * project's order, a person's name, and the project's own fields with their options' order (D-457, F6). One object for as long
 * as those are the same, so a tree built under it is not built again for a render that changed none of them.
 */
import { useRef } from 'react';
import type { ProjectDetail, ProjectField, SortContext, WorkspaceMember } from '@purlay/types';

/** The context of a project's sorts: its statuses in their order, the workspace's people by name, the project's fields. */
export const sortContextOf = (
  compareTitles: (a: string, b: string) => number,
  statuses: ProjectDetail['statuses'],
  members: readonly WorkspaceMember[],
  fields: readonly ProjectField[],
): SortContext => {
  const place = new Map(statuses.map((status, at) => [status.id, at]));
  const names = new Map(members.map((member) => [member.user.id, member.user.displayName]));
  return {
    compareTitles,
    statusPlace: (statusId) => place.get(statusId),
    nameOf: (personId) => names.get(personId),
    fields,
  };
};

/**
 * The statuses' order, the people's names and the fields as one string: what decides whether the context is still the same. A
 * field's name is not in it (no sort reads it); its kind and its options' order are, as a select sorts in that order.
 */
const keyOf = (
  statuses: ProjectDetail['statuses'],
  members: readonly WorkspaceMember[],
  fields: readonly ProjectField[],
): string =>
  JSON.stringify([
    statuses.map((status) => status.id),
    members.map((member) => [member.user.id, member.user.displayName]),
    fields.map((field) => [
      field.id,
      field.kind,
      'options' in field ? field.options.map((option) => option.id) : null,
    ]),
  ]);

/** `sortContextOf`, the same object while the collator, the statuses' order, the names and the fields are the same. */
export const useSortContext = (
  collator: Intl.Collator,
  statuses: ProjectDetail['statuses'],
  members: readonly WorkspaceMember[],
  fields: readonly ProjectField[],
): SortContext => {
  const held = useRef<{
    statuses: ProjectDetail['statuses'];
    members: readonly WorkspaceMember[];
    fields: readonly ProjectField[];
    key: string;
    collator: Intl.Collator;
    context: SortContext;
  } | null>(null);
  const last = held.current;
  // The same lists as last render: nothing to compare (the key costs ~10 µs a render for 200 people, measured).
  if (
    last?.statuses === statuses &&
    last.members === members &&
    last.fields === fields &&
    last.collator === collator
  )
    return last.context;
  const key = keyOf(statuses, members, fields);
  // A new project object with the same statuses, people and fields keeps the context, and every tree built on it.
  held.current =
    last?.key === key && last.collator === collator
      ? { ...last, statuses, members, fields }
      : {
          statuses,
          members,
          fields,
          key,
          collator,
          context: sortContextOf(collator.compare, statuses, members, fields),
        };
  return held.current.context;
};
