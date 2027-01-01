/**
 * The item keys pressed on one of several chosen (D-531): each is for them all, never for that one alone. I and a digit change
 * them at once, D opens the day picker at the row, and W, P, A, L and G open ⌘K on the field's choices (G on a typed value),
 * which the bar has not all of (labels) nor always in sight ("⋯").
 *
 * The choice of rows stays, and the focus goes back to the row the key was pressed on.
 */
import { useRef, useState } from 'react';
import type { SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { boxInView, type MenuAnchor } from '../../../ui/menu';
import { useStepDoor } from '../../shell/overlay';
import { useSingleKeys } from '../../shortcuts/single-keys-context';
import type { FieldActionId } from '../item-actions';
import { itemKeyFrom, pressOf, type ItemField } from '../keys';
import { headingOf } from '../palette-actions';
import { chosenFieldActions } from '../palette-fields';
import { BulkDuePicker } from '../parts/bulk-due-picker';
import { ContextAnchor, contextTrigger } from '../parts/item-context-menu';
import { useWorkToast } from '../parts/work-toast';
import type { ChosenChanges } from './chosen-changes';
import { assignChosenToMe, chosenSets } from './chosen-fields';
import type { ProjectWork } from './project-views';

/** The field's action in ⌘K, whose choices its key opens. */
export const ACTION_OF = {
  status: 'set-status',
  priority: 'set-priority',
  assignee: 'set-assignee',
  labels: 'set-labels',
  estimate: 'set-estimate',
} as const satisfies Readonly<Record<ItemField, FieldActionId>>;

export interface ChosenKeys {
  /** Whether the press was an item key on one of several chosen, whatever came of it: no other key's then. */
  readonly press: (
    event: React.KeyboardEvent,
    /** The row or the card the key was pressed on. */
    at: HTMLElement,
    itemId: string,
    place: 'row' | 'card',
  ) => boolean;
  /** What a key opened at its row, drawn by the view. */
  readonly picker: React.ReactNode;
}

interface DueAsk {
  readonly n: number;
  readonly at: HTMLElement;
  readonly box: MenuAnchor;
}

/**
 * The keys themselves, over rows of one project or of several (#2386): what a digit and a field's letter do is the caller's.
 */
export const useItemKeysOfChosen = ({
  editable,
  me,
  selected,
  changes: { items, change },
  context,
  onDigit,
  onField,
}: {
  readonly editable: boolean;
  readonly me: string;
  readonly selected: ReadonlySet<string>;
  readonly changes: Pick<ChosenChanges, 'items' | 'change'>;
  /** The labels and the members as they are when the change is made. */
  readonly context: () => Pick<ProjectWork, 'labels' | 'members'>;
  /** What a digit does to them, by its place from 0. */
  readonly onDigit: (index: number) => void;
  readonly onField: (field: ItemField) => void;
}): ChosenKeys => {
  const { t, locale } = useI18n();
  const { allowed } = useSingleKeys();
  const [due, setDue] = useState<DueAsk | null>(null);
  const sets = chosenSets({ t, locale, items, work: context, change });

  return {
    press: (event, at, itemId, place): boolean => {
      if (!editable || items.length < 2 || !selected.has(itemId)) return false;
      const asked = itemKeyFrom(pressOf(event), place, allowed);
      // Carried together too, by the Board the cards stand on.
      if (asked === null || asked.kind === 'new-item') return false;
      if (asked.kind === 'step' || asked.kind === 'carry') return false;
      event.preventDefault();
      if (asked.kind === 'assign-me') assignChosenToMe(t, change, items, me, context().members);
      else if (asked.kind === 'status') onDigit(asked.index);
      else if (asked.kind === 'due')
        setDue((was) => ({ n: (was?.n ?? 0) + 1, at, box: boxInView(at) }));
      else onField(asked.field);
      return true;
    },
    picker:
      due === null || items.length < 2 ? null : (
        <ContextAnchor box={due.box}>
          <BulkDuePicker
            key={due.n}
            onDue={sets.setDue}
            trigger={contextTrigger(t('projects.bulk.due'))}
            from={{
              asked: due.n,
              more: () => due.at,
            }}
          />
        </ContextAnchor>
      ),
  };
};

export const useChosenKeys = ({
  work,
  me,
  selected,
  changes,
  onDigit,
}: {
  readonly work: ProjectWork;
  readonly me: string;
  readonly selected: ReadonlySet<string>;
  readonly changes: ChosenChanges;
  /** What a digit does to them where it is no status (a Board by another field), by its place from 0. */
  readonly onDigit?: (items: readonly SnapshotItem[], index: number) => void;
}): ChosenKeys => {
  const { t, locale } = useI18n();
  const { show } = useWorkToast();
  const openStep = useStepDoor();
  const latest = useRef(work);
  latest.current = work;
  const { items, change } = changes;
  const sets = chosenSets({ t, locale, items, work: () => latest.current, change });

  const digit = (index: number): void => {
    if (onDigit !== undefined) {
      onDigit(items, index);
      return;
    }
    const to = work.project.statuses[index];
    if (to !== undefined) sets.setStatus(to);
  };
  const openField = (field: ItemField): void => {
    if (field === 'labels' && work.labels.length === 0) {
      // Items in no project wear none at all: the key is nobody's there, as in their panel.
      if (!work.noProject)
        show({
          message: t('projects.menu.noLabelsYet'),
          detail: t('projects.menu.makeLabelFirst'),
          tag: 'chosen-key',
        });
      return;
    }
    const subject = headingOf(
      t,
      items.map((item) => item.title),
    );
    const step = chosenFieldActions({ t, work, me, items, subject, sets }).steps[ACTION_OF[field]];
    if (step !== undefined) openStep?.(step);
  };

  return useItemKeysOfChosen({
    editable: work.rights.edit,
    me,
    selected,
    changes,
    context: () => latest.current,
    onDigit: digit,
    onField: openField,
  });
};
