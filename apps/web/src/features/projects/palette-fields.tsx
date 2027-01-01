/**
 * An item's fields in ⌘K (D-531): Status…, Priority…, Assignee… and Labels… go on to their choices in the palette
 * (`PaletteStep`), those of the field's own picker in its order, what the item is now checked. Estimate… opens the panel's field
 * for one item; for the rows chosen it goes on to a value typed into the palette.
 *
 * A choice makes the change the mouse makes. One item's is guarded by the item as it was when its choices were shown, so a value
 * somebody else set meanwhile is not written over; a label put on or taken off leaves the others as they are by then.
 */
import { useRef } from 'react';
import {
  LABELS_PER_ITEM_MAX,
  itemKeyOf,
  labelsWorn,
  type SnapshotItem,
  type WorkItemPriority,
} from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import type { Translate } from '../../i18n/types';
import { StatusGlyph } from '../../ui/status-glyph';
import type { PaletteItem, PaletteStep } from '../palette/rank';
import { readEstimate, timeWords } from './estimate';
import type { FieldActionId, ItemActionRuns } from './item-actions';
import { LabelDot } from './parts/label-chip';
import { assignableMembers } from './parts/person-picker';
import { DOT_TEXT, PRIORITIES_MOST_FIRST, PriorityGlyph, hueOfTone } from './parts/pill';
import { WorkGlyph } from './parts/work-glyph';
import { useStatusMove } from './status-moves';
import { useAssigneeMove } from './views/assignee-move';
import { fieldSave } from './views/cell-saves';
import { wornWith, type ChosenSets, type FieldSets } from './views/chosen-fields';
import type { ProjectWork, WorkActions } from './views/project-views';
import { useSaidSave } from './views/said-save';
import type { DoneMomentPlace } from './views/use-done-moment';

const nothing = (): void => undefined;

type Steps = Partial<Readonly<Record<FieldActionId, PaletteStep>>>;
type Runs = Pick<ItemActionRuns, FieldActionId>;

/** The field actions' runs and, for those that go on to their choices, the choices. */
interface FieldActions {
  readonly runs: Runs;
  readonly steps: Steps;
}

/** What the choices are read from: a project's work, or the little of it that rows of the list over every project have. */
type ChoiceWork = Pick<ProjectWork, 'members' | 'labels' | 'noProject'> & {
  readonly project: Pick<ProjectWork['project'], 'statuses' | 'leadId'>;
};

interface FieldsInput {
  readonly t: Translate;
  readonly work: ChoiceWork;
  readonly me: string;
  /** The items changed, as they are when the palette asks: one, or the rows chosen. */
  readonly items: readonly SnapshotItem[];
  /** Whom it is for, as the field's chip says it: KMY-7, or 2 selected. */
  readonly subject: string;
  readonly sets: FieldSets;
}

type Choice = Pick<PaletteItem, 'id' | 'label' | 'run'> &
  Partial<Pick<PaletteItem, 'tile' | 'avatar' | 'keywords' | 'hint' | 'checked' | 'off'>>;

/** A choice of a step as the palette's row, under the step's heading. */
const rowOf = (heading: string, { checked, ...choice }: Choice): PaletteItem => ({
  ...choice,
  group: 'actions',
  section: { id: 'step', label: heading },
  glyph: 'confirm',
  recency: '',
  after: 'return',
  ...(checked === true ? { checked } : {}),
});

/** The choices of each field, worked out when its step opens. */
const fieldSteps = ({ t, work, me, items, subject, sets }: FieldsInput): Steps => {
  const [only] = items;
  const all = (is: (item: SnapshotItem) => boolean): boolean => items.every(is);
  const step = (title: string, field: string, choices: () => readonly Choice[]): PaletteStep => ({
    title,
    subject,
    // Headed by what is being changed: the one item's title, else the field's name.
    items: (): readonly PaletteItem[] => {
      const heading = items.length === 1 && only !== undefined ? only.title : field;
      return choices().map((choice) => rowOf(heading, choice));
    },
  });
  return {
    'set-status': step(t('projects.menu.setStatus'), t('projects.panel.status'), () =>
      work.project.statuses.map((status) => ({
        id: `status:${status.id}`,
        label: status.name,
        tile: (
          <span className={DOT_TEXT[hueOfTone(status.tone)]}>
            <StatusGlyph shape={status.glyph} size="sm" />
          </span>
        ),
        checked: all((item) => item.statusId === status.id),
        run: (): void => {
          sets.setStatus(status);
        },
      })),
    ),
    'set-priority': step(t('projects.menu.setPriority'), t('projects.panel.priority'), () =>
      PRIORITIES_MOST_FIRST.map((priority: WorkItemPriority) => ({
        id: `priority:${priority}`,
        label: t(`projects.priority.${priority}`),
        tile: <PriorityGlyph priority={priority} />,
        checked: all((item) => item.priority === priority),
        run: (): void => {
          sets.setPriority(priority);
        },
      })),
    ),
    'set-assignee': step(t('projects.menu.setAssignee'), t('projects.panel.assignee'), () => [
      {
        id: 'assignee:nobody',
        label: t('projects.items.nobody'),
        tile: <WorkGlyph name="user" />,
        checked: all((item) => item.assigneeId === null),
        run: (): void => {
          sets.setAssignee(null);
        },
      },
      ...assignableMembers(work.members, me).map(({ user }): Choice => ({
        id: `assignee:${user.id}`,
        label: user.displayName,
        keywords: [user.username],
        avatar: { name: user.displayName, username: user.username },
        ...(user.id === me
          ? { hint: t('sidebar.you') }
          : user.id === work.project.leadId
            ? { hint: t('projects.picker.lead') }
            : {}),
        checked: all((item) => item.assigneeId === user.id),
        run: (): void => {
          sets.setAssignee(user);
        },
      })),
    ]),
    'set-labels': step(t('projects.menu.setLabels'), t('projects.list.column.labels'), () => {
      const worn = items.map((item) => labelsWorn(item, work.labels));
      // One item at its most takes no other: off, with why, as its picker has it. Of several, those at theirs are named after.
      const full = worn.length === 1 && worn.every((each) => each.length >= LABELS_PER_ITEM_MAX);
      return work.labels.map((label): Choice => {
        const on = worn.every((each) => each.some(({ id }) => id === label.id));
        return {
          id: `label:${label.id}`,
          label: label.name,
          tile: <LabelDot hue={hueOfTone(label.tone)} />,
          checked: on,
          ...(full && !on
            ? {
                off: {
                  reason: t('projects.labels.full', { count: LABELS_PER_ITEM_MAX }),
                  said: true,
                },
              }
            : {}),
          run: (): void => {
            sets.setLabel(label, !on);
          },
        };
      });
    }),
  };
};

