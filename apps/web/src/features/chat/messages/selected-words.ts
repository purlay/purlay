/**
 * The words the person selected inside one message, for a quote (D-213): null when the selection is elsewhere, empty, or takes in
 * a reference's chip. A chip draws the item's title for this reader, and a quote is a new body that travels to every reader of
 * it, which must never hold a title (D-391); the whole message is quoted instead, and its words hold the label alone.
 */
export const selectedIn = (messageId: string): string | null => {
  const selection = window.getSelection();
  if (selection === null || selection.isCollapsed) return null;
  const inside = (node: Node | null): boolean =>
    (node instanceof Element ? node : node?.parentElement)
      ?.closest('[data-message-id]')
      ?.getAttribute('data-message-id') === messageId;
  if (!inside(selection.anchorNode) || !inside(selection.focusNode)) return null;
  const message = (
    selection.anchorNode instanceof Element
      ? selection.anchorNode
      : selection.anchorNode?.parentElement
  )?.closest('[data-message-id]');
  const chips = message?.querySelectorAll('[data-item-reference]') ?? [];
  for (let at = 0; at < selection.rangeCount; at++) {
    const range = selection.getRangeAt(at);
    if (Array.from(chips).some((chip) => range.intersectsNode(chip))) return null;
  }
  const words = selection.toString().trim();
  return words === '' ? null : words;
};
