/**
 * A card of the Board, as the approved Board design v1 draws it (variant A, 2026-12-10; D-394): its key under a task's or a
 * sub-item's glyph, its title (one line compact, two comfortable, two larger spacious), what it is in when spacious, a row of
 * badges (its priority, as the List's column draws it, whatever it is but none (D-418); Blocked, Blocks), the line of the
 * project's fields the view shows on it (F7), and a foot of its due
 * day (a red badge late, amber today, the weekday within three days), its estimate, its sub-items done with a bar, its comments
 * and its assignee's face. Raised white on the column's well with a hairline that takes no room, 8px round inside the well's 16
 * and its 8 of padding. Its quick actions (the board's) sit at its top right on hover and focus.
 *
 * Each density is one height in a windowed column (`size-card-row*`): there a refusal takes the foot's facts' place rather
 * than a line of its own, the foot stays one line and the title its lines, so every row keeps its height.
 */
import type { SavedViewDensity, SnapshotItem, WorkItemPriority } from '@purlay/types';
import { forwardRef, useEffect, useRef } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { BlockedChip, BlocksChip, blockedSentence, blocksSentence } from './blocked-chip';
import { DueChip, dueState } from './card-due';
import { timeWords } from '../estimate';
import { Face } from './face';
import { PriorityGlyph, PriorityMark, type Hue } from './pill';
import { WorkGlyph } from './work-glyph';

export interface CardFacts {
  readonly key: string;
  /** What it is in: the task above a sub-item ("in IZM-14 …"), or the stage a task is under. */
  readonly within: string | null;
  /** Its sub-items, done of all; none when it has none. */
  readonly subItems: { readonly done: number; readonly total: number } | null;
  /** Drawn as a sub-item: the turned arrow, not the task's box. */
  readonly sub: boolean;
  readonly assignee: { readonly name: string; readonly username: string } | null;
}

/** A trigger the board wraps in its picker: the day picker, the person picker. */
type Picker = (trigger: React.ReactElement) => React.ReactNode;

interface BoardCardProps extends React.HTMLAttributes<HTMLDivElement> {
  readonly item: SnapshotItem;
  readonly facts: CardFacts;
  readonly today: string;
  /** Its height is the window's: the foot one line, a refusal in its facts' place. */
  readonly fixed?: boolean;
  /** Its quick actions and menu, drawn by the board: shown on hover and focus, at its top right. */
  readonly toolbar: React.ReactNode;
  /** A refusal said on the card while it stands. */
  readonly note?:
    | { readonly words: string; readonly more?: string | undefined; readonly refused: boolean }
    | undefined;
  /** A refused finish over open blockers: its actions, in the line under the card's foot (G2 design §3.1). */
  readonly refusalActions?: React.ReactNode;
  /** Open in the item panel. */
  readonly chosen?: boolean;
  /** Chosen for the bulk bar (D-416): a thicker ring and the tick of its box, never the tint alone. */
  readonly selected?: boolean;
  /** Its box for the bulk bar, drawn over the glyph of its key line by the board: for whoever may change it. */
  readonly chooseBox?: React.ReactNode;
  /** The view's density (D-394): comfortable by default. */
  readonly density?: SavedViewDensity;
  /** How many open items block it (0: none), the first as a line names it, and how many it holds back (plan G2.6). */
  readonly blockedCount?: number;
  readonly firstBlocker?: string;
  readonly blocksCount?: number;
  /** The fields the view hides (`view-fields.ts` `BOARD_FIELDS` keys); none by default. */
  readonly hiddenFields?: ReadonlySet<string>;
  /** The colour of the bar along its left edge, from its status or its priority; none by default. */
  readonly accent?: Hue | null;
  /** The copy carried under the pointer: raised on the lift shadow in place of a resting card's. */
  readonly lifted?: boolean;
  /** For whoever may change it: its due day a button the day picker opens from. */
  readonly pickDue?: Picker | undefined;
  /** For whoever may change it: its face (or an empty one) a button the person picker opens from. */
  readonly pickAssignee?: Picker | undefined;
  /**
   * Its title is being changed in place: told the new title, or `null` for no change, when the field is left, and whether by
   * the keys (Enter, Escape), whose focus goes back to the card.
   */
  readonly rename?: ((title: string | null, byKeys: boolean) => void) | undefined;
  /** The line of the project's fields it shows (`views/card-values.tsx`, F7), under its badges; none by default. */
  readonly values?: React.ReactNode;
}

