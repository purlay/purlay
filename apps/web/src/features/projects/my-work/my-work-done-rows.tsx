/** Done lately's lines in My work's list (D-413): its heading, its note and its records. */
import { cn } from '../../../ui/cn';
import type { RowAttributes } from '../../../ui/windowed-rows';
import { DoneHeadCells, DoneNoteCells, DoneRowCells, type DoneLine } from './done-lately';

export const DoneHeadRow = ({
  line,
  attributes,
  onToggle,
}: {
  readonly line: Extract<DoneLine, { kind: 'doneHead' }>;
  readonly attributes: RowAttributes;
  readonly onToggle: () => void;
}): React.JSX.Element => (
  <div
    {...attributes}
    role="row"
    data-line="done-head"
    data-collapsed={String(line.collapsed)}
    onKeyDown={(event) => {
      if (event.target !== event.currentTarget) return;
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      onToggle();
    }}
    className={cn(attributes.className, 'focus-visible:-outline-offset-focus')}
  >
    <DoneHeadCells place="list" count={line.count} collapsed={line.collapsed} onToggle={onToggle} />
  </div>
);

export const DoneNoteRow = ({
  line,
  attributes,
  onRetry,
}: {
  readonly line: Extract<DoneLine, { kind: 'doneNote' }>;
  readonly attributes: RowAttributes;
  readonly onRetry: () => void;
}): React.JSX.Element => (
  <div
    {...attributes}
    role="row"
    data-line="done-note"
    onKeyDown={(event) => {
      if (event.target !== event.currentTarget || event.key !== 'Enter') return;
      if (line.note.kind !== 'failed') return;
      event.preventDefault();
      onRetry();
    }}
    className={cn(attributes.className, 'focus-visible:-outline-offset-focus')}
  >
    <DoneNoteCells place="list" note={line.note} onRetry={onRetry} />
  </div>
);

export const DoneItemRow = ({
  line: { item },
  attributes,
  onOpen,
  ...cells
}: {
  readonly line: Extract<DoneLine, { kind: 'done' }>;
  readonly attributes: RowAttributes;
  readonly onOpen: () => void;
} & Pick<
  React.ComponentProps<typeof DoneRowCells>,
  'project' | 'health' | 'today' | 'keyWidth'
>): React.JSX.Element => (
  <div
    {...attributes}
    role="row"
    data-line="done"
    data-item={item.id}
    onClick={onOpen}
    onKeyDown={(event) => {
      if (event.target !== event.currentTarget) return;
      if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        // A record has no place to move to; the keys stay the list's, never chat's next unread.
        event.preventDefault();
        return;
      }
      if (event.key !== 'Enter') return;
      event.preventDefault();
      onOpen();
    }}
    className={cn(
      attributes.className,
      'cursor-default hover:bg-table-hover focus-visible:-outline-offset-focus',
    )}
  >
    <DoneRowCells place="list" item={item} {...cells} />
  </div>
);
