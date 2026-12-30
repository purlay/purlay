/**
 * The Due date of the bar for chosen rows (`selection-bar.tsx`), the List's and My work's: the product's day picker
 * (`day-picker.tsx`, UX §13), as an item's own due date is picked, a pick or No date sent at once to every chosen row. The rows'
 * days differ, so none is shown chosen. A note may say first whom the change reaches (My work: everyone on the items' projects).
 */
import { useI18n } from '../../../i18n/i18n-provider';
import { useToday } from '../today';
import { DayPicker } from './day-picker';
import type { FromMore } from './selection-actions';

export const BulkDuePicker = ({
  onDue,
  note,

  trigger,
  from,
}: {
  readonly onDue: (day: string | null) => void;

  readonly note?: string;
  /** Its button on the bar, or what it opens beside: from "⋯", or at the chosen row its key was pressed on (D-531). */
  readonly trigger: React.ReactElement;
  readonly from?: Pick<FromMore, 'asked' | 'more'> | undefined;
}): React.JSX.Element => {
  const { t } = useI18n();
  const today = useToday();
  return (
    <DayPicker
      label={t('projects.bulk.due')}
      today={today}
      onChange={onDue}

      {...(note === undefined ? {} : { note })}
      {...(from === undefined ? {} : { returnTo: from.more })}
      {...(from?.asked === undefined ? {} : { asked: from.asked })}
      trigger={trigger}
    />
  );
};
