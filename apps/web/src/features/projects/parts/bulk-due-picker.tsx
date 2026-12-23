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
  waiting = false,
  trigger,
  from,
}: {
  readonly onDue: (day: string | null) => void;
  /** While a change of the chosen rows runs: it does not open, its button keeping the focus. */
  readonly waiting?: boolean;
  readonly note?: string;
  /** Its button on the bar, or what it opens beside from "⋯". */
  readonly trigger: React.ReactElement;
  readonly from?: FromMore | undefined;
}): React.JSX.Element => {
  const { t } = useI18n();
  const today = useToday();
  return (
    <DayPicker
      label={t('projects.bulk.due')}
      today={today}
      onChange={onDue}
      waiting={waiting}
      {...(note === undefined ? {} : { note })}
      {...(from === undefined ? {} : { returnTo: from.more })}
      {...(from?.asked === undefined ? {} : { asked: from.asked })}
      trigger={trigger}
    />
  );
};
