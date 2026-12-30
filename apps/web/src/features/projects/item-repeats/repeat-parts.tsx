/** What the window of an item that repeats says beside its form (D-521): where it stands, what is made each time, and whose copy that is. */
import type { ItemRepeatSummary, ItemTemplateLeft, User } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { leftWords } from '../item-templates/template-words';
import { Face } from '../parts/face';
import { WorkGlyph, type WorkGlyphName } from '../parts/work-glyph';
import { useToday } from '../today';
import { useWorkspaceDays } from '../workspace-days';
import { dueWords, withWords, type Makes } from './repeat-makes';
import { namedDay, refusalWords } from './repeat-words';

/** A line that needs the person's eye: a pause, an end, a day it could not be made on. */
export const StandingNote = ({
  glyph,
  children,
}: {
  readonly glyph: WorkGlyphName;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <p
    role="status"
    className="m-0 mt-3 flex items-start gap-2 rounded-row bg-pill-amber-bg px-3 py-2 text-note text-pill-amber-ink"
  >
    <WorkGlyph name={glyph} size="sm" className="mt-hair shrink-0" />
    <span className="min-w-0 flex-1">{children}</span>
  </p>
);

/** Where it stands: why it was not made the last time and what to do about it; that it is paused; that it is over. */
export const Standing = ({
  repeat,
  mayChange,
}: {
  readonly repeat: Pick<ItemRepeatSummary, 'refusal' | 'pausedAt' | 'nextOn' | 'endsOn'>;
  /** What to do about an end is said to who may do it. */
  readonly mayChange: boolean;
}): React.JSX.Element | null => {
  const { t, locale } = useI18n();
  const { dayOf } = useWorkspaceDays();
  const today = useToday();
  const named = (day: string): string => namedDay(locale, day, today);
  const { refusal, pausedAt, nextOn, endsOn } = repeat;
  if (pausedAt !== null)
    return (
      <StandingNote glyph="pause">
        {t('projects.itemRepeats.paused', { day: named(dayOf(pausedAt)) })}
      </StandingNote>
    );
  if (refusal !== null)
    return (
      <StandingNote glyph="alert">
        {[
          t('projects.itemRepeats.notMade', {
            day: named(nextOn !== null && nextOn <= today ? nextOn : dayOf(refusal.at)),
          }),
          refusalWords(t, refusal.reason),
          t('projects.itemRepeats.triedAgain'),
        ].join(' ')}
      </StandingNote>
    );
  if (nextOn === null && endsOn !== null)
    return (
      <StandingNote glyph="calendar">
        {t(mayChange ? 'projects.itemRepeats.ended' : 'projects.itemRepeats.endedReadOnly', {
          day: named(endsOn),
        })}
      </StandingNote>
    );
  return null;
};

const Line = ({
  mark,
  children,
}: {
  readonly mark: React.ReactNode;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <li className="flex items-start gap-2 text-control text-ink-secondary">
    <span className="inline-grid size-5 shrink-0 place-items-center">{mark}</span>
    <span className="min-w-0 wrap-anywhere">{children}</span>
  </li>
);

/** Whom it is given to, when it is due, what comes along, and that it is a copy. */
export const WhatIsMade = ({
  makes,
  left,
  people,
}: {
  readonly makes: Makes;
  /** What the copy it keeps names that the project no longer has; null for one that keeps none yet. */
  readonly left: readonly ItemTemplateLeft[] | null;
  readonly people: readonly User[];
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const assignee = people.find(({ id }) => id === makes.assigneeId);
  const along = withWords(t, locale, makes);
  const gone = left === null ? null : leftWords(t, locale, left);
  const quiet = (glyph: WorkGlyphName): React.JSX.Element => (
    <WorkGlyph name={glyph} size="sm" className="text-ink-tertiary" />
  );
  return (
    <section>
      <h3 className="m-0 mt-6 mb-3 border-t-hairline border-table-divider pt-4 text-control font-semibold text-ink">
        {t('projects.itemRepeats.makes')}
      </h3>
      <ul role="list" className="m-0 flex list-none flex-col gap-2 p-0">
        <Line
          mark={
            assignee === undefined ? (
              quiet('user')
            ) : (
              <Face name={assignee.displayName} username={assignee.username} size="xs" />
            )
          }
        >
          {assignee !== undefined
            ? t('projects.itemRepeats.givenTo', { name: assignee.displayName })
            : t(
                makes.assigneeId === null
                  ? 'projects.itemRepeats.givenToNobody'
                  : 'projects.items.assignedFormer',
              )}
        </Line>
        <Line mark={quiet('calendar')}>{dueWords(t, makes)}</Line>
        {along === null ? null : <Line mark={quiet('sub')}>{along}</Line>}
        <Line mark={quiet('copy')}>
          {t(left === null ? 'projects.itemRepeats.copyNew' : 'projects.itemRepeats.copyKept')}
        </Line>
        <Line mark={quiet('repeat')}>{t('projects.itemRepeats.evenIfOpen')}</Line>
      </ul>
      {gone === null ? null : <p className="m-0 mt-3 text-control text-ink-secondary">{gone}</p>}
    </section>
  );
};
