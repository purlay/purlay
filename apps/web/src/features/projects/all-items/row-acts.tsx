/**
 * A row's item keys in the list over every project (#2386), a project List row's own (`keys.ts`, D-531), and its menu
 * (`row-menu.tsx`): on the chosen rows where the row is one of several chosen, else on that row alone.
 *
 * What means something in one project alone is not here: L says where labels are changed. A row here has no cells to edit in,
 * so a field's key on one row opens that field in its panel (D-531).
 *
 * A held finger on a phone chooses the row, as on a project's List (D-415, D-417): the bar is then the way to the actions.
 */
import type { ProjectDetail, SnapshotItem, WorkItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useSession } from '../../session/session';
import { useStepDoor } from '../../shell/overlay';
import { useSingleKeys } from '../../shortcuts/single-keys-context';
import { itemKeyFrom, pressOf, type ItemField } from '../keys';
import { NO_PROJECT_ID } from '../no-project';
import { headingOf } from '../palette-actions';
import { chosenFieldActions } from '../palette-fields';
import { useWorkToast } from '../parts/work-toast';
import type { ChangeChosen } from '../views/bulk-changes';
import { ACTION_OF, useItemKeysOfChosen } from '../views/chosen-keys';
import { assignChosenToMe, chosenSets } from '../views/chosen-fields';
import type { PanelAsk, ProjectWork } from '../views/project-views';
import type { ItemRowRuns } from './chosen-rows';
import type { ItemActs } from './item-acts';
import { useRowMenu } from './row-menu';

const KEY_TOAST = 'all-items:key';

export interface ItemRowActs extends ItemRowRuns {
  /** An item key on the row itself; the event is taken where it was one. */
  readonly fieldKey: (event: React.KeyboardEvent<HTMLElement>, item: WorkItem) => void;
  readonly contextMenu: (event: React.MouseEvent<HTMLElement>, item: WorkItem) => void;
  readonly pointerDown: (event: React.PointerEvent<HTMLElement>, itemId: string) => void;
}

interface KeysInput {
  /** Whether the person changes items at all: a guest reads (D-556). */
  readonly choosable: boolean;
  readonly chosen: ReadonlySet<string>;
  readonly acts: ItemActs;
  readonly onOpen: (itemId: string, what?: PanelAsk) => void;
}

/** What the keys on rows do: a status is its project's, and labels are changed in the project's own List. */
const useFieldsOfRows = ({
  changes,
  ground: { projectOf, statusesOf },
  members,
}: ItemActs): {
  readonly digit: (rows: readonly SnapshotItem[], change: ChangeChosen, index: number) => void;
  readonly labelsElsewhere: (rows: readonly SnapshotItem[]) => void;
  /** The chosen rows' field, gone on to its choices in the palette. */
  readonly openChoices: (field: ItemField) => void;
  readonly context: () => Pick<ProjectWork, 'labels' | 'members'>;
} => {
  const { t, locale } = useI18n();
  const { user } = useSession();
  const { show } = useWorkToast();
  const openStep = useStepDoor();
  const context = (): Pick<ProjectWork, 'labels' | 'members'> => ({ labels: [], members });
  const say = (message: string): void => {
    show({ message, tag: KEY_TOAST });
  };
  /** The one project of these rows, for its statuses; none where they take none, which is said. */
  const oneProjectOf = (rows: readonly SnapshotItem[]): ProjectDetail | undefined => {
    const of = statusesOf(rows);
    if ('project' in of) return of.project;
    say(of.off);
    return undefined;
  };
  const labelsElsewhere = (rows: readonly SnapshotItem[]): void => {
    // One of no project wears no labels: the key is nobody's there (D-531).
    if (rows.some((row) => projectOf(row.id)?.id !== NO_PROJECT_ID))
      say(t('projects.allItems.key.labels'));
  };
  return {
    context,
    labelsElsewhere,
    digit: (rows, change, index): void => {
      const to = oneProjectOf(rows)?.statuses[index];
      // On one row, the status it has already says nothing, as on a project's List.
      if (to === undefined || (rows.length === 1 && rows[0]?.statusId === to.id)) return;
      chosenSets({ t, locale, items: rows, work: context, change }).setStatus(to);
    },
    openChoices: (field): void => {
      const rows = changes.items;
      if (field === 'labels') {
        labelsElsewhere(rows);
        return;
      }
      const project = field === 'status' ? oneProjectOf(rows) : undefined;
      if (field === 'status' && project === undefined) return;
      const step = chosenFieldActions({
        t,
        work: {
          project: { statuses: project?.statuses ?? [], leadId: project?.leadId ?? null },
          members,
          labels: [],
          noProject: false,
        },
        me: user.id,
        items: rows,
        subject: headingOf(
          t,
          rows.map((row) => row.title),
        ),
        sets: chosenSets({ t, locale, items: rows, work: context, change: changes.change }),
      }).steps[ACTION_OF[field]];
      if (step !== undefined) openStep?.(step);
    },
  };
};

