/**
 * How wide My work's key column is (audit F10): as wide as the widest key the list draws, measured, never guessed. Rows of many
 * projects share the list, so the keys differ in length (`OD-1`, `OBP-122`, a ten-letter key), and one column for all of them
 * lets every title start at one place while the titles keep every pixel the keys do not need.
 *
 * The keys are set out of sight in the key's own type (`KEY_TEXT`), one of each shape (`keyShapesOf`), and the widest is read
 * once they are laid out, and again whenever their box changes size, as when the face finishes loading. The row's floor is the
 * List's key column (`size-key`), so a list of short keys draws as the List does.
 */
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { keyShapesOf } from './model';

/** The key's type: the row's key and the probe that measures it read the same classes, so the width read is the width drawn. */
export const KEY_TEXT = 'text-fine-loose text-ink-tertiary tabular-nums whitespace-nowrap';

const KeyProbe = ({
  shapes,
  onWidth,
}: {
  readonly shapes: readonly string[];
  readonly onWidth: (width: number | null) => void;
}): React.JSX.Element => {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return;
    // Rounded up, so the widest key never loses a fraction of a pixel to the column.
    const measure = (): void => {
      onWidth(shapes.length === 0 ? null : Math.ceil(element.getBoundingClientRect().width));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return (): void => {
      observer.disconnect();
    };
  }, [shapes, onWidth]);
  return (
    <div
      ref={box}
      aria-hidden="true"
      className="pointer-events-none invisible absolute top-0 left-0 flex w-max flex-col"
    >
      {shapes.map((shape) => (
        <span key={shape} className={KEY_TEXT}>
          {shape}
        </span>
      ))}
    </div>
  );
};

/**
 * The key column for a list of these keys (`''` for a row with none): its width, `null` until measured or while no row has a
 * key, and the probe that measures it, drawn inside a positioned box of the list.
 */
export const useKeyColumn = (
  keys: readonly string[],
): { readonly width: number | null; readonly probe: React.JSX.Element } => {
  // Kept while the shapes are the same, whatever array they came in: the probe measures again only when a shape changes.
  const joined = keyShapesOf(keys).join('\n');
  const shapes = useMemo(() => (joined === '' ? [] : joined.split('\n')), [joined]);
  const [width, setWidth] = useState<number | null>(null);
  return { width, probe: <KeyProbe shapes={shapes} onWidth={setWidth} /> };
};
