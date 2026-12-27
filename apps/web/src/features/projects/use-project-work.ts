/** What every view of a project and its panel draw from (`ProjectWork`): the same object while nothing they draw has changed. */
import { useMemo } from 'react';
import type { SnapshotItem } from '@purlay/types';
import type { Blocking } from './blocking';
import type { ProjectHeld } from './project-source';
import type { WorkRights } from './project-work';
import type { Narrowing } from './use-narrowing';
import type { ProjectPeople } from './use-project-people';
import type { RowNotes } from './use-row-notes';
import type { ScreenChanges } from './use-screen-changes';
import type { ProjectWork } from './views/project-views';

export type OpenWork = ProjectWork & {
  /** Every item of the project, whatever the search and the filter leave. */
  readonly allItems: readonly SnapshotItem[];
};

/** None until the project and its items are read. */
export const useProjectWork = ({
  noProject,
  held: { project, items: allItems, labels, fields, links, linkedItems },
  narrowing: { items, finding },
  people: { asMembers },
  blocking: { blockedBy, blocks },
  changing: { changes, movingBack },
  notes: { notes },
  rights,
  today,
}: {
  readonly noProject: boolean;
  readonly held: ProjectHeld;
  readonly narrowing: Narrowing;
  readonly people: ProjectPeople;
  readonly blocking: Blocking;
  readonly changing: ScreenChanges;
  readonly notes: RowNotes;
  readonly rights: WorkRights;
  readonly today: string;
}): OpenWork | null =>
  useMemo(
    () =>
      project === undefined || items === undefined
        ? null
        : {
            project,
            items,
            allItems: allItems ?? items,
            finding,
            members: asMembers ?? [],
            today,
            rights,
            notes,
            movingBack,
            changes,
            ...(noProject ? { noProject: { changes } } : {}),
            blockedBy,
            blocks,
            links,
            linkedItems,
            labels,
            fields,
          },
    [
      project,
      items,
      allItems,
      finding,
      asMembers,
      today,
      rights,
      notes,
      movingBack,
      noProject,
      changes,
      blockedBy,
      blocks,
      links,
      linkedItems,
      labels,
      fields,
    ],
  );
