/**
 * The Item cell of a List row: the lines to its parent, its chevron, its title with the marks beside it, a phone's line under the
 * title, and the row's quick actions. Plain functions, as every cell is (`list-cells.tsx`).
 */
import { WORK_ITEM_DEPTH_MAX } from '@purlay/types';
import { cn } from '../../../ui/cn';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { BlockedChip, BlocksChip, blockedSentence, blocksSentence } from '../parts/blocked-chip';
import { ITEM_MENU_TRIGGER, ItemMenu } from '../parts/item-menu';
import { LabelMark } from '../parts/label-chip';
import { PriorityWord, pillLook } from '../parts/pill';
import { Tooltip } from '../../../ui/tooltip';
import { WorkIconButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import { isOverdue } from '../project-work';
import { TitleEditor } from './cell-editor';
import { DueDay } from './due-day';
import { doneAmong, type RowCell } from './row-cell';
import { PINNED_ITEM } from './row-look';
import { Assignee, StatusMenu } from './row-parts';

const phoneOff = 'max-phone:hidden';

/**
 * What a row's quick actions take back from the title cell's flow (D-458): the gap before them, their fade, and their buttons of
 * 28 set 2px apart — open, copy link and more, and the quick add where the row has one. In the flow after the title they stand
 * just past its words and take none of its room, so a title is never cut sooner for actions shown only under the pointer.
 * A screen of nothing but touch has no pointer to show them: there the menu's button alone is always drawn, and takes its room.
 */
const quickTakesNoRoom = (addsUnder: boolean): React.CSSProperties => ({
  marginInlineStart: 'calc(var(--space-2) * -1)',
  marginInlineEnd: addsUnder
    ? 'calc((var(--size-small) * 4 + var(--space-0-5) * 3 + var(--space-6)) * -1)'
    : 'calc((var(--size-small) * 3 + var(--space-0-5) * 2 + var(--space-6)) * -1)',
});

const chevron = ({ row: { line, ctx }, item, t }: RowCell): React.JSX.Element =>
  line.hasChildren ? (
    <button
      type="button"
      tabIndex={-1}
      aria-expanded={line.expanded}
      aria-label={t(line.expanded ? 'projects.work.collapse' : 'projects.work.expand', {
        title: item.title,
      })}
      onClick={(event) => {
        event.stopPropagation();
        ctx.open(line, !line.expanded);
      }}
      className="relative inline-grid size-5 shrink-0 place-items-center rounded-check text-ink-tertiary transition-colors duration-hover ease-standard after:absolute after:-inset-1 hover:bg-tint-hover hover:text-ink max-phone:after:-inset-y-3 max-phone:after:-right-5 max-phone:after:-left-1"
    >
      <WorkGlyph
        name="chevron"
        size="sm"
        turned={!line.expanded}
        className="transition-transform duration-opening ease-standard"
      />
    </button>
  ) : (
    // A phone's card keeps a chevron's room only where some row of the List opens (`data-nested`): elsewhere its
    // title, its line and the key's place start on one edge, 16 in from the frame (D-458).
    <span
      aria-hidden="true"
      className="w-5 shrink-0 max-phone:hidden max-phone:[[data-nested]_&]:block"
    />
  );

/** The item's key; a phone's card shows none, as drawn (D-458), and a screen reader still hears it first in the row's name. */
const keyWords = ({ row: { ctx }, item, itemKey }: RowCell): React.JSX.Element | null => {
  if (itemKey === '') return null;
  const missing = ctx.keyDigits - String(item.number).length;
  return (
    // The figures a shorter number lacks are drawn unseen (tabular, so as wide as any figure), so IZM-9 and IZM-10 hold one width.
    <span
      data-item-key=""
      className="min-w-key shrink-0 text-fine-loose text-ink-tertiary tabular-nums max-phone:sr-only"
    >
      {itemKey}
      {missing > 0 ? (
        <span aria-hidden="true" className="invisible">
          {'0'.repeat(missing)}
        </span>
      ) : null}
    </span>
  );
};

/** A refusal said beside the title: not one with a line of its own under the row, or asked under its cell. */
const refusalOf = (noted: RowCell['row']['noted']): RowCell['row']['noted'] =>
  noted?.refused === true && noted.blocked === undefined && noted.conflict === undefined
    ? noted
    : undefined;

/**
 * An item a change of many left out: a mark, as the run's toast has said why, so the title keeps its room. Its reason is its tip,
 * under the pointer or, a Tab from the row, the keyboard's focus; pressed, it is the row's own click.
 */
const notChanged = (words: string, { row: { stop }, t }: RowCell): React.JSX.Element => (
  <Tooltip look="slip" side="bottom" content={words}>
    <button
      type="button"
      tabIndex={stop}
      className="-mx-1 shrink-0 cursor-default rounded-check px-1 text-fine-loose text-pill-red-ink"
    >
      <span aria-hidden="true">{t('projects.bulk.notChanged')}</span>
      <VisuallyHidden>{words}</VisuallyHidden>
    </button>
  </Tooltip>
);

/** What stands beside the title: its blocks, its sub-items done, its comments, and a refusal or how much is late below. */
const marks = (cell: RowCell): React.JSX.Element => {
  const { row, item, t, format } = cell;
  const { line, under, opened, blockedCount, firstBlocker, blocksCount } = row;
  const refusal = refusalOf(row.noted);
  return (
    <>
      {/* At a desk the lock alone, in the red ink, beside the title (D-458): the word is the screen reader's
    sentence and the tooltip's; the phone's line under the title keeps it. */}
      {blockedCount > 0 ? (
        <BlockedChip itemId={item.id} count={blockedCount} plain short className={phoneOff} />
      ) : null}
      {/* With the panel open the title keeps its room: Blocks is the quieter fact, and goes first. */}
      {blocksCount > 0 && !opened ? (
        <BlocksChip count={blocksCount} plain short className={phoneOff} />
      ) : null}
      {blockedCount > 0 ? (
        <VisuallyHidden>{blockedSentence(t, firstBlocker, blockedCount)}</VisuallyHidden>
      ) : null}
      {blocksCount > 0 ? <VisuallyHidden>{blocksSentence(t, blocksCount)}</VisuallyHidden> : null}
      {under.length > 0 && (
        <span
          title={t('projects.list.subDone')}
          className="inline-flex shrink-0 items-center gap-1 text-fine-loose text-ink-tertiary tabular-nums"
        >
          <WorkGlyph name="sub" size="xs" />
          {`${format.number(doneAmong(under))}/${format.number(under.length)}`}
        </span>
      )}
      {item.commentCount > 0 && (
        <span
          className={cn(
            'inline-flex shrink-0 items-center gap-1 text-fine-loose text-ink-tertiary tabular-nums',
            phoneOff,
          )}
        >
          <WorkGlyph name="comment" size="xs" />
          <span aria-hidden="true">{format.number(item.commentCount)}</span>
          <VisuallyHidden>
            {t('projects.list.comments', { count: item.commentCount })}
          </VisuallyHidden>
        </span>
      )}
      {/* Another person's change said meanwhile is the note line under the row, never cut here (D-458, #2026). */}
      {refusal !== undefined ? (
        refusal.said === true ? (
          notChanged(refusal.words, cell)
        ) : (
          <span
            className="min-w-0 truncate text-fine-loose text-pill-red-ink"
            title={refusal.words}
          >
            {refusal.words}
          </span>
        )
      ) : (
        !line.expanded &&
        line.overdueBelow > 0 && (
          // On a phone it is said on the line under the title, beside the date (G0c UX-H2): beside the title it took a
          // line of its own, and a windowed row has room for two.
          <span className={cn(pillLook('red', 'sm'), 'shrink-0', phoneOff)}>
            {t('projects.work.overdueBelow', { count: line.overdueBelow })}
          </span>
        )
      )}
    </>
  );
};

/**
 * A phone's line under the title (D-458): the status, then Blocked's and Blocks' words, the due day, the face, the priority and
 * the first label, in the cells' 13/400 secondary voice, on one line, the label cut last. Drawn on a phone alone, where the row
 * has no cells.
 */
const phoneLine = ({
  row: { line, noted, stop, blockedCount, blocksCount, ctx },
  item,
  worn,
  t,
}: RowCell): React.JSX.Element => {
  const { work, hidden } = ctx;
  return (
    // What leads keeps its width. The last fact takes only the room left (a zero basis, no wider than its words),
    // cut with an ellipsis. Where Blocked's and Blocks' words leave too little even for the rest, the priority
    // keeps its mark and drops its word whole: the word wraps under the mark when it does not fit beside it, a
    // line's height down (the bars are 12 tall, the clock 16), and the one-line box hides it there; an empty
    // 20 px lead (no width, its gap taken back) keeps the mark's own line 20 tall, so the mark stays centred (still in the row's name), so it is never cut to a letter. Clipped across
    // only, 4 px out each side: the status pill's 44 px press reaches above and below the line, and its focus
    // ring past the line's start.
    <span className="-mx-1 flex items-center gap-3 overflow-x-clip px-1 text-control text-ink-secondary tabular-nums *:shrink-0 *:data-priority:h-5 *:data-priority:min-w-4 *:data-priority:shrink *:data-priority:flex-wrap *:data-priority:gap-y-5 *:data-priority:overflow-hidden *:data-priority:before:h-5 *:data-priority:before:-mr-1-5 *:last:max-w-fit *:last:grow *:last:basis-0 *:last:not-data-priority:min-w-0">
      {hidden.has('status') ? null : (
        <StatusMenu
          work={work}
          move={ctx.moveStatus}
          item={item}
          tabIndex={stop}
          // A status moves a row only where the List is grouped by status (D-366's budget, as the cell's).
          {...(ctx.grouping === 'status' ? { onBeforeChange: ctx.measure } : {})}
        />
      )}
      {blockedCount > 0 ? <BlockedChip itemId={item.id} count={blockedCount} plain /> : null}
      {blocksCount > 0 ? <BlocksChip count={blocksCount} plain /> : null}
      {noted === undefined && !line.expanded && line.overdueBelow > 0 ? (
        <span className={pillLook('red', 'sm')}>
          {t('projects.work.overdueBelow', { count: line.overdueBelow })}
        </span>
      ) : null}
      {item.dueOn === null ? null : (
        <DueDay due={item.dueOn} late={isOverdue(item, work.today)} today={work.today} />
      )}
      <Assignee work={work} item={item} named={false} />
      {hidden.has('priority') || item.priority === 'none' ? null : (
        <PriorityWord priority={item.priority} label={t(`projects.priority.${item.priority}`)} />
      )}
      {/* The first label, the one the item is grouped under, where the view shows Labels. */}
      {hidden.has('labels') || worn[0] === undefined ? null : (
        // Clipped by its own edge: with no room left its dot is not drawn past the line's end.
        <span className="flex overflow-hidden">
          <LabelMark label={worn[0]} />
        </span>
      )}
    </span>
  );
};

const quickActions = (cell: RowCell): React.JSX.Element => {
  const { row, item, itemKey, t } = cell;
  const { ctx, editing } = row;
  const { work, actions } = ctx;
  // The row's quick add, as a stage's heading has one: in the tree only, never under a closed stage.
  const addsUnder = work.rights.edit && ctx.grouping === null && ctx.canAddUnder(item);
  const moreLabel = t('projects.list.moreFor', { key: itemKey });
  return (
    <div
      role="group"
      aria-label={t('projects.list.quick')}
      data-row-ground="quick"
      // Only the buttons take a click (G0 minor 8): the space around them is the row's, which opens the item.
      // Shown under the pointer, on the row's own focus and on a focus in them (a menu's button the focus came back
      // to), never on a cell's focus, where they would cover the cell's ring (D-446, review visual S9). While any cell is
      // edited they are hidden, not taken out (putting them back cost the save its frame, D-448): under the title's
      // field they would cover it, under another cell's editor they would cover the words of the item being changed. Inline, not
      // a floating card (D-458): just past the title's words where the cell has room for them, taking none of the
      // title's (`quickTakesNoRoom`); where it has not, stuck 4px from the cell's end (clear of its inward ring) over
      // the title's words faded into the row's fill (a sticky box stops at its scroller's content edge: -4 there is
      // 4px from the cell's own). As tall as the buttons.
      className={cn(
        'pointer-events-none sticky -right-1 z-sticky flex shrink-0 items-center gap-0-5 pl-6 opacity-0 row-quick-fade transition-opacity duration-hover ease-standard group-hover:opacity-100 group-hover:*:pointer-events-auto group-focus:opacity-100 group-focus:*:pointer-events-auto focus-within:opacity-100 focus-within:*:pointer-events-auto max-phone:hidden',
        // Important, over the inline margins: what is drawn at rest takes its own room.
        'touch-only:pointer-events-auto touch-only:ms-0! touch-only:me-0! touch-only:pl-0 touch-only:opacity-100',
        editing !== null && 'hidden',
        // Over "Not changed" they would cover it as the pointer comes for its reason. A chosen row has them on the bar and in its
        // menu; where the menu's button is always drawn, in a room of its own, it stays.
        refusalOf(row.noted) !== undefined && 'hidden touch-only:flex',
      )}
      style={quickTakesNoRoom(addsUnder)}
    >
      {/* The quick add, as a stage's heading has one (owner, after v0.10.0): under the row where something can go
      under it, beside it at the deepest level. In the tree only: a grouped List has no place under a row; and
      never under a closed stage. */}
      {/* With nothing but touch, these three are put away: a press on the row opens it and the menu holds the rest. */}
      {addsUnder ? (
        <WorkIconButton
          glyph="plus"
          size="sm"
          tabIndex={-1}
          label={t(
            item.depth < WORK_ITEM_DEPTH_MAX ? 'projects.list.addSub' : 'projects.list.addBeside',
          )}
          onClick={(event) => {
            event.stopPropagation();
            ctx.addUnder(item);
          }}
          // Its press 32 over its 28 (`.tmp/ui-rules.md`, Fitts), out to the gap beside it.
          className="relative after:absolute after:-inset-0-5 touch-only:hidden"
        />
      ) : null}
      <WorkIconButton
        glyph="arrow-right"
        size="sm"
        tabIndex={-1}
        label={t('projects.list.open')}
        shortcut="Enter"
        onClick={(event) => {
          event.stopPropagation();
          actions.open(item.id);
        }}
        className="touch-only:hidden"
      />
      <WorkIconButton
        glyph="link"
        size="sm"
        tabIndex={-1}
        label={t('projects.list.copyLink')}
        onClick={(event) => {
          event.stopPropagation();
          ctx.copyLink(item);
        }}
        className="touch-only:hidden"
      />
      <ItemMenu
        work={work}
        actions={actions}
        item={item}
        place="row"
        me={ctx.me}
        label={moreLabel}
        itemsNow={ctx.itemsNow}
        order={ctx.order}
        trigger={
          <WorkIconButton
            glyph="more"
            size="sm"
            tabIndex={-1}
            {...ITEM_MENU_TRIGGER}
            label={moreLabel}
            onClick={(event) => {
              event.stopPropagation();
            }}
            // A finger's 44 across, and no taller than the row, so never onto a neighbour (D-444).
            className="touch-only:relative touch-only:after:absolute touch-only:after:-inset-x-2 touch-only:after:-inset-y-0-5"
          />
        }
        onCopyLink={() => {
          ctx.copyLink(item);
        }}
        onMove={(parent) => {
          ctx.moveUnder(item, parent);
        }}
        onDelete={() => {
          ctx.deleteItem(item);
        }}
      />
    </div>
  );
};

export const titleCell = (cell: RowCell): React.JSX.Element => {
  const { row, item, at, walked, editorOf } = cell;
  const { line, noted, opened, editing, ctx } = row;
  // Under a sub-group a row stands one step in at a desk (D-542); a phone, whose titles need the width, keeps its edge.
  const steps = line.depth - 1 + (line.inset === true && ctx.columns !== null ? 1 : 0);
  return (
    <div
      key="title"
      role="gridcell"
      aria-colindex={at('title')}
      data-row-ground="pinned"
      {...walked('title')}
      className={cn(
        // At a desk it clips, so it is what its sticky quick actions stop at: its own end, not the List's. A phone's has
        // none, and its expand's 44 px press runs past it.
        'relative flex h-full min-w-0 flex-1 items-center gap-2 overflow-hidden pr-2 max-phone:overflow-visible',
        PINNED_ITEM,
      )}
      style={{
        paddingInlineStart: `calc(var(--space-6) * ${String(steps)} + var(--space-1))`,
      }}
    >
      {Array.from({ length: line.depth - 1 }, (_, level) => (
        <span
          key={level}
          aria-hidden="true"
          className={cn(
            'absolute top-0 w-hair bg-table-divider',
            line.last && level === line.depth - 2 ? 'bottom-1/2' : 'bottom-0',
          )}
          style={{ left: `calc(var(--space-6) * ${String(level)} + var(--space-3-25))` }}
        />
      ))}
      {line.depth > 1 && (
        // From its parent's stroke to 2px short of where the row's own content starts (its 4px inset).
        <span
          aria-hidden="true"
          className="absolute top-1/2 h-hair w-3 bg-table-divider"
          style={{ left: `calc(var(--space-6) * ${String(line.depth - 2)} + var(--space-3-5))` }}
        />
      )}
      {chevron(cell)}
      {/* At a desk as wide as its words, so the quick actions after it stand just past them; on a phone, or with its field
      open, to the cell's end. A phone's card starts 12 past the box's room; where a row opens, 16 past the chevron's
      room, where the chevron's 44 px press ends, so the status pill under the title does not cover that press, nor its
      press the pill's. */}
      <span
        className={cn(
          'flex min-w-0 flex-col gap-0-5 max-phone:ml-3 max-phone:gap-1 max-phone:[[data-nested]_&]:ml-4',
          editing === 'title' ? 'flex-1' : 'flex-initial max-phone:flex-1',
        )}
      >
        {/* On a phone the title is 15/20 (`text-row-phone`); the marks beside it keep their own sizes. */}
        <span className="flex min-w-0 items-center gap-2 max-phone:flex-wrap max-phone:text-row-phone">
          {keyWords(cell)}
          {/* Edited, the title's field takes the title's place and what follows it, to the cell's end (spec §7). */}
          {editing === 'title' ? (
            <TitleEditor {...editorOf('title')} />
          ) : (
            <>
              <span
                className={cn(
                  // On a phone a title wraps, at two lines at most (D-458); in a windowed List, whose rows are one 64 height
                  // with the line under the title, at one (G0c UX-H2).
                  'min-w-0 truncate max-phone:flex-1 max-phone:basis-0 max-phone:whitespace-normal max-phone:line-clamp-2 max-phone:[[data-windowed]_&]:line-clamp-1',
                  // The row's first read (D-458): an open item's title the one 500 on the row; a done one steps back.
                  item.state === 'done' ? 'text-ink-tertiary' : 'font-medium text-ink',
                )}
                title={item.title}
              >
                {item.title}
              </span>
              {marks(cell)}
            </>
          )}
        </span>
        {ctx.columns === null ? phoneLine(cell) : null}
      </span>
      {/* A refusal beside the title has the room the quick actions would cover (G0 minor 11), and so has its field. A mark
      alone stands for as long as the bar says the item was left out: a finger's menu button stays beside it. */}
      {opened || (noted?.refused === true && refusalOf(noted)?.said !== true)
        ? null
        : quickActions(cell)}
    </div>
  );
};
