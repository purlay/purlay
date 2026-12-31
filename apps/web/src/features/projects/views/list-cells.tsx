/**
 * The cells of an item's row in the List, one to a column (`list-columns.ts`). Plain functions the row calls as it is drawn, not
 * components: a window holds hundreds of them, and the row is what is memoised (`tree-row.tsx`).
 */
import { useLayoutEffect, useRef, useState } from 'react';
import {
  isFieldRef,
  type FieldRef,
  type ProjectField,
  type SnapshotFieldValue,
  type User,
} from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { movementClass } from '../../../ui/motion';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { timeWords } from '../estimate';
import { fieldCellOf } from '../fields/field-cell';
import { FieldEditor } from '../fields/field-editors';
import { LiveFields } from '../fields/use-offered-field';
import { placeKey } from '../fields/field-values';
import { shortDay } from '../health-words';
import { LabelMark } from '../parts/label-chip';
import { PriorityWord } from '../parts/pill';
import { WorkGlyph } from '../parts/work-glyph';
import { isOverdue } from '../project-work';
import { AssigneeEditor, DayEditor, LabelsEditor, PriorityEditor } from './cell-choice-editors';
import { EstimateEditor, type TitleEditor } from './cell-editor';
import { DueDay } from './due-day';
import { titleCell } from './list-title-cell';
import type { ProjectWork } from './project-views';
import type { RowCell } from './row-cell';
import { COL, PINNED_BOX, chooseBoxClasses } from './row-look';
import { Assignee, Person, StatusMenu } from './row-parts';

/**
 * A field's cell: its words a step under the title's, 13 px in the secondary ink (D-458), so the title is the row's first read
 * and every other column the same quieter voice.
 */
const cellClasses = 'flex h-full min-w-0 items-center px-2 text-control font-normal';
/** A column of numbers: against its end edge, with the 16 px gutter of the spec's numeric cells (review visual N4). */
const endCellClasses =
  'flex h-full min-w-0 items-center justify-end pr-4 pl-2 text-control font-normal';

/**
 * A cell with nothing in it (D-458, #2025): blank at rest, as every empty cell of the List is; where this person may fill it,
 * its hint shows under the pointer and on the cell's keyboard focus; a screen reader, which reads no blank, hears what it lacks.
 */
const Empty = ({
  hint,
  said,
}: {
  readonly hint: string | null;
  readonly said: string;
}): React.JSX.Element => (
  <>
    {hint === null ? null : (
      <span
        aria-hidden="true"
        className="truncate text-ink-tertiary opacity-0 transition-opacity duration-hover ease-standard [[data-cell]:focus-visible_&]:opacity-100 [[data-edits]:hover_&]:opacity-100"
      >
        {hint}
      </span>
    )}
    <VisuallyHidden>{said}</VisuallyHidden>
  </>
);

/**
 * A project's field's editor over its cell (D-457): it holds the item as it was when it opened, which its save is guarded
 * against (#1980), as every cell's editor does. It is drawn once, as it opened: the row drawn again for the value it saved
 * leaves the open editor as it is (a menu of options drawn again in the save's own commit held the value off the screen, D-369);
 * its ends reach the row as the row is now.
 */
