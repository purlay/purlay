/**
 * A card of the Board, as the approved design draws it (2026-11-30): its key under a task's or a sub-item's glyph, a menu on
 * hover, its title, what it is in (the task above it, or its stage), its priority when it is high or urgent, and a foot of its
 * due day (red when past), its sub-items done, its comments and its assignee's face. Raised on the page with a hairline edge
 * and a card's shadow; under the pointer its shadow rises and its edge stays soft (UI-C, the owner's "no harsh borders"). The
 * view's Fields leave lines out and the person's card options (`card-options.ts`) colour a thin bar along its left edge, inside
 * its padding, so no choice changes its height and a windowed column's rows stay the same.
 */
import type { SnapshotItem } from '@purlay/types';
import { forwardRef } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { shortDay } from '../health-words';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { BlockedChip, BlocksChip, blockedSentence, blocksSentence } from './blocked-chip';
import { Face } from './face';
import { PriorityMark, type Hue } from './pill';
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

interface BoardCardProps extends React.HTMLAttributes<HTMLDivElement> {
  readonly item: SnapshotItem;
  readonly facts: CardFacts;
  readonly today: string;
  /** Its height is the window's: the title kept to one line. */
  readonly fixed?: boolean;
  /** The menu, drawn by the board: shown on hover and focus. */
  readonly menu: React.ReactNode;
  /** A refusal said on the card while it stands. */
  readonly note?:
    | { readonly words: string; readonly more?: string | undefined; readonly refused: boolean }
    | undefined;
  /** A refused finish over open blockers: its actions, in the line under the card's foot (G2 design §3.1). */
  readonly refusalActions?: React.ReactNode;
  readonly chosen?: boolean;
  /** The compact density's 10px inside, not the comfortable 16 (G1.density, spec v1.7 §8). */
  readonly compact?: boolean;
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
}

const NOTHING_HIDDEN: ReadonlySet<string> = new Set();

/** The accent bar's fill: the status palette's dot, the strongest of each hue that still sits quietly on a card. */
const ACCENT_FILL: Record<Hue, string> = {
  red: 'bg-pill-red-dot',
  amber: 'bg-pill-amber-dot',
  green: 'bg-pill-green-dot',
  blue: 'bg-pill-blue-dot',
  violet: 'bg-pill-violet-dot',
  neutral: 'bg-pill-neutral-dot',
};

