/**
 * A Board column's head, inside its well (D-418, amending D-402): the status's glyph, name and count on its pill, as the
 * List's group heads draw them, and what of it needs an eye on a line under it; then Add item and the column's menu,
 * which also folds the column (D-418: the head's own Collapse gave its room to the name), renames the status, gives it another of the eight tones and sets its work-in-progress limit (D-396),
 * metered on a third line. A column by person is grey, and its menu changes no status.
 */
import { useEffect, useRef, useState } from 'react';
import { PROJECT_SHAPE_NAME_MAX, STATUS_TONES } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { timeWords } from '../estimate';
import { Face } from '../parts/face';
import { LabelDot } from '../parts/label-chip';
import {
  DOT_TEXT,
  PriorityGlyph,
  hueOfTone,
  pillLook,
  priorityGroupLook,
  priorityHue,
  type Hue,
  type StatusTone,
} from '../parts/pill';
import { StatusGlyph } from '../../../ui/status-glyph';
import { WorkIconButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import {
  WorkMenu,
  WorkMenuChoice,
  WorkMenuItem,
  WorkMenuSeparator,
  WorkMenuSub,
} from '../parts/work-menu';
import { ManageLabelsItem } from '../labels/manage-labels-item';
import type { BoardLane } from './board-lanes';
import { COLUMN_HEAD, COLUMN_HUE } from './column-hues';
import type { ColumnChange } from './column-change';
import { estimateHours, type ColumnSummary } from './column-summary';
import { WipLimitCard, WipLine, wipCountLook } from './board-wip';
import type { WipState } from './wip-meter';
import type { ProjectWork } from './project-views';
import { lookOf } from './row-parts';

/**
 * A column's hue: its status's tone, its priority's (D-458; none's grey), its label's or its option's; a person's column, No label
 * and Empty are grey.
 */
export const laneHue = (work: ProjectWork, lane: BoardLane): Hue => {
  if (lane.kind === 'status') return lookOf(work, lane.status.id).hue;
  if (lane.kind === 'priority') return lane.id === 'none' ? 'neutral' : priorityHue(lane.id);
  const toned = lane.kind === 'option' ? lane.option : lane.kind === 'label' ? lane.label : null;
  return toned === null ? 'neutral' : hueOfTone(toned.tone);
};

/** A column head's pill: the List's group pill in the column's hue; a priority's as the List's priority group draws it. */
const columnPillLook = (lane: BoardLane, hue: Hue): string =>
  lane.kind === 'priority' && lane.id !== 'none'
    ? priorityGroupLook(lane.id)
    : pillLook(hue, 'group');

/** The tones' names in the Colour menu, by tone. */
const TONE_WORDS = {
  neutral: 'projects.board.tone.neutral',
  blue: 'projects.board.tone.blue',
  violet: 'projects.board.tone.violet',
  green: 'projects.board.tone.green',
  amber: 'projects.board.tone.amber',
  red: 'projects.board.tone.red',
  teal: 'projects.board.tone.teal',
  pink: 'projects.board.tone.pink',
} as const satisfies Record<StatusTone, string>;

/** A count as its words: the cards, or the cards and the limit (`3/4`) under a work-in-progress limit. */
const countWords = (
  format: { number: (value: number) => string },
  count: number,
  wip: WipState | null,
): string =>
  wip === null ? format.number(count) : `${format.number(wip.count)}/${format.number(wip.limit)}`;

/**
 * The count in a column head's pill, as the List's group pill holds its count (D-418, amending D-400's badge beside the name):
 * the pill's own words, tabular; a passed limit keeps its solid amber or red badge (`wipCountLook`), inside the pill.
 */
const PillCount = ({
  count,
  wip,
}: {
  readonly count: number;
  readonly wip: WipState | null;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const warned = wipCountLook(wip);
  return (
    <span
      data-column-count=""
      {...(wip === null
        ? {}
        : { title: t('projects.board.wip.countTitle', { count: wip.count, limit: wip.limit }) })}
      className={
        warned === null
          ? 'shrink-0 tabular-nums'
          : cn(
              'inline-flex h-count-s min-w-count-s shrink-0 items-center justify-center rounded-pill px-1 text-pill-small font-medium tabular-nums',
              warned,
            )
      }
    >
      {countWords(format, count, wip)}
    </span>
  );
};

/**
 * A folded column's count, on a solid badge in its hue (D-400): the strip has no pill to hold it. With a work-in-progress
 * limit it is the cards and the limit (`3/4`), amber or red where the limit is passed (`wipCountLook`).
 */
export const ColumnCount = ({
  hue,
  count,
  wip = null,
}: {
  readonly hue: Hue;
  readonly count: number;
  readonly wip?: WipState | null;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const warned = wipCountLook(wip);
  return (
    <span
      {...(wip === null
        ? {}
        : { title: t('projects.board.wip.countTitle', { count: wip.count, limit: wip.limit }) })}
      className={cn(
        'inline-flex h-count-s min-w-count-s shrink-0 items-center justify-center rounded-pill px-1 text-pill-small font-medium tabular-nums',
        warned ?? COLUMN_HUE[hue].count,
      )}
    >
      {countWords(format, count, wip)}
    </span>
  );
};

/**
 * A column's mark: its status's glyph, the person's face (nobody's: a person's outline), a priority's bars as the List's group
 * head draws them (urgent's "!", none's nothing), or a label's or an option's dot in its tone (No label's and Empty's in the
 * neutral one), as the List's cell marks an option (D-458).
 */
export const ColumnMark = ({
  work,
  lane,
}: {
  readonly work: ProjectWork;
  readonly lane: BoardLane;
}): React.JSX.Element | null => {
  if (lane.kind === 'status') return <StatusGlyph shape={lookOf(work, lane.status.id).shape} />;
  if (lane.kind === 'priority') {
    if (lane.id === 'urgent') return <span aria-hidden="true">!</span>;
    return lane.id === 'none' ? null : (
      <PriorityGlyph priority={lane.id} hue={laneHue(work, lane)} />
    );
  }
  if (lane.kind === 'option' || lane.kind === 'label')
    return <LabelDot hue={laneHue(work, lane)} />;
  return lane.face === null ? (
    <WorkGlyph name="user" size="sm" className="shrink-0" />
  ) : (
    <Face name={lane.face.name} username={lane.face.username} size="xs" />
  );
};

/** The status's name, edited in place: Enter or leaving it keeps a changed name, Escape the old one. */
const RenameField = ({
  name,
  onDone,
}: {
  readonly name: string;
  /** The new name, or `null` when the name stays as it is. */
  readonly onDone: (name: string | null) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const [value, setValue] = useState(name);
  const done = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  // A field opened by the person's own choice takes the focus it was opened for, its name chosen whole to be typed over.
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  const finish = (to: string | null): void => {
    if (done.current) return;
    done.current = true;
    const trimmed = to?.trim() ?? '';
    onDone(trimmed === '' || trimmed === name ? null : trimmed);
  };
  return (
    <input
      ref={field}
      value={value}
      maxLength={PROJECT_SHAPE_NAME_MAX}
      autoComplete="off"
      aria-label={t('projects.board.renameLabel')}
      onChange={(event) => {
        setValue(event.target.value);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          finish(null);
          return;
        }
        if (event.key !== 'Enter') return;
        event.preventDefault();
        finish(value);
      }}
      onBlur={() => {
        finish(value);
      }}
      className="h-7 min-w-0 flex-1 rounded-2 border-hairline border-accent bg-table-surface px-2 text-control font-semibold text-ink shadow-field-focus outline-none"
    />
  );
};

interface ColumnHeadProps {
  readonly work: ProjectWork;
  readonly lane: BoardLane;
  readonly hue: Hue;
  readonly summary: ColumnSummary;
  /** Whether the person may add a card here: the head's Add and its menu's Add item here. */
  readonly adds: boolean;
  readonly onAdd: () => void;
  readonly onCollapse: () => void;
  /**
   * Hides the column in the view (D-464), the focus then the board's to put; absent where the view's columns cannot be changed.
   * `hideRefused` says why it cannot be now (the view hides as many as it may), so the choice stays and says so.
   */
  readonly onHide?: () => void;
  readonly hideRefused?: string;
  /** The board's icon buttons' answer to the pointer (`livelyIconClasses`). */
  readonly lively: string;
  /** Renames the status, gives it another tone or sets its limit (`useColumnChange`, one for the board). */
  readonly change: (statusId: string, change: ColumnChange) => void;
  /** Where the column stands against its status's work-in-progress limit; `null` with none (D-396). */
  readonly wip: WipState | null;
  /** Whether the Board draws the meter's line under every head: some column has a limit, so each holds the line. */
  readonly wipRow: boolean;
}

/** What a column's menu does once it has gone, a function being another part's dialog to open. */
type NextOfMenu = 'add' | 'collapse' | 'hide' | 'rename' | 'limit' | (() => void);

/** A status column's own choices: Rename, Colour and the limit of its cards. */
const StatusItems = ({
  status,
  change,
  onNext,
}: {
  readonly status: Extract<BoardLane, { readonly kind: 'status' }>['status'];
  readonly change: (statusId: string, change: ColumnChange) => void;
  readonly onNext: (asked: 'rename' | 'limit') => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <>
      <WorkMenuItem
        glyph="edit"
        onSelect={() => {
          onNext('rename');
        }}
      >
        {t('projects.board.rename')}
      </WorkMenuItem>
      <WorkMenuSub glyph="palette" label={t('projects.board.colour')}>
        {STATUS_TONES.map((tone) => (
          <WorkMenuChoice
            key={tone}
            checked={tone === status.tone}
            mark={
              <StatusGlyph shape={status.glyph} size="sm" className={DOT_TEXT[hueOfTone(tone)]} />
            }
            onSelect={() => {
              if (tone !== status.tone) change(status.id, { tone });
            }}
          >
            {t(TONE_WORDS[tone])}
          </WorkMenuChoice>
        ))}
      </WorkMenuSub>
      <WorkMenuItem
        glyph="signal"
        onSelect={() => {
          onNext('limit');
        }}
      >
        {t('projects.board.wip.menu')}
      </WorkMenuItem>
    </>
  );
};

export const ColumnHead = ({
  work,
  lane,
  hue,
  summary,
  adds,
  onAdd,
  onCollapse,
  onHide,
  hideRefused,
  lively,
  change,
  wip,
  wipRow,
}: ColumnHeadProps): React.JSX.Element => {
  const { t, format } = useI18n();
  const [renaming, setRenaming] = useState(false);
  const [limiting, setLimiting] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  // What the menu's choice opens once the menu has gone, in place of its return of focus to its button (r3 M1): the new item's
  // field, the column folded, the name's field.
  const next = useRef<NextOfMenu | null>(null);
  // A status's own name and colour are the project's: changed by whoever may change its items, never in a column by person.
  const statusLane = lane.kind === 'status' && work.rights.edit && !work.noProject ? lane : null;
  return (
    // On a phone its buttons are 44 to the touch, so its first line is too.
    <header className={COLUMN_HEAD.frame}>
      <div className={COLUMN_HEAD.first}>
        {renaming && lane.kind === 'status' ? (
          <RenameField
            name={lane.name}
            onDone={(name) => {
              setRenaming(false);
              if (name !== null) change(lane.status.id, { name });
              menuButton.current?.focus({ preventScroll: true });
            }}
          />
        ) : (
          // The List's group pill (D-418): the status in its tint, words and edge, its glyph, its name and its count, so the
          // column is told by its shape and its words as well as its hue.
          // A pill keeps its width; the box round it is what gives way in a narrow column, so the name is cut, not the count.
          <span className="flex min-w-0">
            <span
              data-column-pill=""
              className={cn(columnPillLook(lane, hue), 'max-w-full gap-1-75')}
            >
              <ColumnMark work={work} lane={lane} />
              {/* Cut with an ellipsis where the column is narrow: whole in its title and in the column's name. */}
              <span title={lane.name} className="truncate">
                {lane.name}
              </span>
              <PillCount count={summary.count} wip={wip} />
            </span>
          </span>
        )}
        <WipLimitCard
          open={limiting && statusLane !== null}
          onOpenChange={(open) => {
            setLimiting(open);
            if (!open) menuButton.current?.focus({ preventScroll: true });
          }}
          status={lane.name}
          limit={statusLane?.status.wipLimit ?? null}
          mode={statusLane?.status.wipMode ?? 'soft'}
          onChoose={(choice) => {
            setLimiting(false);
            if (statusLane !== null) change(statusLane.status.id, choice);
            menuButton.current?.focus({ preventScroll: true });
          }}
        >
          <span className="ml-auto flex shrink-0 items-center gap-0-5">
            {!adds ? null : (
              <WorkIconButton
                glyph="plus"
                size="sm"
                press="lead"
                className={lively}
                label={t('projects.board.addTo', { status: lane.name })}
                onClick={onAdd}
              />
            )}
            {/* The column's menu (design §6.34, addendum Q5): Add item here, Rename, Colour, Collapse column, Hide column (D-464).
              A reader may fold a column too: a view choice kept on their device, no write (triage C12), and hide it from their
              view, so theirs holds Collapse column and Hide column alone. */}
            <WorkMenu
              align="end"
              label={t('projects.board.columnMenu', { status: lane.name })}
              onCloseAutoFocus={(event) => {
                const asked = next.current;
                if (asked === null) return;
                next.current = null;
                event.preventDefault();
                if (typeof asked === 'function') {
                  // The focus the menu took goes back to its button, which the dialog gives it back to.
                  menuButton.current?.focus({ preventScroll: true });
                  asked();
                } else if (asked === 'add') onAdd();
                else if (asked === 'collapse') onCollapse();
                else if (asked === 'hide') onHide?.();
                else if (asked === 'limit') setLimiting(true);
                else setRenaming(true);
              }}
              trigger={
                <WorkIconButton
                  ref={menuButton}
                  glyph="more"
                  size="sm"
                  press={adds ? 'trail' : 'centred'}
                  data-column-menu=""
                  className={lively}
                  label={t('projects.board.columnMenu', { status: lane.name })}
                />
              }
            >
              {!adds ? null : (
                <WorkMenuItem
                  glyph="plus"
                  onSelect={() => {
                    next.current = 'add';
                  }}
                >
                  {t('projects.board.addHere')}
                </WorkMenuItem>
              )}
              {statusLane === null ? null : (
                <StatusItems
                  status={statusLane.status}
                  change={change}
                  onNext={(asked) => {
                    next.current = asked;
                  }}
                />
              )}
              {/* No label is changed by itself: the names, tones and order of all of them are changed together (D-528). */}
              <ManageLabelsItem
                offered={lane.kind === 'label'}
                onSelect={(openLabels) => {
                  next.current = openLabels;
                }}
              />
              {!adds && statusLane === null ? null : <WorkMenuSeparator />}
              <WorkMenuItem
                glyph="chevron-left"
                onSelect={() => {
                  next.current = 'collapse';
                }}
              >
                {t('projects.board.collapse')}
              </WorkMenuItem>
              {/* Hidden in the view, for everyone: a reader's change is their view's, as a fold is, never a write (D-464). */}
              {onHide === undefined ? null : (
                <WorkMenuItem
                  glyph="eye-off"
                  disabled={hideRefused !== undefined}
                  {...(hideRefused === undefined ? {} : { description: hideRefused })}
                  onSelect={() => {
                    next.current = 'hide';
                  }}
                >
                  {t('projects.board.hide')}
                </WorkMenuItem>
              )}
            </WorkMenu>
          </span>
        </WipLimitCard>
      </div>
      {/* What of it needs an eye (Notion gap #3): the late ones, and the time its cards are estimated at. A line of its own,
          held when empty, so every column's cards start at one height. */}
      <div
        className={cn(
          COLUMN_HEAD.second,
          'overflow-hidden text-fine-loose whitespace-nowrap text-ink-secondary tabular-nums',
        )}
      >
        {summary.late === 0 ? null : (
          <span
            title={t('projects.board.lateTitle', { count: summary.late })}
            className="inline-flex shrink-0 items-center gap-1 font-medium text-pill-red-ink"
          >
            {/* A mark and a number, as narrow in every language; the sentence is the screen reader's. */}
            <span aria-hidden="true" className="inline-flex items-center gap-1">
              <WorkGlyph name="alert" size="xs" />
              {format.number(summary.late)}
            </span>
            <VisuallyHidden>
              {t('projects.board.lateTitle', { count: summary.late })}
            </VisuallyHidden>
          </span>
        )}
        {summary.estimateMinutes === null ? null : (
          <span
            title={t('projects.board.estimateTitle', {
              time: timeWords(t, summary.estimateMinutes),
            })}
            // The one that gives way where a narrow column has no room: cut with an ellipsis, whole in its title.
            className="inline-flex min-w-0 items-center gap-1"
          >
            <WorkGlyph name="clock" size="xs" />
            <span aria-hidden="true" className="truncate">
              {t('projects.board.estimateShort', {
                hours: format.number(estimateHours(summary.estimateMinutes)),
              })}
            </span>
            <VisuallyHidden>
              {t('projects.board.estimateTitle', {
                time: timeWords(t, summary.estimateMinutes),
              })}
            </VisuallyHidden>
          </span>
        )}
      </div>
      {wipRow ? <WipLine wip={wip} /> : null}
    </header>
  );
};
