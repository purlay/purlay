/** The rows of a searched select's list (`field-editors.tsx`): what the typed words find, and what each row is. */
import { savedViewNameKey, type ProjectField } from '@purlay/types';

type Options = Extract<ProjectField, { readonly options: unknown }>['options'];

/** One row: an option by its place, the choice that clears the field, or its options' dialog. */
export type OptionRow =
  | { readonly kind: 'option'; readonly place: number }
  | { readonly kind: 'clear' }
  | { readonly kind: 'manage' };

/** The options the words find; with none typed all of them, then what a value and the right to manage add. */
export const optionRows = (
  options: Options,
  typed: string,
  chosen: boolean,
  manages: boolean,
): readonly OptionRow[] => {
  const key = savedViewNameKey(typed.trim());
  const found = options.flatMap((option, place): OptionRow[] =>
    key === '' || savedViewNameKey(option.name).includes(key) ? [{ kind: 'option', place }] : [],
  );
  if (key !== '') return found;
  return [
    ...found,
    ...(chosen ? [{ kind: 'clear' } as const] : []),
    ...(manages ? [{ kind: 'manage' } as const] : []),
  ];
};

/** What a row is, whatever place it takes: its option, or what it does. */
export const rowKey = (options: Options, row: OptionRow | undefined): string =>
  row?.kind === 'option' ? (options[row.place]?.id ?? '') : (row?.kind ?? '');