const NOTHING_HIDDEN: ReadonlySet<string> = new Set();

/** A priority's word on its badge. */
const PRIORITY_WORDS = {
  urgent: 'projects.priority.urgent',
  high: 'projects.priority.high',
  medium: 'projects.priority.medium',
  low: 'projects.priority.low',
} as const satisfies Record<Exclude<WorkItemPriority, 'none'>, string>;

/** The accent bar's fill: the status palette's dot, the strongest of each hue that still sits quietly on a card. */
const ACCENT_FILL: Record<Hue, string> = {
  red: 'bg-pill-red-dot',
  amber: 'bg-pill-amber-dot',
  green: 'bg-pill-green-dot',
  blue: 'bg-pill-blue-dot',
  violet: 'bg-pill-violet-dot',
  neutral: 'bg-pill-neutral-dot',
  teal: 'bg-pill-teal-dot',
  pink: 'bg-pill-pink-dot',
};

/** Each density's air (Board design v1): its padding and the gap between its lines; with an edge bar, more on the left. */
const AIR: Readonly<Record<SavedViewDensity, { readonly box: string; readonly barred: string }>> = {
  compact: { box: 'gap-1 px-3 py-2', barred: 'pl-4' },
  comfortable: { box: 'gap-2 p-3', barred: 'pl-4' },
  spacious: { box: 'gap-3 p-4', barred: 'pl-5' },
};

/** As wide as the choose box that lies over it, whichever glyph it holds, so neither touches the key (#2749). */
const GLYPH_SLOT = 'relative inline-grid size-check shrink-0 place-items-center';

/** The edge bar runs from the first line to the last, as the padding sets them. */
const BAR_INSET: Readonly<Record<SavedViewDensity, string>> = {
  compact: 'inset-y-2',
  comfortable: 'inset-y-3',
  spacious: 'inset-y-4',
};

const TITLE: Readonly<Record<SavedViewDensity, string>> = {
  compact: 'text-control line-clamp-1',
  comfortable: 'text-row font-medium line-clamp-2',
  spacious: 'text-card-title-spacious line-clamp-2',
};

/** A title as it is kept: one line, its edges trimmed; blank or the same as it was is no change. */
export const renamed = (asked: string, was: string): string | null => {
  const title = asked.replace(/\s*\n\s*/gu, ' ').trim();
  return title === '' || title === was ? null : title;
};

/**
 * The title changed in place: the words as they are, Enter keeps them, Escape and a blank or unchanged title do nothing; a
 * blur keeps them too. Told how it ended: by the keys, whose focus goes back to the card, or by the focus leaving for
 * somewhere the person chose. A field taken off the page unanswered (its row scrolled out of a windowed column) is no change.
 */
const TitleField = ({
  item,
  label,
  className,
  rows,
  onDone,
}: {
  readonly item: SnapshotItem;
  readonly label: string;
  readonly className: string;
  /** Its lines where a browser cannot size a field to its words: the card's own, one compact, two otherwise. */
  readonly rows: number;
  readonly onDone: (title: string | null, byKeys: boolean) => void;
}): React.JSX.Element => {
  // Told once: Enter or Escape ends it, and the blur of the field leaving then is not a second answer.
  const ended = useRef(false);
  const field = useRef<HTMLTextAreaElement | null>(null);
  const latest = useRef(onDone);
  latest.current = onDone;
  const end = (title: string | null, byKeys: boolean): void => {
    if (ended.current) return;
    ended.current = true;
    latest.current(title, byKeys);
  };
  const endRef = useRef(end);
  endRef.current = end;
  useEffect(() => {
    // Held here: by the time an effect is taken down, the ref has already let its element go.
    const element = field.current;
    // Opened by the person's own F2 or double click: it takes the focus, its words chosen to be typed over.
    element?.focus();
    element?.select();
    return (): void => {
      // Gone from the page without an answer: no change. Read once the page has settled, since a development build
      // takes an effect down and up again with its element still in place.
      queueMicrotask(() => {
        if (element !== null && !element.isConnected) endRef.current(null, false);
      });
    };
  }, []);
  return (
    <textarea
      ref={field}
      aria-label={label}
      defaultValue={item.title}
      rows={rows}
      autoComplete="off"
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          end(renamed(event.currentTarget.value, item.title), true);
        } else if (event.key === 'Escape') {
          event.preventDefault();
          end(null, true);
        }
      }}
      onBlur={(event) => {
        end(renamed(event.currentTarget.value, item.title), false);
      }}
      onPointerDown={(event) => {
        event.stopPropagation();
      }}
      onClick={(event) => {
        event.stopPropagation();
      }}
      className={cn(
        className,
        // As tall as its words: the card does not jump as the field opens, and its words stay where they stood.
        'field-sizing-content line-clamp-none block resize-none rounded-1 bg-table-surface text-ink outline-none select-text inset-ring inset-ring-work-focus',
      )}
    />
  );
};

