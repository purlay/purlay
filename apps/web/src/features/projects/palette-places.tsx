/**
 * What each place of a project's screen publishes to the palette (D-420, `palette-actions.tsx`): a List, a Board and a Timeline
 * publish the item whose row or card had the focus, the items chosen and an item named by its key; the panel its open item (My
 * work's rows are `my-work-palette.tsx`'s).
 * Each builds its actions as its own menus do (`useProjectItemActions`, `useChosenActions`, `useMineActions`), from the runs it
 * already holds, so the palette and the menus do one thing one way.
 */
import { useRef } from 'react';
import { itemKeyOf, type SnapshotItem } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { useAssignMe } from './assign-me';
import {
  WEIGHT,
  headingOf,
  heldItemId,
  numberNamed,
  placeStep,
  usePaletteActions,
  viewSubject,
  type ActionGroup,
} from './palette-actions';
import { chosenFieldActions, useItemFieldActions } from './palette-fields';
import { useCopyItemAddresses, useProjectItemActions } from './parts/item-menu';
import { moveLabelOf, outLabelOf, placesFor } from './parts/move-places';
import type { ChosenChanges } from './views/chosen-changes';
import { chosenSets } from './views/chosen-fields';
import { useChosenActions } from './views/chosen-menu';
import type { ListDrag } from './views/manual-order';
import type { ProjectWork, WorkActions } from './views/project-views';
import type { DoneMomentPlace } from './views/use-done-moment';

/** The attribute a List row, a Board card and a Timeline row or bar carry with their item's id. */
const ITEM_ATTRIBUTE = 'data-item-id';

const nothing = (): void => undefined;

/** What a project's view hands the palette: the runs its context menu already uses. */
interface ProjectViewInput {
  /** A List or Timeline row, or a Board card: what decides whether Open is offered (it is, in both). */
  readonly place: 'row' | 'card';
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly me: string;
  readonly order: ListDrag;
  /** The project's items as they are now, every one of them: what is held, chosen and named is looked for among them. */
  readonly all: () => readonly SnapshotItem[];
  /** The items chosen; the Timeline chooses none. */
  readonly chosen: ReadonlySet<string>;
  readonly moveUnder: (item: SnapshotItem, parent: SnapshotItem | null) => void;
  /** Deletes an item into the trash; absent where the view offers no Delete (the Timeline). */
  readonly onDelete?: (item: SnapshotItem) => void;
  /** What is done to the items chosen, as the view's bar does it; absent where the view chooses none. */
  readonly changes?: ChosenChanges;
  /** Where an item is drawn, for the moment that marks work done there; none plays without it. */
  readonly placeOf?: DoneMomentPlace;
}

/**
 * One project item's actions under its heading, as its menu offers them, Move to… going on to its choices, and its fields, which
 * no menu has (D-531).
 */
const useOneItemGroup = (
  work: ProjectWork,
  actions: WorkActions,
  placeOf: DoneMomentPlace | undefined,
): ((
  input: Omit<ProjectViewInput, 'chosen' | 'changes' | 'place' | 'placeOf' | 'work' | 'actions'> & {
    readonly place: 'row' | 'card' | 'panel';
    readonly onAssignMe: (item: SnapshotItem) => void;
  },
  item: SnapshotItem,
  weight: number,
  found: boolean,
) => ActionGroup) => {
  const { t, locale } = useI18n();
  const actionsOf = useProjectItemActions();
  const copyLinks = useCopyItemAddresses();
  const fieldsOf = useItemFieldActions(work, actions, placeOf);
  return (input, item, weight, found) => {
    const { onDelete, moveUnder } = input;
    const fields = fieldsOf({ item, me: input.me, all: input.all });
    const moveLabel = moveLabelOf(work, t, locale);
    const key = itemKeyOf(work.project.key, item.number);
    return {
      id: `${found ? 'found' : 'item'}:${item.id}`,
      heading: headingOf(t, [key]),
      weight,
      found,
      itemIds: [item.id],
      actions: actionsOf({
        work,
        actions,
        item,
        place: input.place,
        me: input.me,
        order: input.order,
        items: input.all,
        moveLabel,
        onAssignMe: input.onAssignMe,
        onCopyLink: () => {
          copyLinks([{ itemId: item.id, projectId: work.project.id }]);
        },
        // Its picker is the palette's second list here (`steps`).
        onPlace: nothing,
        onDelete:
          onDelete === undefined
            ? undefined
            : (): void => {
                onDelete(item);
              },
        fields: fields.runs,
      }),
      steps: {
        ...fields.steps,
        'move-to-place': placeStep({
          item,
          projectKey: work.project.key,
          title: moveLabel,
          outLabel: outLabelOf(work, t, locale),
          places: () => placesFor(work, input.all(), item),
          onMove: (parent) => {
            moveUnder(item, parent);
          },
        }),
      },
      // What a key found is named by its title too: the key alone does not say which item it is.
      ...(found ? { hints: { open: item.title } } : {}),
    };
  };
};

