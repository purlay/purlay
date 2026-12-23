/** An item's due day in the List, in its cell and on a phone's line under the title. */
import { useI18n } from '../../../i18n/i18n-provider';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { daysFrom, shortDay } from '../health-words';
import { WorkGlyph } from '../parts/work-glyph';

/**
 * An item's due day as its cell and a phone's line say it (D-458): a late one in the red beside the clock, so it is not told by
 * colour alone, and to a screen reader with how many days late it is.
 */
export const DueDay = ({
  due,
  late,
  today,
}: {
  readonly due: string;
  readonly late: boolean;
  readonly today: string;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  if (!late) return <span className="text-ink-secondary">{shortDay(locale, due)}</span>;
  const days = t('projects.list.daysOverdue', { count: daysFrom(due, today) });
  return (
    <span className="inline-flex items-center gap-1 font-medium text-pill-red-ink" title={days}>
      <WorkGlyph name="clock" size="xs" />
      {shortDay(locale, due)}
      <VisuallyHidden>{`, ${days}`}</VisuallyHidden>
    </span>
  );
};
