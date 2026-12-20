/**
 * The Due date of the bar for chosen rows (`selection-bar.tsx`), the List's and My work's: the product's day picker
 * (`day-picker.tsx`, UX §13), as an item's own due date is picked, a pick or No date sent at once to every chosen row. The rows'
 * days differ, so none is shown chosen. A note may say first whom the change reaches (My work: everyone on the items' projects).
 */
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { useToday } from '../today';
import { DayPicker } from './day-picker';
import { BAR_ACTION, OPEN_PRESSED } from './selection-bar';
import { WorkButton } from './work-button';

export const BulkDuePicker = ({
  onDue,
  note,
  waiting = false,
  className,
}: {
  readonly onDue: (day: string | null) => void;
  /** While a change of the chosen rows runs: it says so and does not open, keeping the focus. */
  readonly waiting?: boolean;
  readonly note?: string;
  readonly className?: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  const today = useToday();
  return (
    <DayPicker
      label={t('projects.bulk.due')}
      today={today}
      onChange={onDue}
      waiting={waiting}
      withinWindow
      {...(note === undefined ? {} : { note })}
      trigger={
        <WorkButton
          tier="ghost"
          glyph="calendar"
          phone="touch"
          aria-disabled={waiting}
          className={cn(OPEN_PRESSED, BAR_ACTION, className)}
        >
          {t('projects.bulk.due')}
        </WorkButton>
      }
    />
  );
};
