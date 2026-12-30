/** The reminders the person has on an item, each with when it comes or why it does not, and with its Remove. */
import { useId, useState } from 'react';
import type { ItemReminder } from '@purlay/types';
import { WorkIconButton } from '../parts/work-button';
import { FieldError } from '../parts/work-field';
import { WorkGlyph } from '../parts/work-glyph';
import { useWorkToast } from '../parts/work-toast';
import { askedWords, standingWords, type RemindedItem, type Saying } from './reminder-words';
import { useReminderWrites } from './use-item-reminders';

export const SetReminders = ({
  item,
  set,
  saying,
  onRemoved,
}: {
  readonly item: RemindedItem;
  readonly set: readonly ItemReminder[];
  readonly saying: Saying;
  /** The row that held the focus has gone. */
  readonly onRemoved: () => void;
}): React.JSX.Element | null => {
  const { t } = saying;
  const { show } = useWorkToast();
  const { remove } = useReminderWrites(item.id);
  const headingId = useId();
  const [removing, setRemoving] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const takeAway = async (reminder: ItemReminder): Promise<void> => {
    setRemoving(reminder.id);
    setRefusal(null);
    const refused = await remove(reminder);
    setRemoving(null);
    setRefusal(refused);
    if (refused !== null) return;
    onRemoved();
    show({ glyph: 'reminder', message: t('projects.itemReminders.done.removed') });
  };
  if (set.length === 0 && refusal === null) return null;
  return (
    <section aria-labelledby={headingId} className="mt-4">
      <h3 id={headingId} className="m-0 mb-2 text-control font-medium text-ink">
        {t('projects.itemReminders.yours')}
      </h3>
      <ul role="list" className="m-0 flex list-none flex-col gap-1 p-0">
        {set.map((reminder) => {
          const asked = askedWords(saying, reminder);
          const standing = standingWords(saying, reminder, item);
          return (
            <li
              key={reminder.id}
              className="flex min-h-touch items-center gap-3 rounded-row bg-surface-well py-1 pr-2 pl-3"
            >
              <WorkGlyph name="reminder" size="sm" className="shrink-0 text-ink-tertiary" />
              <span className="min-w-0 flex-1 text-control wrap-anywhere">
                <span className="block text-ink">{asked}</span>
                {standing === null ? null : (
                  <span className="block text-ink-secondary">{standing}</span>
                )}
              </span>
              <WorkIconButton
                glyph="close"
                glyphSize="sm"
                label={t('projects.itemReminders.remove', { reminder: asked })}
                aria-disabled={removing !== null || undefined}
                onClick={() => {
                  if (removing === null) void takeAway(reminder);
                }}
              />
            </li>
          );
        })}
      </ul>
      {refusal === null ? null : <FieldError>{refusal}</FieldError>}
    </section>
  );
};
