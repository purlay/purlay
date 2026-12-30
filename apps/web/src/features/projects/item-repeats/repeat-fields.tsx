/**
 * The sentence that is a form (D-521): every so many days, weeks or months, on which weekdays or which day of the month, and the last
 * day; and under it the same in words with the days that come, said as they change.
 */
import { useId } from 'react';
import { ITEM_REPEAT_EVERY_MAX, ITEM_REPEAT_MONTH_DAY_MAX } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { DayField } from '../parts/day-field';
import { segmentLook } from '../parts/density-switch';
import { SegmentTrack } from '../parts/segment-track';
import { FieldError, compactFieldClasses, fieldLabelClasses } from '../parts/work-field';
import { useToday } from '../today';
import { ruleOf, type RepeatField, type RepeatUnit } from './repeat-form';
import { dayWords, rhythmWords, turnsWords, weekdayName } from './repeat-words';
import type { EditedRepeat } from './use-edited-repeat';

const UNITS: readonly RepeatUnit[] = ['day', 'week', 'month'];
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

/** A number of one to three digits, typed. */
const NumberField = ({
  id,
  label,
  value,
  saidId,
  onChange,
}: {
  readonly id?: string;
  /** Its name, where no label stands over it. */
  readonly label?: string;
  readonly value: string;
  /** What is said of it, where it makes no rhythm. */
  readonly saidId: string | null;
  readonly onChange: (value: string) => void;
}): React.JSX.Element => (
  <span className="block w-16 shrink-0">
    <input
      {...(id === undefined ? {} : { id })}
      {...(label === undefined ? {} : { 'aria-label': label })}
      value={value}
      inputMode="numeric"
      autoComplete="off"
      maxLength={3}
      {...(saidId === null ? {} : { 'aria-invalid': true, 'aria-describedby': saidId })}
      onChange={(event) => {
        onChange(event.target.value);
      }}
      className={cn(compactFieldClasses, 'tabular-nums max-phone:h-touch')}
    />
  </span>
);

const Weekdays = ({
  chosen,
  labelId,
  saidId,
  onChange,
}: {
  readonly chosen: readonly number[];
  readonly labelId: string;
  readonly saidId: string | null;
  readonly onChange: (weekdays: readonly number[]) => void;
}): React.JSX.Element => {
  const { locale } = useI18n();
  return (
    <div
      role="group"
      aria-labelledby={labelId}
      {...(saidId === null ? {} : { 'aria-describedby': saidId })}
      className="flex flex-wrap gap-1"
    >
      {WEEKDAYS.map((weekday) => {
        const on = chosen.includes(weekday);
        return (
          <button
            key={weekday}
            type="button"
            aria-pressed={on}
            // The one the focus goes to where none is chosen and one is needed.
            {...(saidId !== null && weekday === 1 ? { 'data-wrong': '' } : {})}
            onClick={() => {
              onChange(on ? chosen.filter((each) => each !== weekday) : [...chosen, weekday]);
            }}
            className={cn(
              'chosen-forced press-icon inline-flex h-primary min-w-12 flex-1 items-center justify-center rounded-md border-hairline text-control transition-colors duration-hover ease-standard max-phone:h-touch max-phone:min-w-touch',
              on
                ? 'border-accent bg-accent-soft font-medium text-accent-text'
                : 'border-field-edge border-b-field-edge-bottom bg-field text-ink-secondary hover:border-field-edge-hover hover:text-ink',
            )}
          >
            {/* Its name is the whole day: a short one is no part of it in every language (Pzt, Pazartesi). */}
            <span aria-hidden="true">{weekdayName(locale, weekday, 'short')}</span>
            <VisuallyHidden>{weekdayName(locale, weekday)}</VisuallyHidden>
          </button>
        );
      })}
    </div>
  );
};

