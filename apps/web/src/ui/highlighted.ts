/**
 * What a list's row says of the keys or the pointer standing on it, where the field keeps the focus: the mark a menu's item
 * carries, which `reached-forced` draws (D-518). `aria-selected` stays the list's own.
 */
export const highlighted = (reached: boolean): { readonly 'data-highlighted': '' | undefined } => ({
  'data-highlighted': reached ? '' : undefined,
});