const FieldCellEditor = ({
  item,
  itemKey,
  column,
  field,
  value,
  work,
  people,
  me,
  onSave,
  onEnd,
  onDropped,
}: React.ComponentProps<typeof TitleEditor> & {
  readonly column: FieldRef;
  readonly field: ProjectField;
  readonly value: SnapshotFieldValue | undefined;
  readonly work: Pick<ProjectWork, 'members' | 'project' | 'today' | 'fields'>;
  readonly people: readonly User[];
  readonly me: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  const ends = useRef({ onSave, onEnd, onDropped });
  useLayoutEffect(() => {
    ends.current = { onSave, onEnd, onDropped };
  });
  const [editor] = useState(() => (
    <FieldEditor
      field={field}
      value={value}
      label={t('projects.fields.editor.name', { field: field.name, key: itemKey })}
      members={work.members}
      people={people}
      me={me}
      leadId={work.project.leadId}
      today={work.today}
      onChoose={(chosen) => {
        ends.current.onSave({ column, value: chosen }, item);
      }}
      onEnd={(how) => {
        ends.current.onEnd(how);
      }}
      onDropped={() => {
        ends.current.onDropped();
      }}
    />
  ));
  // The editor is not drawn again with the row, so what it may still offer reaches it by context (#2179).
  return <LiveFields value={work.fields}>{editor}</LiveFields>;
};

/**
 * On a phone the box's column costs a title's room (D-383), so it is drawn only while rows are chosen (`data-choosing` on the
 * List, set once a held row or Space chose one, D-415); at rest it stays out of the flow, unseen and untouched, for a screen
 * reader to reach.
 */
const phoneChooseCellClasses =
  'max-phone:pointer-events-none max-phone:absolute max-phone:opacity-0 max-phone:[[data-choosing]_&]:pointer-events-auto max-phone:[[data-choosing]_&]:static max-phone:[[data-choosing]_&]:opacity-100';

const chooseCell = ({ row: { isChosen, ctx }, item, at, t }: RowCell): React.JSX.Element => {
  // Where the List shows its manual order at a desk, a row is carried from its grip, beside its box under the pointer (D-458): a press anywhere else on the row is a click (a cell edits, the title opens), never the start of a drag (D-448).
  const handled = ctx.order === 'ready' && ctx.columns !== null;
  return (
    <div
      key="check"
      role="gridcell"
      aria-colindex={at('check')}
      data-row-ground="pinned"
      className={cn(
        COL.check,
        'relative flex h-full items-center px-2',
        phoneChooseCellClasses,
        PINNED_BOX,
      )}
    >
      {/* Where the List shows its manual order at a desk, a row is carried from its grip, in the 12 px between the box and
      Item under the pointer: the title no longer wears a glyph every row repeats (D-458), and a press anywhere else is a
      click (D-448). Not before the box: the frame clips at its edge, and the 8 px there would put the grip on the box.
      Raised over the box's own wider press, which would otherwise take a press on the grip as a choice. */}
      {handled ? (
        <span
          data-drag-handle=""
          aria-hidden="true"
          className="absolute inset-y-0 right-0 z-raised grid w-3 cursor-grab place-items-center text-ink-tertiary opacity-0 transition-opacity duration-hover ease-standard group-hover:opacity-100 active:cursor-grabbing"
        >
          <WorkGlyph name="grip" size="sm" />
        </span>
      ) : null}
      {/* Every row shows its box, the open one too (D-383: the owner's "always visible"; the design drew none on the open
      row). The open row keeps only its quick actions off. */}
      {!ctx.work.rights.edit ? null : (
        <button
          type="button"
          role="checkbox"
          tabIndex={-1}
          aria-checked={isChosen}
          aria-label={t('projects.list.select', { title: item.title })}
          onClick={(event) => {
            event.stopPropagation();
            ctx.choose(item.id, event.shiftKey);
          }}
          // Drawn at rest on every row (owner, after v0.10.0): a box shown only under the pointer hid that rows can be chosen.
          className={chooseBoxClasses(isChosen)}
        >
          {isChosen && (
            <WorkGlyph
              name="check"
              size="xs"
              className={movementClass('mark-settle', ctx.reduced)}
            />
          )}
        </button>
      )}
    </div>
  );
};

const statusCell = ({
  row: { stop, editing, ctx },
  item,
  at,
  walked,
  editsHere,
  choiceOf,
}: RowCell): React.JSX.Element => (
  <div
    key="status"
    role="gridcell"
    aria-colindex={at('status')}
    {...walked('status')}
    className={cn(cellClasses, 'relative')}
  >
    <StatusMenu
      work={ctx.work}
      move={ctx.moveStatus}
      item={item}
      tabIndex={stop}
      // A status moves a row only where the List is grouped by status: measuring every row for a move that cannot
      // happen forces the page's layout in the change's own task (D-366's budget).
      {...(ctx.grouping === 'status' ? { onBeforeChange: ctx.measure } : {})}
      // At a desk the pill's menu is the cell's editor too (D-448): opened by the cell's keys and a click beside the
      // pill; the pill's own press opens it as it always has.
      {...(editsHere('status')
        ? { cell: { open: editing === 'status', onEnd: choiceOf('status').onEnd } }
        : {})}
    />
  </div>
);

const assigneeCell = ({
  row: { editing, ctx },
  item,
  at,
  walked,
  editsHere,
  choiceOf,
  t,
}: RowCell): React.JSX.Element => (
  <div
    key="assignee"
    role="gridcell"
    aria-colindex={at('assignee')}
    {...walked('assignee')}
    className={cn(cellClasses, 'relative')}
  >
    {item.assigneeId === null ? (
      <Empty
        hint={editsHere('assignee') ? t('projects.list.emptyPerson') : null}
        said={t('projects.list.nobody')}
      />
    ) : (
      <Assignee work={ctx.work} item={item} named={!ctx.facesOnly.has('assignee')} />
    )}
    {editing === 'assignee' ? (
      <AssigneeEditor {...choiceOf('assignee')} work={ctx.work} me={ctx.me} />
    ) : null}
  </div>
);

const startCell = ({
  row: { editing, ctx },
  item,
  at,
  walked,
  editsHere,
  choiceOf,
  t,
  locale,
}: RowCell): React.JSX.Element => (
  <div
    key="start"
    role="gridcell"
    aria-colindex={at('start')}
    {...walked('start')}
    className={cn(cellClasses, 'relative tabular-nums whitespace-nowrap')}
  >
    {item.startsOn === null ? (
      <Empty
        hint={editsHere('start') ? t('projects.list.emptyDay') : null}
        said={t('projects.list.noStart')}
      />
    ) : (
      <span className="text-ink-secondary">{shortDay(locale, item.startsOn)}</span>
    )}
    {editing === 'start' ? (
      <DayEditor {...choiceOf('start')} column="start" today={ctx.work.today} />
    ) : null}
  </div>
);

const dueCell = ({
  row: {
    editing,
    ctx: {
      work: { today },
    },
  },
  item,
  at,
  walked,
  editsHere,
  choiceOf,
  t,
}: RowCell): React.JSX.Element => (
  <div
    key="due"
    role="gridcell"
    aria-colindex={at('due')}
    {...walked('due')}
    className={cn(cellClasses, 'relative tabular-nums whitespace-nowrap')}
  >
    {item.dueOn === null ? (
      <Empty
        hint={editsHere('due') ? t('projects.list.emptyDay') : null}
        said={t('projects.list.noDue')}
      />
    ) : (
      <DueDay due={item.dueOn} late={isOverdue(item, today)} today={today} />
    )}
    {editing === 'due' ? <DayEditor {...choiceOf('due')} column="due" today={today} /> : null}
  </div>
);

const priorityCell = ({
  row: { editing },
  item,
  at,
  walked,
  editsHere,
  choiceOf,
  t,
}: RowCell): React.JSX.Element => (
  <div
    key="priority"
    role="gridcell"
    aria-colindex={at('priority')}
    {...walked('priority')}
    className={cn(cellClasses, 'relative')}
  >
    {item.priority === 'none' ? (
      <Empty
        hint={editsHere('priority') ? t('projects.list.emptyPriority') : null}
        said={t('projects.priority.none')}
      />
    ) : (
      <PriorityWord priority={item.priority} label={t(`projects.priority.${item.priority}`)} />
    )}
    {editing === 'priority' ? <PriorityEditor {...choiceOf('priority')} /> : null}
  </div>
);

const estimateCell = ({
  row: { editing },
  item,
  at,
  walked,
  editsHere,
  editorOf,
  t,
}: RowCell): React.JSX.Element => (
  <div
    key="estimate"
    role="gridcell"
    aria-colindex={at('estimate')}
    {...walked('estimate')}
    className={cn(endCellClasses, 'relative tabular-nums whitespace-nowrap')}
  >
    {item.estimateMinutes === null ? (
      <Empty
        hint={editsHere('estimate') ? t('projects.list.emptyEstimate') : null}
        said={t('projects.list.noEstimate')}
      />
    ) : (
      <span className="text-ink-secondary">{timeWords(t, item.estimateMinutes)}</span>
    )}
    {editing === 'estimate' ? <EstimateEditor {...editorOf('estimate')} /> : null}
  </div>
);

/**
 * As many chips as the column's width holds, then "+n", which a screen reader hears as "and n more labels" (spec §11); the
 * pointer reads every name in the cell's title.
 */
const labelsCell = ({
  row: { editing, ctx },
  worn,
  at,
  walked,
  editsHere,
  choiceOf,
  t,
}: RowCell): React.JSX.Element => {
  const shown = worn.slice(0, ctx.labelsFit);
  const more = worn.length - shown.length;
  return (
    <div
      key="labels"
      role="gridcell"
      aria-colindex={at('labels')}
      {...walked('labels')}
      {...(worn.length === 0 ? {} : { title: worn.map((label) => label.name).join(', ') })}
      className={cn(cellClasses, 'relative gap-2 overflow-hidden')}
    >
      {worn.length === 0 ? (
        <Empty
          hint={editsHere('labels') ? t('projects.list.emptyLabels') : null}
          said={t('projects.list.noLabels')}
        />
      ) : (
        <>
          {shown.map((label) => (
            <LabelMark key={label.id} label={label} />
          ))}
          {more > 0 ? (
            <span className="shrink-0 text-ink-tertiary tabular-nums">
              <span aria-hidden="true">{`+${String(more)}`}</span>
              <VisuallyHidden>{t('projects.list.moreLabels', { count: more })}</VisuallyHidden>
            </span>
          ) : null}
        </>
      )}
      {editing === 'labels' ? (
        <LabelsEditor {...choiceOf('labels')} work={ctx.work} workspaceId={ctx.workspaceId} />
      ) : null}
    </div>
  );
};

/** Who made an item, or last changed it. */
const personCell =
  (column: 'createdBy' | 'editedBy') =>
  ({ row: { ctx }, item, at, walked, t }: RowCell): React.JSX.Element => {
    const personId = column === 'createdBy' ? item.createdBy : item.updatedBy;
    return (
      <div
        key={column}
        role="gridcell"
        aria-colindex={at(column)}
        {...walked(column)}
        className={cellClasses}
      >
        {personId === null ? (
          <Empty hint={null} said={t('projects.list.nobody')} />
        ) : (
          <Person work={ctx.work} personId={personId} named={!ctx.facesOnly.has(column)} />
        )}
      </div>
    );
  };

const editedCell = ({ row: { ctx }, item, at, walked, locale }: RowCell): React.JSX.Element => (
  <div
    key="edited"
    role="gridcell"
    aria-colindex={at('edited')}
    {...walked('edited')}
    className={cn(cellClasses, 'text-ink-secondary tabular-nums whitespace-nowrap')}
  >
    {shortDay(locale, ctx.dayOf(item.updatedAt))}
  </div>
);

/** A project's own field's cell (D-457); none for a column the project no longer has. */
const ownFieldCell = (column: string, cell: RowCell): React.JSX.Element | null => {
  const {
    row: { editing, ctx },
    item,
    t,
    locale,
  } = cell;
  const own = ctx.fieldColumns.get(column);
  if (own === undefined || !isFieldRef(column)) return null;
  const value = item.values?.[placeKey(own.place)];
  return fieldCellOf(column, {
    t,
    locale,
    field: own.field,
    value,
    colIndex: cell.at(column),
    cell: { ...cell.walked(column) },
    edits: cell.editsHere(column),
    people: ctx.valuePeople,
    columnWidth: ctx.choiceWidths.get(column) ?? 0,
    editor:
      editing === column ? (
        <FieldCellEditor
          {...cell.editorOf(column)}
          column={column}
          field={own.field}
          value={value}
          work={ctx.work}
          people={ctx.people}
          me={ctx.me}
        />
      ) : null,
  });
};

const CELLS: ReadonlyMap<string, (cell: RowCell) => React.JSX.Element> = new Map([
  ['check', chooseCell],
  ['title', titleCell],
  ['status', statusCell],
  ['assignee', assigneeCell],
  ['start', startCell],
  ['due', dueCell],
  ['priority', priorityCell],
  ['estimate', estimateCell],
  ['labels', labelsCell],
  ['createdBy', personCell('createdBy')],
  ['editedBy', personCell('editedBy')],
  ['edited', editedCell],
]);

/** The cell of a row by its column's key: the box, Item, then the fields, the project's own among them. */
export const drawCell = (column: string, cell: RowCell): React.JSX.Element | null => {
  const draw = CELLS.get(column);
  return draw === undefined ? ownFieldCell(column, cell) : draw(cell);
};
