/**
 * A Board column's work-in-progress limit (approved Board design v1, variant A; D-396): the line under its head that meters
 * its cards against the limit and says where it stands in words, and the small card its menu's WIP limit… opens to set the
 * limit, from 1 to 99, and whether a full column only warns or refuses one card more.
 */
import * as Popover from '@radix-ui/react-popover';
import { useId, useRef, useState } from 'react';
import { WIP_LIMIT_MAX, WIP_LIMIT_MIN, type WipMode } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import type { Hue } from '../parts/pill';
import { WorkButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import { workMenuContentClasses } from '../parts/work-menu';
import { COLUMN_HEAD } from './column-hues';
import type { WipState } from './wip-meter';

/** Past this many places the meter is one bar: a segment each would be thinner than a hairline in a column. */
const SEGMENTS_MAX = 12;

/** A place of the meter, by the hue of its column: empty, the badge's edge; filled, its words' colour. */
const PLACE: Readonly<Record<Hue, { readonly empty: string; readonly filled: string }>> = {
  red: { empty: 'bg-pill-red-edge', filled: 'bg-pill-red-ink' },
  amber: { empty: 'bg-pill-amber-edge', filled: 'bg-pill-amber-ink' },
  green: { empty: 'bg-pill-green-edge', filled: 'bg-pill-green-ink' },
  blue: { empty: 'bg-pill-blue-edge', filled: 'bg-pill-blue-ink' },
  violet: { empty: 'bg-pill-violet-edge', filled: 'bg-pill-violet-ink' },
  neutral: { empty: 'bg-pill-neutral-edge', filled: 'bg-pill-neutral-ink' },
  teal: { empty: 'bg-pill-teal-edge', filled: 'bg-pill-teal-ink' },
  pink: { empty: 'bg-pill-pink-edge', filled: 'bg-pill-pink-ink' },
};

/** Whether the column's state is a warning (amber), a refusal (red), or neither. */
const severityOf = (wip: WipState): 'warn' | 'refuse' | null => {
  if (wip.level === 'over') return wip.mode === 'hard' ? 'refuse' : 'warn';
  if (wip.level === 'at') return wip.mode === 'hard' ? 'refuse' : null;
  if (wip.level === 'last') return 'warn';
  return null;
};

/** The words of a state that needs an eye, on the white of the table so they read on every hue (pairs.ts). */
const SEVERITY = {
  warn: 'rounded-1 bg-table-surface px-1 text-pill-amber-ink',
  refuse: 'rounded-1 bg-table-surface px-1 text-pill-red-ink',
} as const;

/**
 * The count's badge in the head when the column has a limit: its cards and its limit (`3/4`), amber past a warning limit,
 * red at or past a refusing one, as the design draws it: the hue's tint and edge, apart from the solid badge `null` keeps (D-400).
 */
export const wipCountLook = (wip: WipState | null): string | null => {
  if (wip === null) return null;
  if (wip.mode === 'hard' && (wip.level === 'at' || wip.level === 'over'))
    return 'bg-pill-red-bg text-pill-red-ink inset-ring inset-ring-pill-red-edge';
  if (wip.mode === 'soft' && wip.level === 'over')
    return 'bg-pill-amber-bg text-pill-amber-ink inset-ring inset-ring-pill-amber-edge';
  return null;
};

/** The meter: a place per card the limit holds, filled by the cards; one bar where the limit is large. */
const Meter = ({ wip, hue }: { readonly wip: WipState; readonly hue: Hue }): React.JSX.Element => {
  const { t } = useI18n();
  const severity = severityOf(wip);
  // Within the limit the hue's own fill (red once a refusing limit is reached); past it, the places over it in the warning's
  // amber, or red for a refusing limit lowered below its count.
  const filled = severity === 'refuse' ? 'bg-pill-red-ink' : PLACE[hue].filled;
  const past = wip.mode === 'hard' ? 'bg-pill-red-ink' : 'bg-pill-amber-dot';
  const places = Math.max(wip.limit, wip.count);
  return (
    <span
      role="meter"
      aria-valuemin={0}
      // Past its limit the count is the most it holds, so the value stays within the range a meter has.
      aria-valuemax={Math.max(wip.limit, wip.count)}
      aria-valuenow={wip.count}
      aria-label={t(
        wip.mode === 'hard' ? 'projects.board.wip.meterHard' : 'projects.board.wip.meterSoft',
        {
          count: wip.count,
          limit: wip.limit,
        },
      )}
      className="flex h-1 min-w-0 flex-1 gap-0-5"
    >
      {places > SEGMENTS_MAX ? (
        <span className={cn('relative h-1 flex-1 overflow-hidden rounded-pill', PLACE[hue].empty)}>
          <span
            className={cn(
              'absolute inset-y-0 left-0 rounded-pill',
              wip.level === 'over' ? past : filled,
            )}
            style={{ width: `${String(Math.min(100, (wip.count / wip.limit) * 100))}%` }}
          />
        </span>
      ) : (
        Array.from({ length: places }, (_, at) => (
          <span
            key={at}
            className={cn(
              'h-1 flex-1 rounded-pill',
              at >= wip.count ? PLACE[hue].empty : at >= wip.limit ? past : filled,
            )}
          />
        ))
      )}
    </span>
  );
};

/** The state in words beside the meter: never its colour alone. */
const StateWords = ({ wip }: { readonly wip: WipState }): React.JSX.Element => {
  const { t } = useI18n();
  const severity = severityOf(wip);
  const words =
    wip.level === 'over'
      ? t('projects.board.wip.over', { count: wip.count - wip.limit })
      : wip.level === 'at'
        ? t('projects.board.wip.at')
        : wip.level === 'last'
          ? t('projects.board.wip.last')
          : t('projects.board.wip.room', { count: wip.count, limit: wip.limit });
  const glyph = wip.level === 'over' ? 'alert' : severity === 'refuse' ? 'lock' : null;
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 font-medium whitespace-nowrap',
        severity === null ? 'text-ink-secondary' : SEVERITY[severity],
      )}
    >
      {glyph === null ? null : <WorkGlyph name={glyph} size="xs" />}
      {words}
    </span>
  );
};

