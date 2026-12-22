/**
 * The project's fields a Board's cards show (D-457 point 11, F7): none until the view's owner shows one from Card options, so a
 * field made later starts hidden on every Board, and a view saved before fields shows none. Kept where the List keeps its
 * columns, which a Board never wrote: `cols=` in the address and `columns.order` in a definition, there naming only the fields
 * its cards show (`f:` and the field's id), sorted, each once. No new clause: the stored contract already takes field
 * references in `columns.order` (D-457 point 11), and a server or an older web reads it as it reads any view naming a field.
 */
import {
  SAVED_VIEW_COLUMNS_MAX,
  isFieldRef,
  type FieldRef,
  type SavedViewDefinition,
} from '@purlay/types';

const LIST = ',';

/** Field references as a state keeps them: each once, sorted, at most what a definition's columns hold. */
const canonicalCard = (keys: readonly string[]): readonly FieldRef[] =>
  [...new Set(keys.filter(isFieldRef))].toSorted().slice(0, SAVED_VIEW_COLUMNS_MAX);

/** The card part of a state: left out where it names none. */
export const cardPart = (keys: readonly string[]): { readonly card?: readonly FieldRef[] } => {
  const card = canonicalCard(keys);
  return card.length === 0 ? {} : { card };
};

/** The fields a card shows as `cols=` writes them on a Board, canonical, so the same choice is the same address: nothing for none. */
export const cardAddress = (card: readonly FieldRef[] | undefined): string | null =>
  card === undefined || card.length === 0 ? null : canonicalCard(card).join(LIST);

/** The fields a card shows that an address names (`cols=`); anything that is no field's reference is dropped. */
export const cardIn = (search: string): { readonly card?: readonly FieldRef[] } =>
  cardPart(new URLSearchParams(search).get('cols')?.split(LIST) ?? []);

/** The fields a card shows as a definition keeps them: `columns.order`, left out for none. */
export const savedCardOf = (
  card: readonly FieldRef[] | undefined,
): Pick<SavedViewDefinition, 'columns'> =>
  card === undefined || card.length === 0 ? {} : { columns: { order: [...card] } };

/** The fields a card shows that a definition keeps. */
export const cardOfDefinition = (
  definition: SavedViewDefinition,
): { readonly card?: readonly FieldRef[] } => cardPart(definition.columns?.order ?? []);

/**
 * Whether a view other than the List keeps in `columns` only what it draws: field references in the order, no widths. Anything
 * else is a later build's, which a Save here would drop (D-431).
 */
export const drawsCardColumns = (columns: SavedViewDefinition['columns']): boolean =>
  columns === undefined ||
  (columns.widths === undefined && (columns.order ?? []).every((key) => isFieldRef(key)));