/** Its sub-items done of all, with a 32px bar: grey on the way, green when every one is done. */
const SubProgress = ({
  done,
  total,
}: {
  readonly done: number;
  readonly total: number;
}): React.JSX.Element => {
  const { t } = useI18n();
  const full = done === total;
  return (
    <span
      data-card-progress=""
      className="inline-flex items-center gap-1"
      title={t('projects.board.subDone', { done, count: total })}
    >
      <WorkGlyph name="sub" size="xs" />
      {`${String(done)}/${String(total)}`}
      <span aria-hidden="true" className="h-1 w-8 overflow-hidden rounded-pill bg-progress-track">
        <span
          data-meter=""
          className={cn(
            'block h-full rounded-pill',
            full ? 'bg-pill-green-ink' : 'bg-ink-tertiary',
          )}
          style={{ width: `${String(Math.round((done / total) * 100))}%` }}
        />
      </span>
    </span>
  );
};

export const BoardCard = forwardRef<HTMLDivElement, BoardCardProps>(
  (
    {
      item,
      facts,
      today,
      fixed = false,
      toolbar,
      note,
      chosen = false,
      selected = false,
      chooseBox,
      density = 'comfortable',
      refusalActions,
      blockedCount = 0,
      firstBlocker = '',
      blocksCount = 0,
      hiddenFields = NOTHING_HIDDEN,
      accent = null,
      lifted = false,
      pickDue,
      pickAssignee,
      rename,
      values = null,
      className,
      ...rest
    },
    ref,
  ) => {
    const { t } = useI18n();
    const compact = density === 'compact';
    const shows = (field: string): boolean => !hiddenFields.has(field);
    // Every priority but none, as the List's column draws it (D-418): a card's urgency reads at a glance without opening it.
    const priority = shows('priority') && item.priority !== 'none' ? item.priority : null;
    const priorityLabel = priority === null ? '' : t(PRIORITY_WORDS[priority]);
    const estimate = shows('estimate') ? item.estimateMinutes : null;
    const blocked = shows('dependencies') ? blockedCount : 0;
    const blocks = shows('dependencies') ? blocksCount : 0;
    // The refusal in a line of its own under the title, where the card has its own height; in a window, in the foot's place.
    const ownLine = note !== undefined && refusalActions === undefined;
    const noteWords =
      note === undefined ? null : (
        <span
          title={note.words}
          className={cn(
            'truncate text-fine',
            note.refused ? 'text-pill-red-ink' : 'text-pill-amber-ink',
          )}
        >
          {note.words}
        </span>
      );
    const chips = (
      <>
        {blocked > 0 ? <BlockedChip itemId={item.id} count={blocked} short={compact} /> : null}
        {blocks > 0 ? <BlocksChip count={blocks} short={compact} /> : null}
      </>
    );
    const badges =
      compact || (priority === null && blocked === 0 && blocks === 0) ? null : (
        <div data-card-badges="" className="flex h-pill-sm flex-wrap gap-1 overflow-hidden">
          {/* The same badge the List and the panel draw (D-390): urgent solid red, the others in their hue with their bars. */}
          {priority === null ? null : <PriorityMark priority={priority} label={priorityLabel} />}
          {chips}
        </div>
      );
    const dueChip =
      item.dueOn === null || !shows('due') ? null : (
        <DueChip
          dueOn={item.dueOn}
          state={dueState(item.dueOn, today, item.state === 'open')}
          editable={pickDue !== undefined}
        />
      );
    const due = dueChip === null || pickDue === undefined ? dueChip : pickDue(dueChip);
    const assigneeLabel = t('projects.board.assigneeOf', {
      name: facts.assignee?.name ?? t('projects.items.nobody'),
    });
    const face = !shows('assignee') ? null : pickAssignee === undefined ? (
      facts.assignee === null ? null : (
        <Face
          name={facts.assignee.name}
          username={facts.assignee.username}
          size="sm"
          label={facts.assignee.name}
          className="shrink-0"
        />
      )
    ) : (
      // The face is drawn beside the button, under it, not inside: the button holds no words of its own, so what is seen (the
      // initials) and what is said (who) never disagree (axe's label-content-name-mismatch), and its name says who.
      <span className="relative inline-grid shrink-0 place-items-center">
        {facts.assignee === null ? (
          <span
            aria-hidden="true"
            className="inline-grid size-face-sm place-items-center rounded-pill text-ink-tertiary inset-ring inset-ring-button-edge"
          >
            <WorkGlyph name="user" size="xs" />
          </span>
        ) : (
          <Face name={facts.assignee.name} username={facts.assignee.username} size="sm" />
        )}
        {pickAssignee(
          <button
            type="button"
            // Not a stop of its own: the card is the board's one stop, its menu and F2 the keys' way to the same.
            tabIndex={-1}
            aria-label={assigneeLabel}
            // Who, under the pointer too, as a reader's face says it.
            title={assigneeLabel}
            className={cn(
              'absolute inset-0 cursor-pointer rounded-pill transition-shadow duration-hover ease-standard hover:shadow-pill-hover',
              // A finger's 44 on a phone, over the foot's own height.
              'max-phone:after:absolute max-phone:after:top-1/2 max-phone:after:left-1/2 max-phone:after:size-touch max-phone:after:-translate-1/2',
            )}
          />,
        )}
      </span>
    );
    return (
      <div
        ref={ref}
        {...rest}
        data-density={density}
        className={cn(
          // Its edge is a ring, which forced colours drop.
          'card-edge-forced group relative flex cursor-grab flex-col rounded-2 text-left select-none transition duration-hover ease-standard active:cursor-grabbing',
          // A card chosen for the bar is tinted and lined twice as thick in the check's blue, its tick beside its key, so its
          // state is never its tint alone (D-416). The line is drawn inside, and the keyboard's ring 2px outside it, so a chosen
          // card's focus still shows as a ring of its own. Its fill is set here, not over the surface's, as the later rule wins.
          selected
            ? 'bg-table-selected inset-ring-2 inset-ring-check-fill focus-visible:outline-offset-focus'
            : 'bg-table-surface ring-1',
          // One shadow or the other, never both: the later rule of two in the same layer would win whatever the order here. A
          // card chosen for the bar has none (D-416). A ring is drawn beside whichever shadow there is (D-419).
          lifted
            ? 'shadow-lift'
            : selected
              ? null
              : 'shadow-work-card hover:shadow-raised data-menu-for:shadow-raised',
          AIR[density].box,
          accent !== null && AIR[density].barred,
          selected
            ? null
            : chosen
              ? 'bg-table-selected ring-work-focus'
              : note?.refused === true
                ? 'ring-pill-red-dot'
                : lifted
                  ? 'ring-edge-strong'
                  : 'ring-edge-container hover:ring-edge-strong data-menu-for:ring-edge-strong',
          fixed && 'h-full overflow-hidden',
          className,
        )}
      >
        {accent === null ? null : (
          <span
            aria-hidden="true"
            data-card-accent={accent}
            className={cn(
              // High contrast keeps the chosen colour: repainted to the canvas, the bar would vanish into the card.
              'pointer-events-none absolute left-1 w-1 rounded-pill forced-color-adjust-none',
              BAR_INSET[density],
              ACCENT_FILL[accent],
            )}
          />
        )}
        <div className="flex h-pill-sm items-center gap-1 text-fine text-ink-tertiary tabular-nums">
          <span data-card-glyph="" className={GLYPH_SLOT}>
            {facts.sub ? <WorkGlyph name="sub" size="xs" /> : <WorkGlyph name="task" size="sm" />}
            {chooseBox}
          </span>
          <span>{facts.key}</span>
        </div>
        {toolbar}
        {rename === undefined ? (
          <div className={cn('wrap-anywhere text-ink', TITLE[density])}>{item.title}</div>
        ) : (
          <TitleField
            item={item}
            label={t('projects.board.renameField', { key: facts.key })}
            className={TITLE[density]}
            rows={compact ? 1 : 2}
            onDone={rename}
          />
        )}
        {ownLine && !fixed ? noteWords : null}
        {density === 'spacious' && !(ownLine && !fixed) && facts.within !== null ? (
          <div data-card-within="" className="truncate text-fine text-ink-tertiary">
            {facts.within}
          </div>
        ) : null}
        {badges}
        {values}
        {/*
         * Its facts, then the face, which is never the one cut. Long words (Turkish "Engellendi", "Engelliyor") wrap the facts;
         * in a windowed column, whose rows have one height, they stay one line and the last of them give way under the edge.
         */}
        <div
          data-card-foot=""
          className="flex min-h-pill-sm items-center gap-3 text-fine text-ink-tertiary tabular-nums"
        >
          <div
            data-card-facts=""
            className={cn(
              'flex min-w-0 flex-1 items-center gap-x-2',
              // One line where the card is one height (a window, and compact everywhere): each fact keeps its width and its words
              // together, and those past the edge are cut, never folded.
              fixed || compact
                ? 'overflow-hidden whitespace-nowrap *:shrink-0'
                : 'flex-wrap gap-y-2',
            )}
          >
            {ownLine && fixed ? (
              noteWords
            ) : (
              <>
                {compact && priority !== null ? (
                  <span data-card-priority="" className="inline-flex items-center">
                    <PriorityGlyph priority={priority} />
                    <VisuallyHidden>{priorityLabel}</VisuallyHidden>
                  </span>
                ) : null}
                {compact ? chips : null}
                {due}
                {estimate === null || estimate === 0 ? null : (
                  <span
                    data-card-estimate=""
                    className="inline-flex items-center gap-1"
                    title={t('projects.board.cardEstimate', { time: timeWords(t, estimate) })}
                  >
                    <WorkGlyph name="clock" size="xs" />
                    <span aria-hidden="true">{timeWords(t, estimate)}</span>
                    <VisuallyHidden>
                      {t('projects.board.cardEstimate', { time: timeWords(t, estimate) })}
                    </VisuallyHidden>
                  </span>
                )}
                {facts.subItems === null || !shows('subItems') ? null : (
                  <SubProgress done={facts.subItems.done} total={facts.subItems.total} />
                )}
                {item.commentCount === 0 || !shows('comments') ? null : (
                  <span
                    className="inline-flex items-center gap-1"
                    title={t('projects.board.comments', { count: item.commentCount })}
                  >
                    <WorkGlyph name="comment" size="xs" />
                    {item.commentCount}
                  </span>
                )}
              </>
            )}
          </div>
          {face === null ? null : <span className="ml-auto flex shrink-0">{face}</span>}
        </div>
        {blocked > 0 ? (
          <VisuallyHidden>{blockedSentence(t, firstBlocker, blocked)}</VisuallyHidden>
        ) : null}
        {blocks > 0 ? <VisuallyHidden>{blocksSentence(t, blocks)}</VisuallyHidden> : null}
        {note !== undefined && refusalActions !== undefined ? (
          <div
            data-refusal-line={item.id}
            className="flex flex-col gap-2 rounded-2 bg-pill-red-bg px-3 py-2 text-fine text-pill-red-ink"
          >
            <b title={note.words} className="font-semibold">
              {note.words}
            </b>
            {note.more === undefined ? null : (
              <span className="text-ink-secondary">{note.more}</span>
            )}
            {refusalActions}
          </div>
        ) : null}
      </div>
    );
  },
);
BoardCard.displayName = 'BoardCard';
