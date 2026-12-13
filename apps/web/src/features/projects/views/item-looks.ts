/**
 * What the time views (Timeline, Calendar) read off the project to draw an item: its status's hue, glyph and name, who has it,
 * and its key. Each is a function made once per project, so a bar or a chip that holds it is not drawn again because of it.
 */
import { useCallback, useMemo } from 'react';
import { itemKeyOf, type SnapshotItem } from '@purlay/types';
import type { StatusShape } from '../../../ui/status-glyph';
import { hueOfTone } from '../parts/pill';
import type { CardPerson } from './timeline-card';
import type { BarHue } from './timeline-look';
import type { ProjectWork } from './project-views';

export interface StatusLook {
  readonly hue: BarHue;
  readonly shape: StatusShape;
  readonly name: string;
}

const NO_STATUS: StatusLook = { hue: 'neutral', shape: 'dashed', name: '' };

export const useItemLooks = (
  work: Pick<ProjectWork, 'project' | 'members'>,
): {
  readonly statusOf: (statusId: string) => StatusLook;
  readonly personOf: (userId: string | null) => CardPerson | null;
  readonly keyOf: (item: SnapshotItem) => string;
} => {
  const { project, members } = work;
  const looks = useMemo(
    () =>
      new Map(
        project.statuses.map((status): [string, StatusLook] => [
          status.id,
          { hue: hueOfTone(status.tone), shape: status.glyph, name: status.name },
        ]),
      ),
    [project.statuses],
  );
  const statusOf = useCallback((statusId: string) => looks.get(statusId) ?? NO_STATUS, [looks]);
  const people = useMemo(
    () =>
      new Map(
        members.map((member): [string, CardPerson] => [
          member.user.id,
          { name: member.user.displayName, username: member.user.username },
        ]),
      ),
    [members],
  );
  const personOf = useCallback(
    (userId: string | null) => (userId === null ? null : (people.get(userId) ?? null)),
    [people],
  );
  const keyOf = useCallback(
    (item: SnapshotItem) => itemKeyOf(project.key, item.number),
    [project.key],
  );
  return { statusOf, personOf, keyOf };
};