/**
 * The estimate of the rows chosen (#2939): typed into the palette's field and read by the rule of an item's own (`estimate.ts`),
 * the one row saying what Enter would do, or why the words are no estimate. Nothing typed, or zero, is No estimate.
 */
export const estimateStep = ({
  t,
  items,
  subject,
  setEstimate,
}: Pick<FieldsInput, 't' | 'items' | 'subject'> &
  Pick<ChosenSets, 'setEstimate'>): PaletteStep => ({
  title: t('projects.menu.setEstimate'),
  subject,
  reads: true,
  placeholder: t('projects.menu.estimatePlaceholder'),
  items: (typed = ''): readonly PaletteItem[] => {
    const read = readEstimate(typed);
    const invalid = read === 'unreadable' || read === 'tooLong';
    // An empty field says "No estimate" for all of them: over several that have one, that is asked for, not fallen into.
    const wouldClearUnasked =
      typed.trim() === '' &&
      items.length > 1 &&
      items.some((item) => item.estimateMinutes !== null);
    return [
      {
        ...rowOf(t('projects.panel.estimate'), {
          id: 'estimate',
          label: invalid
            ? t(
                read === 'tooLong'
                  ? 'projects.panel.estimate.tooLong'
                  : 'projects.menu.estimateUnread',
              )
            : read === null
              ? t('projects.list.noEstimate')
              : t('projects.menu.estimateTyped', { value: timeWords(t, read) }),
          tile: <WorkGlyph name="clock" />,
          checked: !invalid && items.every((item) => item.estimateMinutes === read),
          ...(invalid ? { off: { reason: null, said: false }, invalid } : {}),
          ...(wouldClearUnasked ? { held: true } : {}),
          run: (): void => {
            if (!invalid) setEstimate(read);
          },
        }),
        // The words typed are the value, never matched against the row's own.
        always: true,
      },
    ];
  },
});

/** No item in no project wears labels: theirs are not offered there. */
const runsOf = ({ noProject }: Pick<ProjectWork, 'noProject'>): Runs => ({
  'set-status': nothing,
  'set-priority': nothing,
  'set-assignee': nothing,
  ...(noProject ? {} : { 'set-labels': nothing }),
});

/** The fields of the rows chosen, each going on to its choices; the estimate to its typed value. */
export const chosenFieldActions = (
  input: FieldsInput & { readonly sets: ChosenSets },
): FieldActions => ({
  runs: { ...runsOf(input.work), 'set-estimate': nothing },
  steps: {
    ...fieldSteps(input),
    'set-estimate': estimateStep({ ...input, setEstimate: input.sets.setEstimate }),
  },
});

/** One item's fields, as its place holds the changes: `placeOf` where the item is drawn, for the moment that marks work done. */
export const useItemFieldActions = (
  work: ProjectWork,
  actions: WorkActions,
  placeOf: DoneMomentPlace | undefined,
): ((input: {
  readonly item: SnapshotItem;
  readonly me: string;
  /** The project's items as they are when a choice is taken. */
  readonly all: () => readonly SnapshotItem[];
}) => FieldActions) => {
  const { t, locale } = useI18n();
  const moveStatus = useStatusMove(work, actions, actions.change, placeOf);
  const moveAssignee = useAssigneeMove(work, actions);
  const save = useSaidSave(work, actions);
  const latest = useRef(work);
  latest.current = work;
  return ({ item, me, all }) => {
    const now = (): SnapshotItem => all().find((each) => each.id === item.id) ?? item;
    const sets: FieldSets = {
      setStatus: (to): void => {
        const is = now();
        if (is.statusId !== to.id) moveStatus(is, to, undefined, item);
      },
      setPriority: (to): void => {
        const is = now();
        const { labels } = latest.current;
        const made = fieldSave(t, locale, is, { column: 'priority', priority: to }, labels);
        save(is, made, 'priority', undefined, item);
      },
      setAssignee: (to): void => {
        const is = now();
        if (is.assigneeId === (to?.id ?? null)) return;
        const name = to?.displayName ?? t('projects.items.nobody');
        moveAssignee(is, { assigneeId: to?.id ?? null, name }, undefined, item);
      },
      setLabel: (label, on): void => {
        const is = now();
        const { labels } = latest.current;
        const labelIds = wornWith(is, label, on, labels);
        save(is, fieldSave(t, locale, is, { column: 'labels', labelIds }, labels), 'label');
      },
    };
    // An item in no project has no key: its title says which it is.
    const subject = itemKeyOf(work.project.key, item.number) || item.title;
    return {
      runs: {
        ...runsOf(work),
        'set-estimate': (): void => {
          actions.open(item.id, 'estimate');
        },
      },
      steps: fieldSteps({ t, work, me, items: [item], subject, sets }),
    };
  };
};
