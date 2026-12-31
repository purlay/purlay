/**
 * The project's fields on a Board card (D-457, D-458, F7, the approved `board` screen): one line under the badges and over the
 * foot, each value in the List cell's marks (`fieldValueOf`): a choice its dot and name, a person their face and name, an amount
 * and a day after their kind's small glyph. A ticked checkbox reads as the check and the field's name, since "Yes" alone on a card
 * says nothing; an empty value takes no room. Each value's field is said under the pointer, and to a screen reader in the card's
 * name (`cardFieldWords`).
 *
 * A card draws at most the project's eight values, each one node of its own, by plain functions inside the card's drawing: no
 * component, hook or context read per value (D-369, as the List's cells).
 */
import type { ProjectField, SnapshotItem, User } from '@purlay/types';
import type { Locale, Translate } from '../../../i18n/types';
import { cn } from '../../../ui/cn';
import { glyphOf } from '../fields/field-kinds';
import { fieldValueOf } from '../fields/field-cell';
import { valueWords } from '../fields/field-text';
import { placeKey } from '../fields/field-values';
import { WorkGlyph } from '../parts/work-glyph';

/** A field a card shows, with its place among the project's fields, which an item's values are keyed by. */
export interface CardField {
  readonly field: ProjectField;
  readonly place: number;
}

/** How many of a multi-select's choices a card shows before "+n": as the List's cell. */
const CHOICES_SHOWN = 2;

/** The kinds whose value follows a small glyph of its kind: an amount, a rate or a number, and a day. */
const GLYPHED: ReadonlySet<ProjectField['kind']> = new Set(['number', 'date']);

/** One value as the card draws it; `null` for none, which takes no room. */
const cardValueOf = (
  t: Translate,
  locale: Locale,
  { field, place }: CardField,
  item: SnapshotItem,
  people: readonly User[],
): React.JSX.Element | null => {
  const value = item.values?.[placeKey(place)];
  if (value === undefined) return null;
  const words = valueWords(t, locale, field, value, people);
  // A box holds a value only ticked: the server keeps no unticked one.
  const shown =
    field.kind === 'checkbox' ? (
      <>
        <WorkGlyph name="check" size="xs" className="shrink-0 text-pill-green-ink" />
        <span className="min-w-0 truncate">{field.name}</span>
      </>
    ) : (
      fieldValueOf(t, locale, field, value, people, { choices: CHOICES_SHOWN })
    );
  if (shown === null || words === null) return null;
  return (
    <span
      key={field.id}
      data-card-value={field.id}
      title={t('projects.board.cardField', { field: field.name, value: words })}
      className="inline-flex min-w-0 items-center gap-1"
    >
      {GLYPHED.has(field.kind) ? (
        <WorkGlyph name={glyphOf(field)} size="xs" className="shrink-0 text-ink-tertiary" />
      ) : null}
      {shown}
    </span>
  );
};

/**
 * The card's line of values, `null` where it holds none of the fields shown. `fixed`, its card is one height (a windowed column):
 * the line stays one line and what passes its edge is cut, as the foot's facts.
 */
export const cardValuesOf = (
  t: Translate,
  locale: Locale,
  fields: readonly CardField[],
  item: SnapshotItem,
  people: readonly User[],
  fixed: boolean,
): React.JSX.Element | null => {
  if (fields.length === 0 || item.values === undefined) return null;
  const values = fields.flatMap((shown) => {
    const value = cardValueOf(t, locale, shown, item, people);
    return value === null ? [] : [value];
  });
  if (values.length === 0) return null;
  return (
    <div
      data-card-values=""
      className={cn(
        'flex min-h-pill-sm min-w-0 items-center gap-x-3 text-fine text-ink-secondary',
        fixed ? 'overflow-hidden whitespace-nowrap *:shrink-0' : 'flex-wrap gap-y-1',
      )}
    >
      {values}
    </div>
  );
};

/** The card's values in words for its name (`projects.board.cardName`): "Segment: Corporate" for each value it holds. */
export const cardFieldWords = (
  t: Translate,
  locale: Locale,
  fields: readonly CardField[],
  item: SnapshotItem,
  people: readonly User[],
): readonly string[] =>
  fields.flatMap(({ field, place }) => {
    const words = valueWords(t, locale, field, item.values?.[placeKey(place)], people);
    if (words === null) return [];
    // A ticked box is said by its field's name, as the card draws it.
    if (field.kind === 'checkbox') return [field.name];
    return [t('projects.board.cardField', { field: field.name, value: words })];
  });
