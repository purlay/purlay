/**
 * The List's lines that hold one cell across every column: a note or a conflict under its row, a refusal under its heading, and
 * the lines that add an item or a stage in place, and the line a grouping with no item to show has for its rows.
 */
import { startTransition } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { WorkIconButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import { addContainerWords, stageType } from '../project-work';
import { NoteLine } from './cell-conflict';
import { onRowEnter, type ListRowParts, type RowAttributes } from './list-row-parts';
import { SPANNING } from './row-look';
import { RefusalActions } from './row-parts';
import { AddItem } from './tree-add-item';
import type { Line } from './tree-lines';

/** A line of one cell: what every one reads of the List, and the `Parts` of it this kind reads besides. */
interface SpanningProps<Kind extends Line['kind'], Parts extends keyof ListRowParts = never> {
  readonly line: Line & { kind: Kind };
  readonly attributes: RowAttributes;
  readonly parts: Pick<ListRowParts, 'motion' | 'span' | Parts>;
}

/** The row and its one cell, whose box moves with the rows (`innerBox`). */
const SpanningRow = ({
  line,
  attributes,
  parts: { motion, span },
  cellClass,
  onFocus = attributes.onFocus,
  onKeyDown,
  children,
}: SpanningProps<'note' | 'refusal' | 'add' | 'add-stage' | 'empty'> & {
  readonly cellClass?: string;
  readonly onFocus?: React.FocusEventHandler<HTMLElement>;
  readonly onKeyDown?: React.KeyboardEventHandler<HTMLElement>;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <div
    {...attributes}
    role="row"
    onFocus={onFocus}
    onKeyDown={onKeyDown}
    className={cn(attributes.className, 'focus-visible:-outline-offset-focus')}
  >
    <div
      ref={motion.innerBox(line.key)}
      role="gridcell"
      aria-colspan={span}
      style={span === undefined ? undefined : SPANNING}
      className={cellClass}
    >
      {children}
    </div>
  </div>
);

/** → enters the line's buttons, as it enters an item's cells; ← or Escape gives the row back (D-446, D-458). */
const enterButtons = (event: React.KeyboardEvent<HTMLElement>): void => {
  if (event.target !== event.currentTarget || event.key !== 'ArrowRight') return;
  const first = event.currentTarget.querySelector<HTMLElement>('button');
  if (first === null) return;
  event.preventDefault();
  first.focus();
};

export const NoteRow = ({
  line,
  attributes,
  parts,
}: SpanningProps<'note', 'actions' | 'focusBack' | 'heights' | 'edits'>): React.JSX.Element => {
  const { actions, focusBack, heights, edits } = parts;
  const { conflict } = edits;
  const itemId = line.item.id;
  const { conflict: asked } = line;
  const asks = asked !== undefined && conflict.asks === itemId;
  return (
    <SpanningRow
      line={line}
      attributes={attributes}
      parts={parts}
      // The line asking takes the focus as its dialog opens, in the commit that draws it: the stop and the window follow as a
      // transition, so the dialog's frame is not held for a third drawing of the List (D-369, D-458). Its scroll clear of the
      // head and the foot is still made at once.
      onFocus={(event) => {
        if (!asks) {
          attributes.onFocus(event);
          return;
        }
        startTransition(() => {
          attributes.onFocus(event);
        });
      }}
      onKeyDown={enterButtons}
    >
      {asked === undefined ? (
        <NoteLine
          kind="changed"
          words={line.words}
          onHeight={heights.saidFor(line.key)}
          onDone={() => {
            // Answered from its own button, the line goes: the focus goes to the item's row, never the page's body.
            focusBack({ itemId, then: 'row' });
            actions.dismissNote(itemId);
          }}
        />
      ) : (
        <NoteLine
          kind="conflict"
          words={asked.words}
          asking={asks}
          onHeight={heights.saidFor(line.key)}
          onKeep={(how) => {
            conflict.answer(itemId, how, () => {
              actions.dismissNote(itemId);
            });
          }}
          onUseMine={() => {
            conflict.answer(itemId, 'key', asked.useMine);
          }}
        />
      )}
    </SpanningRow>
  );
};

export const RefusalRow = ({
  line,
  attributes,
  parts,
}: SpanningProps<'refusal', 'actions' | 'focusBack'>): React.JSX.Element => {
  const { t } = useI18n();
  const { actions, focusBack } = parts;
  const itemId = line.stage.id;
  return (
    <SpanningRow
      line={line}
      attributes={attributes}
      parts={parts}
      cellClass="h-full pt-2 pb-1 pl-2"
    >
      <div
        {...(line.blocked === undefined ? {} : { 'data-refusal-line': itemId })}
        {...(line.blocked === undefined && line.said !== true ? { role: 'alert' } : {})}
        className="flex items-start gap-2 rounded-row bg-pill-red-bg px-3 py-2 text-note text-pill-red-ink max-phone:flex-wrap"
      >
        <WorkGlyph name="lock" className="mt-hair" />
        <div className="min-w-0 flex-1">
          <b className="font-semibold">{line.words}</b>
          {line.more === undefined ? null : <div className="text-ink-secondary">{line.more}</div>}
        </div>
        {line.blocked === undefined ? null : (
          <RefusalActions itemId={itemId} refusal={line.blocked} actions={actions} />
        )}
        <WorkIconButton
          glyph="close"
          size="sm"
          label={t('common.close')}
          className="text-pill-red-ink hover:bg-refusal-hover hover:text-pill-red-ink"
          onClick={() => {
            focusBack({ itemId, then: 'row' });
            actions.dismissNote(itemId);
          }}
        />
      </div>
    </SpanningRow>
  );
};

/** The quiet button an add line is until it is typed in. */
const ADD_BUTTON =
  'flex h-full w-full items-center gap-2 border-b-hairline border-table-divider max-phone:min-h-touch text-left text-control font-normal text-ink-tertiary transition-colors duration-hover ease-standard hover:bg-table-hover hover:text-accent-text';

export const AddStageRow = ({
  line,
  attributes,
  parts,
}: SpanningProps<'add-stage', 'work' | 'actions'>): React.JSX.Element => {
  const { t, locale } = useI18n();
  const container = stageType(parts.work.project);
  const add = (): void => {
    parts.actions.addContainer?.();
  };
  return (
    <SpanningRow
      line={line}
      attributes={attributes}
      parts={parts}
      cellClass="h-full"
      onKeyDown={onRowEnter(add)}
    >
      <button type="button" tabIndex={-1} onClick={add} className={cn(ADD_BUTTON, 'pl-2')}>
        <WorkGlyph name="flag" />
        {container === undefined ? '' : addContainerWords(t, locale, container)}
      </button>
    </SpanningRow>
  );
};

/** A grouped List of a project that holds its stages alone (#1984): that there is nothing to group, and New item for who may add. */
export const EmptyRow = ({
  line,
  attributes,
  parts,
}: SpanningProps<'empty', 'actions'>): React.JSX.Element => {
  const { t } = useI18n();
  const { newItem } = parts.actions;
  return (
    <SpanningRow
      line={line}
      attributes={attributes}
      parts={parts}
      cellClass="h-full"
      {...(newItem === undefined ? {} : { onKeyDown: onRowEnter(newItem) })}
    >
      <div
        data-empty-row=""
        className="flex h-full items-center gap-2 pl-9 text-control text-ink-secondary max-phone:pl-4"
      >
        {/* Past the box's column, at the words of Item's head and of the totals. */}
        <span className="pl-8 max-phone:pl-0">{t('projects.list.nothingToGroup')}</span>
        {newItem === undefined ? null : (
          <button
            type="button"
            tabIndex={-1}
            onClick={newItem}
            className="font-medium text-accent-text hover:underline max-phone:min-h-touch"
          >
            {t('projects.toolbar.newItem')}
          </button>
        )}
      </div>
    </SpanningRow>
  );
};

/** The line a row's quick add opened: drawn only while it is typed in. */
export const QuickAddRow = ({
  line,
  depth,
  attributes,
  parts,
}: SpanningProps<'add', 'work' | 'adds' | 'list' | 'handle' | 'heights'> & {
  readonly depth: number;
}): React.JSX.Element => {
  const { adds, list, handle, heights, work } = parts;
  const parentId = line.stage.id;
  return (
    <SpanningRow line={line} attributes={attributes} parts={parts} cellClass="h-full">
      <AddItem
        target={{ parent: line.stage, projectId: work.project.id }}
        depth={depth}
        glyph={false}
        onSaid={heights.saidFor(line.key)}
        onClose={(how) => {
          const from = adds.under.find((under) => under.parentId === parentId)?.from ?? parentId;
          adds.closeUnder(parentId);
          // Cancelled from the keyboard: back to the row whose quick add opened it. Left: the focus is where it went.
          const at = list.index.get(from);
          if (how === 'cancel' && at !== undefined) handle.current?.focusRow(at);
        }}
      />
    </SpanningRow>
  );
};

/** A stage's own add line, its last: a button until it is typed in. */
export const AddRow = ({
  line,
  attributes,
  parts,
}: SpanningProps<'add', 'work' | 'adds' | 'shown' | 'handle' | 'heights'>): React.JSX.Element => {
  const { t } = useI18n();
  const { adds, shown, handle, heights, work } = parts;
  const { stage } = line;
  const openLine = (): void => {
    adds.openStage(stage.id);
  };
  return (
    <SpanningRow
      line={line}
      attributes={attributes}
      parts={parts}
      cellClass="h-full"
      onKeyDown={onRowEnter(openLine)}
    >
      {adds.stages.has(stage.id) ? (
        <AddItem
          target={{ parent: stage, projectId: work.project.id }}
          depth={1}
          glyph={false}
          onSaid={heights.saidFor(line.key)}
          onClose={(how) => {
            adds.closeStage(stage.id);
            // Cancelled from the keyboard: back to the line it was opened from, so the keyboard carries on from where it was.
            // Left for somewhere else: the focus stays where the person put it.
            const at = shown.indexOf(line);
            if (how === 'cancel' && at !== -1) handle.current?.focusRow(at);
          }}
        />
      ) : (
        <button type="button" tabIndex={-1} onClick={openLine} className={cn(ADD_BUTTON, 'pl-11')}>
          <WorkGlyph name="plus" />
          {t('projects.list.addTo', { stage: stage.title })}
        </button>
      )}
    </SpanningRow>
  );
};