/**
 * The head's third line on a Board where some column has a limit: held empty in a column without one, so every column's
 * cards start at one height, as the second line is.
 */
export const WipLine = ({
  wip,
  hue,
}: {
  readonly wip: WipState | null;
  readonly hue: Hue;
}): React.JSX.Element => (
  <div className={cn(COLUMN_HEAD.third, 'text-fine-loose tabular-nums')}>
    {wip === null ? null : (
      <>
        <Meter wip={wip} hue={hue} />
        <StateWords wip={wip} />
      </>
    )}
  </div>
);

const MODES = [
  { mode: 'soft', words: 'projects.board.wip.soft', hint: 'projects.board.wip.softHint' },
  { mode: 'hard', words: 'projects.board.wip.hard', hint: 'projects.board.wip.hardHint' },
] as const satisfies readonly {
  readonly mode: WipMode;
  readonly words: string;
  readonly hint: string;
}[];

/** A whole number from 1 to 99, as the server takes a limit; anything else is no limit to send. */
const limitOf = (typed: string): number | null => {
  if (!/^\d+$/.test(typed.trim())) return null;
  const limit = Number(typed.trim());
  return limit >= WIP_LIMIT_MIN && limit <= WIP_LIMIT_MAX ? limit : null;
};

/** What the card's Save or Clear limit sends: a limit and its mode, or none. */
export type WipChoice =
  { readonly wipLimit: number; readonly wipMode: WipMode } | { readonly wipLimit: null };

/**
 * The card WIP limit… opens beside the column's menu button: the limit typed (none until given), the mode as two choices said
 * with what each does, Save, and Clear limit when there is one. Enter saves; Escape and a click away leave it as it was.
 */