const useRowKeys = ({
  choosable,
  chosen,
  acts,
  onOpen,
}: KeysInput): { readonly press: ItemRowActs['fieldKey']; readonly picker: React.ReactNode } => {
  const { t } = useI18n();
  const { user } = useSession();
  const { allowed } = useSingleKeys();
  const { show } = useWorkToast();
  const { ground, members, changes, changeOne } = acts;
  const fields = useFieldsOfRows(acts);
  const chosenKeys = useItemKeysOfChosen({
    editable: choosable,
    me: user.id,
    selected: chosen,
    changes,
    context: fields.context,
    onDigit: (index) => {
      fields.digit(changes.items, changes.change, index);
    },
    onField: fields.openChoices,
  });
  const oneKey = (event: React.KeyboardEvent<HTMLElement>, item: WorkItem): void => {
    const row = acts.rowOf(item);
    const asked = itemKeyFrom(pressOf(event), 'row', allowed);
    // A person who may not change it has no item keys there, as on a project's List.
    if (asked === null || !choosable || ground.projectOf(row.id)?.archivedAt != null) return;
    if (asked.kind === 'new-item' || asked.kind === 'step' || asked.kind === 'carry') return;
    event.preventDefault();
    if (asked.kind === 'status') fields.digit([row], changeOne, asked.index);
    else if (asked.kind === 'due') onOpen(item.id, 'due');
    else if (asked.kind === 'field' && asked.field === 'labels') fields.labelsElsewhere([row]);
    else if (asked.kind === 'field') onOpen(item.id, asked.field);
    else if (row.assigneeId !== user.id) assignChosenToMe(t, changeOne, [row], user.id, members);
  };
  /** Where none of the several chosen takes a change, an item key on one says why, as the bar does; whether it did. */
  const saidByAll = (event: React.KeyboardEvent<HTMLElement>, item: WorkItem): boolean => {
    if (!choosable || chosen.size < 2 || !chosen.has(item.id)) return false;
    const why = acts.noneTakesIt(changes.items);
    const asked = itemKeyFrom(pressOf(event), 'row', allowed);
    if (why === undefined || asked === null || asked.kind === 'new-item') return false;
    if (asked.kind === 'step' || asked.kind === 'carry') return false;
    event.preventDefault();
    show({ message: why, tag: KEY_TOAST });
    return true;
  };
  return {
    press: (event, item): void => {
      if (saidByAll(event, item)) return;
      if (!chosenKeys.press(event, event.currentTarget, item.id, 'row')) oneKey(event, item);
    },
    // The due day of several opens at the row.
    picker: chosenKeys.picker,
  };
};

export const useRowActs = ({
  runs,
  items,
  ...input
}: KeysInput & {
  readonly runs: ItemRowRuns;
  readonly items: readonly WorkItem[];
}): { readonly runs: ItemRowActs; readonly layer: React.ReactNode } => {
  const keys = useRowKeys(input);
  const menu = useRowMenu({ ...input, items, focusRow: runs.focusRow });
  return {
    runs: {
      ...runs,
      menuUnder: (element, item): void => {
        menu.openUnder(element, item.id);
      },
      contextMenu: (event, item): void => {
        runs.hold.contextMenu(event);
        if (!event.defaultPrevented) menu.contextMenu(event, item.id);
      },
      pointerDown: (event, itemId): void => {
        menu.pointerDown(event);
        runs.hold.pointerDown(event, itemId);
      },
      fieldKey: keys.press,
    },
    layer: (
      <>
        {keys.picker}
        {menu.drawn}
      </>
    ),
  };
};
