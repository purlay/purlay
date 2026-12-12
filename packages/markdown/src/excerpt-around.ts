/**
 * A line of words cut to `max` characters around the place a label is first found (D-395), so a row of "Mentioned in" shows the
 * reference and not only the start of a long text. Whole characters (never half a surrogate pair), and an ellipsis where
 * words were cut. Without the label, or when it is not in the words, the start.
 */
const ELLIPSIS = '…';

/** How much of the line before the label is kept, a third of the whole. */
const LEAD_SHARE = 3;

export const excerptAround = (words: string, label: string | undefined, max: number): string => {
  const characters = Array.from(words);
  if (characters.length <= max) return words;
  const at = label === undefined ? -1 : words.indexOf(label);
  const centre = at < 0 ? 0 : Array.from(words.slice(0, at)).length;
  const start = Math.max(
    0,
    Math.min(centre - Math.floor(max / LEAD_SHARE), characters.length - max),
  );
  const end = start + max;
  return `${start > 0 ? ELLIPSIS : ''}${characters.slice(start, end).join('')}${end < characters.length ? ELLIPSIS : ''}`;
};
