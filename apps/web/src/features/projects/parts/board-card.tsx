/**
 * A card of the Board, as the approved design draws it (2026-11-30): its key under a task's or a sub-item's glyph, a menu on
 * hover, its title, what it is in (the task above it, or its stage), its priority when it is high or urgent, and a foot of its
 * due day (red when past), its sub-items done, its comments and its assignee's face. Raised on the page with a hairline edge
 * and a card's shadow; under the pointer its edge firms and its shadow rises.
 */
import type { SnapshotItem } from '@purlay/types';
import { forwardRef } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { shortDay } from '../health-words';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { BlockedChip, BlocksChip, blockedSentence, blocksSentence } from './blocked-chip';
import { Face } from './face';
import { Pill } from './pill';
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
}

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
      className,
      ...rest
    },
    ref,
  ) => {
    const { t, locale } = useI18n();
    const late = item.state === 'open' && item.dueOn !== null && item.dueOn < today;
    const tag = item.priority === 'urgent' ? 'red' : item.priority === 'high' ? 'amber' : null;
    return (
      <div
        ref={ref}
        {...rest}
        className={cn(
          'group relative cursor-grab rounded-xl border-hairline bg-table-surface text-left shadow-work-card select-none transition duration-hover ease-standard hover:border-edge-strong hover:shadow-raised active:cursor-grabbing',
          compact ? 'p-2-5' : 'p-4',
          chosen
            ? 'border-accent'
            : note?.refused === true
              ? 'border-pill-red-dot'
              : 'border-table-border',
          fixed && 'h-full overflow-hidden',
          className,
        )}
      >
        <div className="flex items-center gap-1-5 text-fine-loose text-ink-tertiary tabular-nums">
          {facts.sub ? <WorkGlyph name="sub" size="xs" /> : <WorkGlyph name="task" size="sm" />}
          <span>{facts.key}</span>
          <span className="ml-auto flex">{menu}</span>
        </div>
        <div
          className={cn(
            'mt-1-5 text-row font-medium wrap-anywhere text-ink',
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
          <div className="mt-2-5 flex flex-wrap gap-1-5">
            <Pill hue={tag} size="sm">
              {t(tag === 'red' ? 'projects.priority.urgent' : 'projects.priority.high')}
            </Pill>
          </div>
        )}
        <div className="mt-3 flex items-center gap-3 text-fine-loose text-ink-tertiary tabular-nums">
          {item.dueOn === null ? null : (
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
          {blockedCount > 0 ? <BlockedChip itemId={item.id} count={blockedCount} /> : null}
          {blocksCount > 0 ? <BlocksChip count={blocksCount} /> : null}
          {blockedCount > 0 ? (
            <VisuallyHidden>{blockedSentence(t, firstBlocker, blockedCount)}</VisuallyHidden>
          ) : null}
          {blocksCount > 0 ? (
            <VisuallyHidden>{blocksSentence(t, blocksCount)}</VisuallyHidden>
          ) : null}
          {facts.subItems === null ? null : (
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
          {item.commentCount === 0 ? null : (
            <span
              className="inline-flex items-center gap-1"
              title={t('projects.board.comments', { count: item.commentCount })}
            >
              <WorkGlyph name="comment" size="xs" />
              {item.commentCount}
            </span>
          )}
          {facts.assignee === null ? null : (
            <Face
              name={facts.assignee.name}
              username={facts.assignee.username}
              size="sm"
              label={facts.assignee.name}
              className="ml-auto"
            />
          )}
        </div>
        {note !== undefined && refusalActions !== undefined ? (
          <div
            data-refusal-line={item.id}
            className="mt-3 flex flex-col gap-1-5 rounded-lg bg-pill-red-bg px-2-5 py-2 text-fine-loose text-pill-red-ink"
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
