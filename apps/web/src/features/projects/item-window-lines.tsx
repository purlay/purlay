/** The item panel's lines that open a window: how the item repeats (D-521) and the person's own reminders on it (D-522). */
import type { SnapshotItem } from '@purlay/types';
import type { ItemRead } from '../../data/endpoints/projects-item-repeats';
import { ItemReminderLine } from './item-reminders/item-reminder-line';
import { remindedItem } from './item-reminders/reminder-words';
import { ItemRepeatLine } from './item-repeats/item-repeat-line';
import type { ProjectWork, WorkActions } from './views/project-views';

export const ItemWindowLines = ({
  row,
  read,
  work,
  actions,
  canEdit,
}: {
  readonly row: SnapshotItem;
  /** As it was read whole; undefined until then. */
  readonly read: ItemRead | undefined;
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly canEdit: boolean;
}): React.JSX.Element => (
  <>
    <ItemRepeatLine item={read} canEdit={canEdit} onOpen={actions.repeat} />
    {actions.remind === undefined ? null : (
      <ItemReminderLine item={remindedItem(row, work.project)} onOpen={actions.remind} />
    )}
  </>
);
