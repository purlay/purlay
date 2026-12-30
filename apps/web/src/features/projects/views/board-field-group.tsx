/**
 * The Board's Group menu's fields (D-457, F7, the approved `board-group` screen): after Status, Assignee, Priority (#2209) and
 * Label (D-528),
 * each of the project's single-select fields, whose options become the columns. A person field and a checkbox are not offered
 * (the owner's ruling: a person's columns would read as Assignee's, a box's two say little). Chosen, the field is the view's
 * one grouping, `f:` and its id, as the List's grouping by a field is (F6).
 */
import type { FieldRef, ProjectField, TreeGrouping } from '@purlay/types';
import { glyphOf } from '../fields/field-kinds';
import { fieldColumnOf } from '../fields/field-text';
import type { CardAccent } from '../parts/card-options';
import { WorkGlyph } from '../parts/work-glyph';
import { WorkMenuChoice } from '../parts/work-menu';
import {
  boardGroupingOf,
  columnsSayOf,
  isSelectField,
  type BoardGrouping,
  type SelectField,
} from './board-lanes';

/** What the Board groups by, for the toolbar, which does not ask which labels its columns are. */
const boardKindOf = (
  grouping: TreeGrouping | null,
  fields: readonly ProjectField[],
): BoardGrouping => boardGroupingOf(grouping, fields, []);

/**
 * The field the Board's columns are made of now: the view's grouping, while it is a single select of the project; else none,
 * and the columns are the statuses or the people.
 */
export const boardLaneField = (
  grouping: TreeGrouping | null,
  fields: readonly ProjectField[],
): SelectField | null => {
  const board = boardKindOf(grouping, fields);
  return board.kind === 'field' ? board.field : null;
};

/**
 * Which of the Board's own Group choices is the view's (#2209): Assignee, Priority or Label (D-528), else `null`, Status, which a field the
 * Board does not draw falls back to too; a single-select field's is `boardLaneField`'s.
 */
export const boardOwnGrouping = (
  grouping: TreeGrouping | null,
  fields: readonly ProjectField[],
): 'assignee' | 'priority' | 'label' | null => {
  const board = boardKindOf(grouping, fields);
  if (board.kind === 'person') return 'assignee';
  return board.kind === 'priority' || board.kind === 'label' ? board.kind : null;
};

/** What the Board's columns say of a card, from the view's grouping: its colour not offered in Card options (`columnsSayOf`). */
export const boardColumnsSay = (
  grouping: TreeGrouping | null,
  fields: readonly ProjectField[],
): CardAccent => columnsSayOf(boardKindOf(grouping, fields));

export const BoardFieldGroupChoices = ({
  fields,
  chosen,
  onChoose,
}: {
  readonly fields: readonly ProjectField[];
  readonly chosen: SelectField | null;
  readonly onChoose: (field: FieldRef) => void;
}): React.JSX.Element => (
  <>
    {/* The project's single-select fields, in its order. */}
    {fields.filter(isSelectField).map((field) => (
      <WorkMenuChoice
        key={field.id}
        checked={chosen?.id === field.id}
        mark={<WorkGlyph name={glyphOf(field)} className="text-ink-tertiary" />}
        onSelect={() => {
          onChoose(fieldColumnOf(field));
        }}
      >
        {field.name}
      </WorkMenuChoice>
    ))}
  </>
);
