/**
 * How wide a text is in the List cells' type (`text-control`), measured on a canvas once per text and kept, so a cell decides
 * what fits without a layout of its own (a cell has no hook or observer of its own, D-369). Read from the type's own tokens,
 * so a change of the scale changes it too; until the page's fonts have come a width is measured but not kept, so a fallback
 * face's never sticks. Where there is no canvas (a test's page) the head's estimate per character stands in.
 */
import { estimatedWidth, type TextWidth } from './field-text';

/** What measures a text: a canvas's 2D context, or what stands in for one. */
export interface TextMeasurer {
  readonly measureText: (text: string) => { readonly width: number };
}

/**
 * A width per text from `measurer`, kept once `settled` says the fonts have come; the estimate where there is nothing to
 * measure on yet.
 */
export const keptWidths = (
  measurer: () => TextMeasurer | null,
  settled: () => boolean,
): TextWidth => {
  const widths = new Map<string, number>();
  return (text) => {
    const kept = widths.get(text);
    if (kept !== undefined) return kept;
    const measuring = measurer();
    if (measuring === null) return estimatedWidth(text);
    const width = measuring.measureText(text).width;
    if (settled()) widths.set(text, width);
    return width;
  };
};

/**
 * The cells' type as a canvas names it, or `null` where its tokens are not on the page: the size and the face of
 * `text-control`, at the regular weight the cells set over it (`font-normal`, `field-cell.tsx`).
 */
const controlFont = (): string | null => {
  const tokens = getComputedStyle(document.documentElement);
  const token = (name: string): string => tokens.getPropertyValue(`--text-control-${name}`).trim();
  const [size, family] = [token('size'), token('family')];
  return size === '' || family === '' ? null : `400 ${size} ${family}`;
};

let canvas: CanvasRenderingContext2D | undefined;

/**
 * The one canvas every width is measured on, made once the page has the type's tokens and a canvas; `null` until then, so
 * a first width asked for before the styles have come does not leave every later one an estimate.
 */
const controlCanvas = (): CanvasRenderingContext2D | null => {
  if (canvas !== undefined) return canvas;
  const font = controlFont();
  const made = font === null ? null : document.createElement('canvas').getContext('2d');
  if (font === null || made === null) return null;
  made.font = font;
  canvas = made;
  return made;
};

export const controlTextWidth: TextWidth = keptWidths(
  controlCanvas,
  () => document.fonts.status === 'loaded',
);
