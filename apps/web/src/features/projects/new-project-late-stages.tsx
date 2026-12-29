/**
 * Staged delivery's stages fall due at fixed days from the start: said before the project is made when some would fall after its
 * due date, silently past it otherwise, the project green while its plan cannot be met (G0c UX-H3).
 */
import { STAGED_DELIVERY_STAGE_DUE_DAYS } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { shortDay } from './health-words';
import { WorkGlyph } from './parts/work-glyph';

/** The day `days` after `day`, both ISO dates, counted in whole UTC days so no clock change moves it. */
const dayAfter = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export const LateStages = ({
  start,
  due,
}: {
  readonly start: string | null;
  readonly due: string | null;
}): React.JSX.Element | null => {
  const { t, locale } = useI18n();
  if (start === null || due === null) return null;
  const late = STAGED_DELIVERY_STAGE_DUE_DAYS.map((days) => dayAfter(start, days)).filter(
    (stageDue) => stageDue > due,
  );
  const last = late.at(-1);
  if (last === undefined) return null;
  return (
    <p
      role="status"
      className="mt-4 flex items-start gap-2 rounded-row bg-pill-amber-bg px-3 py-2 text-note text-pill-amber-ink"
    >
      <WorkGlyph name="calendar" size="sm" className="mt-hair shrink-0" />
      {t('projects.newProject.stagesAfterDue', {
        count: late.length,
        date: shortDay(locale, last),
      })}
    </p>
  );
};
