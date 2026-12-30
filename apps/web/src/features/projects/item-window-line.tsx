/** A line of the item panel that opens a window (how it repeats, the person's reminders), and that comes and goes with what it says. */
import { useLayoutEffect, useRef } from 'react';
import { stopsIn } from '../../ui/layers';
import { Prop, propButtonClasses } from './item-fields';
import type { WorkGlyphName } from './parts/work-glyph';

export const ItemWindowLine = ({
  glyph,
  label,
  words,
  onOpen,
}: {
  readonly glyph: WorkGlyphName;
  readonly label: string;
  readonly words: string;
  readonly onOpen: () => void;
}): React.JSX.Element => {
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const leaving = button.current;
    return (): void => {
      if (leaving === null || document.activeElement !== leaving) return;
      // What it said was taken away in the window that gave it the focus back: the property before it takes that, never the page's body.
      const stops = stopsIn(leaving.closest('[data-item-panel]') ?? document.body);
      stops[stops.indexOf(leaving) - 1]?.focus();
    };
  }, []);
  return (
    <Prop glyph={glyph} label={label}>
      <button
        ref={button}
        type="button"
        aria-haspopup="dialog"
        onClick={({ currentTarget }) => {
          // Safari gives a pressed button no focus: the window would give it back to the page, not to the line that opened it.
          currentTarget.focus();
          onOpen();
        }}
        className={propButtonClasses}
      >
        <span className="min-w-0 wrap-anywhere">{words}</span>
      </button>
    </Prop>
  );
};
