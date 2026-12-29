/**
 * Keeps the caret of a field as something outside the dialog takes its focus: the menu that opened the dialog gives it to its
 * button once its exit has ended. Radix brings the focus back at once and selects the field, and the next key would replace it all.
 */
export const keepCaret = ({
  currentTarget: field,
  relatedTarget: next,
}: React.FocusEvent<HTMLInputElement>): void => {
  if (next === null || field.closest('[role="dialog"]')?.contains(next) !== false) return;
  const { selectionStart, selectionEnd } = field;
  // After Radix, which does it in this same turn.
  queueMicrotask(() => {
    if (document.activeElement === field) field.setSelectionRange(selectionStart, selectionEnd);
  });
};
