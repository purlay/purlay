/** New item's due day, and what is said under it where the template starts the item later (D-516). */
import { forwardRef, useId } from 'react';
import { useI18n } from '../../i18n/i18n-provider';
import { shortDay } from './health-words';
import { DayPicker } from './parts/day-picker';
import { PickerField, SelectButton } from './parts/item-pickers';
import { FieldError } from './parts/work-field';
import { WorkGlyph } from './parts/work-glyph';

export const NewItemDue = forwardRef<
  HTMLButtonElement,
  {
    readonly dueOn: string | null;
    readonly today: string;
    /** The template's start day, where the due day is before it. */
    readonly startsOn: string | null;
    readonly onChange: (day: string | null) => void;
  }
>(({ dueOn, today, startsOn, onChange }, ref) => {
  const { t, locale } = useI18n();
  const saidId = useId();
  const day = dueOn === null ? t('projects.day.none') : shortDay(locale, dueOn);
  return (
    <PickerField label={t('projects.panel.due')}>
      <DayPicker
        label={t('projects.panel.due')}
        value={dueOn}
        today={today}
        onChange={onChange}
        trigger={
          <SelectButton
            ref={ref}
            glyph={<WorkGlyph name="calendar" size="sm" />}
            aria-label={`${t('projects.panel.due')}: ${day}`}
            {...(startsOn === null ? {} : { 'aria-describedby': saidId })}
          >
            {dueOn === null ? (
              <span className="text-ink-tertiary">{day}</span>
            ) : (
              <span className="tabular-nums">{day}</span>
            )}
          </SelectButton>
        }
      />
      {startsOn === null ? null : (
        <FieldError id={saidId}>
          {t('projects.itemTemplates.startsOn', { day: shortDay(locale, startsOn) })}
        </FieldError>
      )}
    </PickerField>
  );
});
NewItemDue.displayName = 'NewItemDue';
