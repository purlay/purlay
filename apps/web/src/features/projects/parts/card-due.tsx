/**
 * A Board card's due day (Board design v1, card anatomy): an open item past its day is a red badge with the days late in its
 * name, one due today an amber badge saying Today, one due within three days its weekday in the card's ink, a later one its
 * day in the quiet ink. A finished item's day is only a day. Who may change it gets a button that opens the day picker; a
 * reader the same words, still.
 */
import { forwardRef } from 'react';
import type { Locale } from '../../../i18n/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { daysFrom, shortDay } from '../health-words';
import { WorkGlyph } from './work-glyph';

/** How far within the days to come a due day is still near enough to name by its weekday. */
const SOON_DAYS = 3;

export type DueState =
  | { readonly kind: 'late'; readonly days: number }
  | { readonly kind: 'today' }
  | { readonly kind: 'soon' }
  | { readonly kind: 'later' };

/** What a due day says on a card, from the workspace's today; a finished item's is only a day. */
export const dueState = (dueOn: string, today: string, open: boolean): DueState => {
  if (!open) return { kind: 'later' };
  const left = daysFrom(today, dueOn);
  if (left < 0) return { kind: 'late', days: -left };
  if (left === 0) return { kind: 'today' };
  return left <= SOON_DAYS ? { kind: 'soon' } : { kind: 'later' };
};

const weekdayFormats = new Map<Locale, Intl.DateTimeFormat>();

/**
 * "Mon 14", "Pzt 14": a near day by its weekday, then its date, read as UTC so no zone moves it. Put together from its parts,
 * since a browser's own order for the pair differs ("14 Mon" in Chrome's English).
 */
const weekdayDay = (locale: Locale, day: string): string => {
  let format = weekdayFormats.get(locale);
  if (format === undefined) {
    format = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', timeZone: 'UTC' });
    weekdayFormats.set(locale, format);
  }
  const [year = 1970, month = 1, date = 1] = day.split('-').map(Number);
  const parts = format.formatToParts(Date.UTC(year, month - 1, date));
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((each) => each.type === type)?.value ?? '';
  return `${part('weekday')} ${part('day')}`;
};

/** The due day's words as the card shows them, and as its name and its button say them. */
export const useDueWords = (): ((
  dueOn: string,
  state: DueState,
) => { readonly shown: string; readonly said: string }) => {
  const { t, locale } = useI18n();
  return (dueOn, state) => {
    const day = shortDay(locale, dueOn);
    if (state.kind === 'late')
      return { shown: day, said: `${day}, ${t('projects.board.cardLate', { count: state.days })}` };
    if (state.kind === 'today') {
      const today = t('projects.board.dueToday');
      return { shown: today, said: today };
    }
    // Said as its date: a weekday alone leaves a screen reader to count the days.
    return { shown: state.kind === 'soon' ? weekdayDay(locale, dueOn) : day, said: day };
  };
};

const LOOK: Readonly<Record<DueState['kind'], string>> = {
  late: 'bg-pill-red-bg px-2 text-pill-red-ink inset-ring inset-ring-pill-red-edge font-medium',
  today:
    'bg-pill-amber-bg px-2 text-pill-amber-ink inset-ring inset-ring-pill-amber-edge font-medium',
  // A quiet day has no fill: its glyph lines up with the key's and the foot's glyphs, its padding only for the hover's.
  soon: 'px-1 text-ink-secondary font-medium first:-ml-1',
  later: 'px-1 text-ink-tertiary first:-ml-1',
};

interface DueChipProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  readonly dueOn: string;
  readonly state: DueState;
  /** A button that opens the day picker (the picker wraps it); otherwise the words alone. */
  readonly editable: boolean;
}

export const DueChip = forwardRef<HTMLButtonElement, DueChipProps>(
  ({ dueOn, state, editable, className, ...rest }, ref) => {
    const { t } = useI18n();
    const words = useDueWords()(dueOn, state);
    const look = cn(
      'inline-flex h-pill-sm shrink-0 items-center gap-1 rounded-1 text-fine whitespace-nowrap tabular-nums',
      LOOK[state.kind],
      className,
    );
    const glyph = <WorkGlyph name={state.kind === 'late' ? 'alert' : 'calendar'} size="xs" />;
    if (!editable)
      return (
        <span data-card-due={state.kind} className={look}>
          {glyph}
          {words.shown}
        </span>
      );
    return (
      <button
        {...rest}
        ref={ref}
        type="button"
        // Not a stop of its own: the card is the board's one stop, D and its menu the keys' way to its due day.
        tabIndex={-1}
        data-card-due={state.kind}
        aria-label={t('projects.board.dueOf', { words: words.said })}
        className={cn(
          look,
          // A finger's 44 on a phone, over the foot's own height, so the card keeps its rows.
          'relative cursor-pointer transition-colors duration-hover ease-standard max-phone:after:absolute max-phone:after:inset-x-0 max-phone:after:top-1/2 max-phone:after:h-touch max-phone:after:-translate-y-1/2',
          (state.kind === 'soon' || state.kind === 'later') &&
            'hover:bg-button-hover hover:text-ink',
          state.kind === 'late' && 'hover:shadow-pill-hover',
          state.kind === 'today' && 'hover:shadow-pill-hover',
        )}
      >
        {glyph}
        {words.shown}
      </button>
    );
  },
);
DueChip.displayName = 'DueChip';