/** A List's, a Board's or a Timeline's: the item held or the items chosen, and an item named by its key. */
export const useProjectViewActions = (input: ProjectViewInput): void => {
  const { t, locale } = useI18n();
  const onAssignMe = useAssignMe(input.work, input.actions, input.me);
  const oneGroup = useOneItemGroup(input.work, input.actions, input.placeOf);
  const latest = useRef(input.work);
  latest.current = input.work;
  const chosenActions = useChosenActions();
  usePaletteActions((ask) => {
    const { work, chosen, changes } = input;
    const all = input.all();
    const keyOf = (item: SnapshotItem): string => itemKeyOf(work.project.key, item.number);
    const one = { ...input, onAssignMe };
    const groups: ActionGroup[] = [];
    const number = numberNamed(ask.query, work.project.key);
    const named = number === null ? undefined : all.find((item) => item.number === number);
    if (named !== undefined) groups.push(oneGroup(one, named, 0, true));
    const heldId = heldItemId(ask.from, ITEM_ATTRIBUTE);
    const held = heldId !== null && all.some((item) => item.id === heldId) ? heldId : null;
    const subject = viewSubject(held, chosen);
    if (subject === null) return groups;
    const wanted = new Set(subject.ids);
    const items = all.filter((item) => wanted.has(item.id));
    const [only] = items;
    if (only !== undefined && items.length === 1) {
      groups.push(oneGroup(one, only, subject.weight, false));
      return groups;
    }
    if (items.length < 2 || changes === undefined) return groups;
    const heading = headingOf(t, items.map(keyOf));
    const fields = chosenFieldActions({
      t,
      work,
      me: input.me,
      items,
      subject: heading,
      sets: chosenSets({
        t,
        locale,
        items,
        labels: () => latest.current.labels,
        change: changes.change,
      }),
    });
    groups.push({
      id: 'chosen',
      heading,
      weight: subject.weight,
      found: false,
      itemIds: items.map((item) => item.id),
      actions: chosenActions({
        work,
        items,
        me: input.me,
        keyOf,
        bulk: changes.change,
        onDelete: changes.remove,
        fields: fields.runs,
      }),
      steps: fields.steps,
    });
    return groups;
  });
};

/** What the item panel hands the palette: its open item and the runs its menu uses. */
interface PanelInput {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  /** The open item, as the project holds it; none while it is not there (removed meanwhile, or not yet answered). */
  readonly item: SnapshotItem | undefined;
  readonly me: string;
  readonly order: ListDrag;
  readonly moveUnder: (item: SnapshotItem, parent: SnapshotItem | null) => void;
  readonly onDelete: () => void;
  /** The panel's own status, for the moment that marks work done there. */
  readonly placeOf: DoneMomentPlace;
}

/** The panel's: its open item, surest where the focus was in the panel, else the subject when nothing surer is. */
export const usePanelActions = (input: PanelInput): void => {
  const onAssignMe = useAssignMe(input.work, input.actions, input.me);
  const oneGroup = useOneItemGroup(input.work, input.actions, input.placeOf);
  usePaletteActions((ask) => {
    const { item } = input;
    if (item === undefined) return [];
    const inPanel = ask.from?.closest('[data-item-panel]') != null;
    return [
      oneGroup(
        {
          ...input,
          place: 'panel',
          onAssignMe,
          all: () => input.work.allItems ?? input.work.items,
        },
        item,
        inPanel ? WEIGHT.held : WEIGHT.open,
        false,
      ),
    ];
  });
};
