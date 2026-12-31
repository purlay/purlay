/**
 * The Board's way back to the columns its view leaves out (D-464): a quiet button at the end of the row of columns while any is
 * hidden by key, whose menu shows each again or all of them; and, where no column is left to draw, the board's place saying so
 * with the way back.
 */
import { forwardRef } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { DOT_TEXT } from '../parts/pill';
import { WorkButton } from '../parts/work-button';
import { WorkMenu, WorkMenuGroup, WorkMenuItem, WorkMenuSeparator } from '../parts/work-menu';
import type { BoardLane } from './board-lanes';
import { ColumnMark, laneHue } from './board-column-head';
import type { ProjectWork } from './project-views';

interface HiddenLanesProps {
  readonly work: ProjectWork;
  /** The columns the view hides by key that its grouping draws, in the grouping's order. */
  readonly lanes: readonly BoardLane[];
  readonly onShow: (lane: BoardLane) => void;
  readonly onShowAll: () => void;
  /** Once the menu has gone: where its choice puts the focus, in place of its button that a last column shown takes away. */
  readonly onCloseAutoFocus: (event: Event) => void;
  /** Held at the top of the Board's scroller with the columns' heads, where its bands go by under them (D-542). */
  readonly held?: boolean;
}

/**
 * The hidden columns' button and menu. It stands at the row's top, by the column heads it reads with, in the ghost tier: the
 * columns are the board's content, this is a way back to some of them.
 */
export const HiddenLanes = forwardRef<HTMLButtonElement, HiddenLanesProps>(
  ({ work, lanes, onShow, onShowAll, onCloseAutoFocus, held = false }, ref): React.JSX.Element => {
    const { t } = useI18n();
    const words = t('projects.board.hiddenColumns', { count: lanes.length });
    return (
      // 4 past its edge inside the board's scroller, and brought into view with that much more, so the keyboard's ring (2 out,
      // 2 wide) is never cut at the row's end.
      <div
        data-hidden-lanes=""
        className={cn(
          'flex shrink-0 self-start pt-2 pr-1 max-phone:snap-start',
          held && 'sticky top-0',
        )}
      >
        <WorkMenu
          align="end"
          label={t('projects.board.hiddenMenu')}
          onCloseAutoFocus={onCloseAutoFocus}
          trigger={
            <WorkButton
              ref={ref}
              tier="ghost"
              glyph="eye-off"
              press="grown"
              className="scroll-mx-1 whitespace-nowrap"
            >
              {words}
            </WorkButton>
          }
        >
          <WorkMenuGroup label={t('projects.board.hiddenMenu')}>
            {lanes.map((lane) => (
              <WorkMenuItem
                key={lane.id}
                mark={
                  <span
                    aria-hidden="true"
                    className={cn('inline-flex', DOT_TEXT[laneHue(work, lane)])}
                  >
                    <ColumnMark work={work} lane={lane} />
                  </span>
                }
                onSelect={() => {
                  onShow(lane);
                }}
              >
                {t('projects.board.showColumn', { status: lane.name })}
              </WorkMenuItem>
            ))}
          </WorkMenuGroup>
          {lanes.length < 2 ? null : (
            <>
              <WorkMenuSeparator />
              <WorkMenuItem glyph="eye" onSelect={onShowAll}>
                {t('projects.board.showAll')}
              </WorkMenuItem>
            </>
          )}
        </WorkMenu>
      </div>
    );
  },
);
HiddenLanes.displayName = 'HiddenLanes';

/**
 * No column left to draw (D-464): every one hidden by key, or the ones left all empty with empty columns hidden. Said in the
 * board's place, with the way back: every column, or, where only the empty ones are left out, those.
 */
export const NoLanes = forwardRef<
  HTMLButtonElement,
  {
    /** Nothing is hidden by key: the columns are gone because none has a card and empty ones are hidden. */
    readonly onlyEmpty: boolean;
    readonly onShowAll: () => void;
  }
>(({ onlyEmpty, onShowAll }, ref): React.JSX.Element => {
  const { t } = useI18n();
  return (
    // As tall as what it says, at the row's top (`self-start`): the row stretches columns to one line, a note has none to end on.
    <div
      data-board-no-lanes=""
      className="flex w-full flex-col items-center gap-1 self-start rounded-2 border-hairline border-dashed border-edge-strong px-6 py-12 text-center"
    >
      <p className="text-row font-medium text-ink">{t('projects.board.noColumns')}</p>
      <p className="text-control text-ink-secondary">
        {t(onlyEmpty ? 'projects.board.noColumnsEmpty' : 'projects.board.noColumnsHidden')}
      </p>
      {/* Where the focus goes when the last column is hidden from its menu: its button went with it. */}
      <WorkButton ref={ref} glyph="eye" className="mt-3" onClick={onShowAll}>
        {t(onlyEmpty ? 'projects.board.showEmpty' : 'projects.board.showAll')}
      </WorkButton>
    </div>
  );
});
NoLanes.displayName = 'NoLanes';
