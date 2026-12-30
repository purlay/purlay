/**
 * The item panel's line for the person's own reminders on it (D-522): the soonest and how many more, a button that opens Remind me.
 * Without one there is no line. A guest has theirs too, and one on a finished item is shown, so that it can be taken away.
 */
import type { ItemReminder } from '@purlay/types';
import { ItemWindowLine } from '../item-window-line';
import { lineWords, type RemindedItem } from './reminder-words';
import { useItemReminders, useSaying } from './use-item-reminders';

const hasOne = (
  reminders: readonly ItemReminder[] | undefined,
): reminders is readonly [ItemReminder, ...ItemReminder[]] =>
  reminders !== undefined && reminders.length > 0;

export const ItemReminderLine = ({
  item,
  onOpen,
}: {
  readonly item: RemindedItem;
  readonly onOpen: (itemId: string) => void;
}): React.JSX.Element | null => {
  const saying = useSaying();
  const { data } = useItemReminders(item);
  return hasOne(data) ? (
    <ItemWindowLine
      glyph="reminder"
      label={saying.t('projects.itemReminders.label')}
      words={lineWords(saying, data, item)}
      onOpen={() => {
        onOpen(item.id);
      }}
    />
  ) : null;
};
