/** The List's headings as rows: a group's of a grouped List, a stage's of the plan. What each shows is its cell's. */
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { useHeadCalcs } from './group-calcs';
import { GroupCell, groupSpoken } from './group-head';
import { inTwoLevels, type GroupLine } from './group-lines';
import { onRowEnter, type ListRowParts, type RowAttributes } from './list-row-parts';
import { StageCell } from './stage-cell';
import { keyOfLine, stageCount, type Line } from './tree-lines';
import { DEFAULT_DENSITY } from './view-state';

/** What every heading reads of the List. */
type HeadingParts = Pick<ListRowParts, 'work' | 'view' | 'phone' | 'span' | 'list' | 'motion'>;

/** Whether a heading is the List's first line at a desk: it sits closer to the head row. */
const isFirst = (line: Line, { phone, list: { lines } }: HeadingParts): boolean =>
  !phone && lines[0] !== undefined && keyOfLine(line) === keyOfLine(lines[0]);

const isAiry = ({ view }: HeadingParts): boolean => (view.density ?? DEFAULT_DENSITY) !== 'compact';

export const GroupRow = ({
  line,
  index,
  attributes,
  parts,
}: {
  readonly line: GroupLine;
  readonly index: number;
  readonly attributes: RowAttributes;
  readonly parts: HeadingParts & Pick<ListRowParts, 'ctx' | 'folds' | 'handle'>;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const { folds, handle } = parts;
  const calcs = useHeadCalcs(line.fold);
  return (
    <div
      {...attributes}
      role="row"
      aria-level={line.level}
      aria-posinset={line.posInSet}
      aria-setsize={line.setSize}
      // What it holds is a level under it, shown or folded (D-445).
      aria-expanded={line.expanded}
      aria-label={groupSpoken(line, t, format.percent, calcs)}
      data-group-row={line.fold}
      onClick={() => {
        folds.toggleGroup(line, !line.expanded);
        // A click anywhere on the heading leaves the focus on it, so the arrows go on from there.
        handle.current?.focusRow(index);
      }}
      // Enter folds and opens a group's heading, as ← and → do (spec §5).
      onKeyDown={onRowEnter(() => {
        folds.toggleGroup(line, !line.expanded);
      })}
      className={cn(attributes.className, 'cursor-default focus-visible:-outline-offset-focus')}
    >
      <GroupCell
        line={line}
        // The work as every row reads it alike, so an item's change draws no heading but its own groups'.
        work={parts.ctx.work}
        span={parts.span}
        band={!parts.phone || inTwoLevels(line)}
        first={isFirst(line, parts)}
        airy={isAiry(parts)}
        onToggle={folds.foldFromHeading}
        boxRef={parts.motion.innerBox(line.key)}
      />
    </div>
  );
};

export const StageRow = ({
  line,
  attributes,
  placed,
  dropLine,
  parts,
}: {
  readonly line: Line & { kind: 'stage' };
  readonly attributes: RowAttributes;
  /** What a carried row's place wears over the row's own (`list-rows.tsx`). */
  readonly placed: React.HTMLAttributes<HTMLElement>;
  readonly dropLine: React.ReactNode;
  readonly parts: HeadingParts & Pick<ListRowParts, 'actions' | 'stages' | 'drag' | 'reorderByKey'>;
}): React.JSX.Element => {
  const { work, view, actions, phone, stages, drag, list, reorderByKey } = parts;
  const { item } = line;
  const count = list.filteredProgress?.get(item.id) ?? stageCount(list.tree, item.id);
  // Enter on a stage's heading opens the stage in the panel, as on any item's row.
  const openOnEnter = onRowEnter(() => {
    actions.open(item.id);
  });
  return (
    <div
      {...attributes}
      role="row"
      aria-level={1}
      aria-expanded={line.hasChildren ? line.expanded : undefined}
      aria-current={view.openId === item.id ? 'true' : undefined}
      data-stage-row=""
      {...placed}
      onPointerDown={(event) => {
        if (work.rights.containers) drag.pointerDown(event, item);
      }}
      onClickCapture={(event) => {
        // The end of a drag is not a click on the heading's controls.
        if (drag.consumeClick()) event.stopPropagation();
      }}
      onKeyDown={(event) => {
        if (
          event.target instanceof Node &&
          event.currentTarget.contains(event.target) &&
          reorderByKey(event, item, work.rights.containers)
        )
          return;
        openOnEnter(event);
      }}
      className={cn(attributes.className, 'group focus-visible:-outline-offset-focus')}
    >
      <StageCell
        inner={parts.motion.inner}
        line={line}
        total={count.total}
        done={count.done}
        share={count.share}
        estimateMinutes={count.estimateMinutes}
        band={!phone}
        today={work.today}
        edit={work.rights.edit}
        containers={work.rights.containers}
        canClose={stages.canClose}
        canReopen={stages.canReopen}
        noun={stages.noun}
        stop={attributes.tabIndex}
        span={parts.span}
        actions={stages.stageActions}
        first={isFirst(line, parts)}
        airy={isAiry(parts)}
      />
      {dropLine}
    </div>
  );
};