/** What the form says, in words: a rhythm with short months is read here before it is saved, and so is a day that is passed over. */
const InWords = ({
  edited,
  paused,
}: {
  readonly edited: EditedRepeat;
  readonly paused: boolean;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const today = useToday();
  const rule = ruleOf(edited.begun.values.rhythm);
  const { coming, skips } = edited;
  return (
    <div
      // Said as it changes: the days are what a choice does.
      role="status"
      className={cn('mt-5 rounded-row bg-surface-well px-4 py-3', rule === null && 'hidden')}
    >
      {rule === null ? null : (
        <p className="m-0 text-row font-medium text-ink">
          {rhythmWords(t, locale, rule, edited.countedFrom)}
        </p>
      )}
      {coming.length === 0 ? null : (
        <p className="m-0 mt-1 text-control text-ink-secondary">
          {paused
            ? t('projects.itemRepeats.nextResumed', {
                days: dayWords(t, locale, coming[0] ?? today, today),
              })
            : turnsWords(t, locale, coming, today)}
        </p>
      )}
      {skips === null ? null : (
        <p className="m-0 mt-2 text-control text-ink">
          {t('projects.itemRepeats.skips', {
            day: dayWords(t, locale, skips.now, today),
            was: dayWords(t, locale, skips.was, today),
          })}
        </p>
      )}
    </div>
  );
};

export const RepeatFieldset = ({
  edited,
  tried,
  paused,
}: {
  readonly edited: EditedRepeat;
  /** Save was pressed on what makes no rhythm: a field left empty is said then. */
  readonly tried: boolean;
  readonly paused: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  const ids = useId();
  const today = useToday();
  const { values, change } = edited.begun;
  const { rhythm, endsOn } = values;
  const turn = (patch: Partial<typeof rhythm>): void => {
    change({ rhythm: { ...rhythm, ...patch } });
  };
  const said = (field: RepeatField, empty: boolean): string | null =>
    edited.problems.includes(field) && (tried || !empty) ? `${ids}-${field}` : null;
  const everySaid = said('every', rhythm.every === '');
  const daySaid = said('day', rhythm.day === '');
  const weekdaysSaid = said('weekdays', false);
  const endSaid = edited.neverAgain
    ? t('projects.itemRepeats.wrong.neverAgain')
    : edited.refusal?.at === 'endsOn'
      ? edited.refusal.words
      : null;
  const times = Number(rhythm.every);
  return (
    <>
      <div role="group" aria-labelledby={`${ids}-often`}>
        <span id={`${ids}-often`} className={fieldLabelClasses}>
          {t('projects.itemRepeats.howOften')}
        </span>
        <div className="flex flex-wrap items-center gap-2 text-row text-ink">
          <span aria-hidden="true">{t('projects.itemRepeats.every')}</span>
          <NumberField
            label={t('projects.itemRepeats.everyHowMany')}
            value={rhythm.every}
            saidId={everySaid}
            onChange={(every) => {
              turn({ every });
            }}
          />
          <SegmentTrack
            chosen={rhythm.unit}
            role="group"
            aria-label={t('projects.itemRepeats.unit')}
          >
            {UNITS.map((unit) => (
              <button
                key={unit}
                type="button"
                aria-pressed={rhythm.unit === unit}
                onClick={() => {
                  turn({ unit });
                }}
                className={segmentLook(rhythm.unit === unit, 'control', 'touch')}
              >
                {t(`projects.itemRepeats.${times === 1 ? 'unit' : 'units'}.${unit}`)}
              </button>
            ))}
          </SegmentTrack>
        </div>
        {everySaid === null ? null : (
          <FieldError id={everySaid}>
            {t('projects.itemRepeats.wrong.number', { max: ITEM_REPEAT_EVERY_MAX[rhythm.unit] })}
          </FieldError>
        )}
      </div>

      {rhythm.unit !== 'week' ? null : (
        <div>
          <span id={`${ids}-on`} className={fieldLabelClasses}>
            {t('projects.itemRepeats.weekdays')}
          </span>
          <Weekdays
            chosen={rhythm.weekdays}
            labelId={`${ids}-on`}
            saidId={weekdaysSaid}
            onChange={(weekdays) => {
              turn({ weekdays });
            }}
          />
          {weekdaysSaid === null ? null : (
            <FieldError id={weekdaysSaid}>{t('projects.itemRepeats.wrong.weekdays')}</FieldError>
          )}
        </div>
      )}
      {rhythm.unit !== 'month' ? null : (
        <div>
          <label htmlFor={`${ids}-date`} className={fieldLabelClasses}>
            {t('projects.itemRepeats.day')}
          </label>
          <NumberField
            id={`${ids}-date`}
            value={rhythm.day}
            saidId={daySaid}
            onChange={(day) => {
              turn({ day });
            }}
          />
          {daySaid === null ? null : (
            <FieldError id={daySaid}>
              {t('projects.itemRepeats.wrong.number', { max: ITEM_REPEAT_MONTH_DAY_MAX })}
            </FieldError>
          )}
        </div>
      )}

      <label htmlFor={`${ids}-end`} className={fieldLabelClasses}>
        {t('projects.itemRepeats.endsOn')}
      </label>
      <DayField
        id={`${ids}-end`}
        label={t('projects.itemRepeats.endsOn')}
        value={endsOn}
        min={today}
        empty={t('projects.itemRepeats.never')}
        none={t('projects.itemRepeats.never')}
        invalid={endSaid !== null}
        describedBy={endSaid === null ? undefined : `${ids}-end-said`}
        onChange={(day) => {
          change({ endsOn: day });
        }}
      />
      {endSaid === null ? null : <FieldError id={`${ids}-end-said`}>{endSaid}</FieldError>}
      <InWords edited={edited} paused={paused} />
    </>
  );
};