export const WipLimitCard = ({
  open,
  onOpenChange,
  status,
  limit,
  mode,
  onChoose,
  children,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** The status's name, which the card is labelled by. */
  readonly status: string;
  readonly limit: number | null;
  readonly mode: WipMode;
  readonly onChoose: (choice: WipChoice) => void;
  /** What the card is placed against: the column's buttons. */
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Anchor asChild>{children}</Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={4}
          collisionPadding={8}
          aria-label={t('projects.board.wip.dialog', { status })}
          className={cn(workMenuContentClasses, 'w-menu p-3')}
        >
          {/* Mounted afresh each time it opens, so it starts from the status as it is now. */}
          <WipLimitForm limit={limit} mode={mode} onChoose={onChoose} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};

const WipLimitForm = ({
  limit,
  mode,
  onChoose,
}: {
  readonly limit: number | null;
  readonly mode: WipMode;
  readonly onChoose: (choice: WipChoice) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const [typed, setTyped] = useState(limit === null ? '' : String(limit));
  const [chosen, setChosen] = useState<WipMode>(mode);
  const [wrong, setWrong] = useState(false);
  const modeButtons = useRef<(HTMLButtonElement | null)[]>([]);
  const fieldId = useId();
  const errorId = useId();
  const legendId = useId();
  const hintId = useId();
  const save = (): void => {
    const wanted = limitOf(typed);
    if (wanted === null) {
      setWrong(true);
      return;
    }
    onChoose({ wipLimit: wanted, wipMode: chosen });
  };
  return (
    <form
      // Its own words for a limit out of range, never the browser's bubble.
      noValidate
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <p className="m-0 text-control font-semibold text-ink">{t('projects.board.wip.heading')}</p>
      <div className="flex items-center gap-3">
        <label htmlFor={fieldId} className="text-control text-ink-secondary">
          {t('projects.board.wip.limit')}
        </label>
        <input
          id={fieldId}
          type="number"
          inputMode="numeric"
          min={WIP_LIMIT_MIN}
          max={WIP_LIMIT_MAX}
          step={1}
          value={typed}
          placeholder={t('projects.board.wip.none')}
          // The field is what the menu's choice asked for: it takes the focus when the card opens.
          autoFocus
          {...(wrong ? { 'aria-invalid': true, 'aria-describedby': errorId } : {})}
          onChange={(event) => {
            setTyped(event.target.value);
            setWrong(false);
          }}
          className="h-small w-16 rounded-md border-hairline border-field-edge border-b-field-edge-bottom bg-field px-2 text-control text-ink tabular-nums outline-none hover:border-field-edge-hover hover:border-b-field-edge-bottom focus:border-accent focus:bg-table-surface focus:shadow-input-focus aria-invalid:border-danger max-phone:h-touch"
        />
      </div>
      {wrong ? (
        <p id={errorId} className="m-0 text-fine-loose text-danger-text">
          {t('projects.board.wip.invalid')}
        </p>
      ) : null}
      <div className="flex flex-col gap-1">
        <span id={legendId} className="text-pill-small text-ink-tertiary">
          {t('projects.board.wip.mode')}
        </span>
        <div
          role="radiogroup"
          aria-labelledby={legendId}
          aria-describedby={hintId}
          className="flex gap-0-5 rounded-2 bg-surface-well p-0-5"
        >
          {MODES.map((each, at) => (
            <button
              key={each.mode}
              ref={(element) => {
                modeButtons.current[at] = element;
              }}
              type="button"
              role="radio"
              aria-checked={chosen === each.mode}
              // One stop for the pair, the arrows between them, as a radio group is walked.
              tabIndex={chosen === each.mode ? 0 : -1}
              onClick={() => {
                setChosen(each.mode);
              }}
              onKeyDown={(event) => {
                if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key))
                  return;
                event.preventDefault();
                const other = MODES[1 - at];
                if (other === undefined) return;
                setChosen(other.mode);
                modeButtons.current[1 - at]?.focus();
              }}
              className={cn(
                'flex h-small flex-1 items-center justify-center rounded-1 px-2 text-control font-medium max-phone:h-touch',
                chosen === each.mode
                  ? 'bg-table-surface text-ink shadow-work-card inset-ring inset-ring-button-edge'
                  : 'text-ink-secondary hover:text-ink',
              )}
            >
              {t(each.words)}
            </button>
          ))}
        </div>
        <p id={hintId} className="m-0 text-fine-loose text-ink-tertiary">
          {t(MODES.find((each) => each.mode === chosen)?.hint ?? 'projects.board.wip.softHint')}
        </p>
      </div>
      <div className="flex items-center justify-end gap-1">
        {limit === null ? null : (
          <WorkButton
            tier="ghost"
            height="small"
            phone="touch"
            onClick={() => {
              onChoose({ wipLimit: null });
            }}
          >
            {t('projects.board.wip.clear')}
          </WorkButton>
        )}
        <WorkButton tier="primary" height="small" phone="touch" type="submit">
          {t('projects.board.wip.save')}
        </WorkButton>
      </div>
    </form>
  );
};