export const BoardCard = forwardRef<HTMLDivElement, BoardCardProps>(
  (
    {
      item,
      facts,
      today,
      fixed = false,
      menu,
      note,
      chosen = false,
      compact = false,
      refusalActions,
      blockedCount = 0,
      firstBlocker = '',
      blocksCount = 0,
      hiddenFields = NOTHING_HIDDEN,
      accent = null,
      lifted = false,
      className,
      ...rest
    },
    ref,
  ) => {
    const { t, locale } = useI18n();
    const late = item.state === 'open' && item.dueOn !== null && item.dueOn < today;
    const shows = (field: string): boolean => !hiddenFields.has(field);
    const tag = !shows('priority')
      ? null
      : item.priority === 'urgent'
        ? 'red'
        : item.priority === 'high'
          ? 'amber'
          : null;
    const blocked = shows('dependencies') ? blockedCount : 0;
    const blocks = shows('dependencies') ? blocksCount : 0;
    return (
      <div
        ref={ref}
        {...rest}
        className={cn(
          'group relative cursor-grab rounded-xl border-hairline bg-table-surface text-left select-none transition duration-hover ease-standard active:cursor-grabbing',
          // One shadow or the other, never both: the later rule of two in the same layer would win whatever the order here.
          lifted ? 'shadow-lift' : 'shadow-work-card hover:shadow-raised',
          compact ? 'p-2' : 'p-4',
          // Compact, the edge's bar would touch the words: the left side takes the comfortable 16, its height unchanged.
          compact && accent !== null && 'pl-4',
          chosen
            ? 'border-accent'
            : note?.refused === true
              ? 'border-pill-red-dot'
              : 'border-edge-container',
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
              // From the first line to the last, as the padding sets them: 8 when compact, 12 otherwise.
              compact ? 'inset-y-2' : 'inset-y-3',
              ACCENT_FILL[accent],
            )}
          />
        )}
        <div className="flex items-center gap-1 text-fine-loose text-ink-tertiary tabular-nums">
          {facts.sub ? <WorkGlyph name="sub" size="xs" /> : <WorkGlyph name="task" size="sm" />}
          <span>{facts.key}</span>
          {/* On a phone its menu is 44 to the touch; the line keeps the key's height, the button reaching into the padding. */}
          <span className="ml-auto flex max-phone:-my-3">{menu}</span>
        </div>
        <div
          className={cn(
            'mt-1 text-row font-medium wrap-anywhere text-ink',
            fixed ? 'truncate' : 'line-clamp-3',
          )}
        >
          {item.title}
        </div>
        {note !== undefined && refusalActions === undefined ? (
          <div
            title={note.words}
            className={cn(
              'mt-0-5 truncate text-fine-loose',
              note.refused ? 'text-pill-red-ink' : 'text-pill-amber-ink',
            )}
          >
            {note.words}
          </div>
        ) : (
          <div className="mt-0-5 truncate text-fine-loose text-ink-tertiary">
            {facts.within ?? ''}
          </div>
        )}
        {tag === null ? null : (
          <div className="mt-3 flex flex-wrap gap-2">
            {/* The same badge the List and the panel draw (D-390): urgent solid red, high amber with its bars. */}
            <PriorityMark
              priority={item.priority}
              label={t(tag === 'red' ? 'projects.priority.urgent' : 'projects.priority.high')}
            />
          </div>
        )}
        {/*
         * Its facts, then the face, which is never the one cut. Long words (Turkish "Engellendi", "Engelliyor") wrap the facts;
         * in a windowed column, whose rows have one height, they stay one line and the last of them give way under the edge.
         */}
        <div
          data-card-foot=""
          className="mt-3 flex items-center gap-3 text-fine-loose text-ink-tertiary tabular-nums"
        >
          <div
            data-card-facts=""
            className={cn(
              'flex min-w-0 flex-1 items-center gap-x-3',
              // One line: each fact keeps its width and its words together, and those past the edge are cut, never folded.
              fixed ? 'overflow-hidden whitespace-nowrap *:shrink-0' : 'flex-wrap gap-y-2',
            )}
          >
            {item.dueOn === null || !shows('due') ? null : (
              <span
                className={cn(
                  'inline-flex items-center gap-1',
                  late && 'font-medium text-pill-red-ink',
                )}
              >
                <WorkGlyph name="calendar" size="xs" />
                {shortDay(locale, item.dueOn)}
              </span>
            )}
            {blocked > 0 ? <BlockedChip itemId={item.id} count={blocked} /> : null}
            {blocks > 0 ? <BlocksChip count={blocks} /> : null}
            {blocked > 0 ? (
              <VisuallyHidden>{blockedSentence(t, firstBlocker, blocked)}</VisuallyHidden>
            ) : null}
            {blocks > 0 ? <VisuallyHidden>{blocksSentence(t, blocks)}</VisuallyHidden> : null}
            {facts.subItems === null || !shows('subItems') ? null : (
              <span
                className="inline-flex items-center gap-1"
                title={t('projects.board.subDone', {
                  done: facts.subItems.done,
                  count: facts.subItems.total,
                })}
              >
                <WorkGlyph name="sub" size="xs" />
                {`${String(facts.subItems.done)}/${String(facts.subItems.total)}`}
              </span>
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
          </div>
          {facts.assignee === null || !shows('assignee') ? null : (
            <Face
              name={facts.assignee.name}
              username={facts.assignee.username}
              size="sm"
              label={facts.assignee.name}
              className="shrink-0"
            />
          )}
        </div>
        {note !== undefined && refusalActions !== undefined ? (
          <div
            data-refusal-line={item.id}
            className="mt-3 flex flex-col gap-2 rounded-lg bg-pill-red-bg px-3 py-2 text-fine-loose text-pill-red-ink"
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
