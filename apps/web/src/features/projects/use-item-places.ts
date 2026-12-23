/** Where the item panel's item (`item-panel.tsx`) may go in its project: what its Stage and its Move under… list. */
import { useMemo, useState } from 'react';
import type { SnapshotItem } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { allowedParents, noContainerWords, placesInPlanOrder, type Place } from './project-work';
import type { ProjectWork } from './views/project-views';

const NO_PLACES: readonly Place[] = [];

/** Where an item may go: the items it may go under, and the same as a picker lists them. */
interface Placing {
  readonly parents: readonly SnapshotItem[];
  readonly places: readonly Place[];
}

export interface ItemPlaces {
  /** Whether the project has stages. */
  readonly staged: boolean;
  /** The way out of every item: No stage in a project with stages, the top of the project in one without. */
  readonly outLabel: string;
  /** What a picker lists: empty until one has opened. */
  readonly listed: readonly Place[];
  /** Whether the item may go under any other. */
  readonly anywhere: () => boolean;
  readonly placeById: (id: string) => SnapshotItem | undefined;
  /** A picker opened: its places are worked out, and stay so. */
  readonly ask: () => void;
  /** Whether Move under… is open. */
  readonly placing: boolean;
  readonly setPlacing: (placing: boolean) => void;
}

export const useItemPlaces = (work: ProjectWork, row: SnapshotItem | undefined): ItemPlaces => {
  const { t, locale } = useI18n();
  // Worked out the first time something asks (a picker opening, More's Move under…), as the item menu and the bulk bar do: two
  // walks of every item, done on each opening of the panel for pickers that were closed.
  const placesOf = useMemo(() => {
    let made: Placing | null = null;
    return (): Placing => {
      if (made !== null) return made;
      const parents =
        row === undefined || work.noProject !== undefined
          ? []
          : allowedParents(work.project, work.items, row);
      made = { parents, places: placesInPlanOrder(work.project, work.items, parents) };
      return made;
    };
  }, [row, work.project, work.items, work.noProject]);
  const staged = work.project.types.some((type) => type.contains);
  const [placing, setPlacing] = useState(false);
  // Once a picker has opened, its places stay worked out: a list emptied as it closes would shrink during its closing motion.
  const [asked, setAsked] = useState(false);
  if (placing && !asked) setAsked(true);
  return {
    staged,
    outLabel: staged
      ? noContainerWords(
          t,
          locale,
          work.project.types.find((type) => type.contains),
        )
      : t('projects.panel.parent.none'),
    listed: asked ? placesOf().places : NO_PLACES,
    anywhere: () => placesOf().parents.length > 0,
    placeById: (id) => placesOf().places.find((place) => place.item.id === id)?.item,
    ask: (): void => {
      setAsked(true);
    },
    placing,
    setPlacing,
  };
};
