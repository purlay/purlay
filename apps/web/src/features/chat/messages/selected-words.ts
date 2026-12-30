import { readSelection, type Selected } from '../../../lib/selection';

const messageAround = (node: Node): Element | null =>
  (node instanceof Element ? node : node.parentElement)?.closest('[data-message-id]') ?? null;

/**
 * The words the person selected inside one message, for a quote (D-213): null when the selection is elsewhere, empty, or takes in
 * a reference's chip. A chip draws the item's title for this reader, and a quote is a new body that travels to every reader of
 * it, which must never hold a title (D-391); the whole message is quoted instead, and its words hold the label alone.
 * `selected` is a selection read earlier, where a field has the focus by now.
 */
export const selectedIn = (
  messageId: string,
  selected: Selected | null = readSelection(),
): string | null => {
  if (selected === null || selected.ranges.length === 0) return null;
  for (const range of selected.ranges) {
    const message = messageAround(range.startContainer);
    if (message?.getAttribute('data-message-id') !== messageId) return null;
    if (messageAround(range.endContainer) !== message) return null;
    const chips = message.querySelectorAll('[data-item-reference]');
    if (Array.from(chips).some((chip) => range.intersectsNode(chip))) return null;
  }
  const words = selected.words.trim();
  return words === '' ? null : words;
};
