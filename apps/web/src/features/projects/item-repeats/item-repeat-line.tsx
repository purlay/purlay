/**
 * The item panel's line for an item that repeats (D-521): how often and when next, a button that opens the Repeat window. An item that
 * does not repeat has no line, nor does one in an archived project or one a guest reads, whom repeats are not shown.
 */
import { useLayoutEffect, useRef } from 'react';
import type { ItemRead, RepeatRead } from '../../../data/endpoints/projects-item-repeats';
import { useI18n } from '../../../i18n/i18n-provider';
import { stopsIn } from '../../../ui/layers';
import { Prop, propButtonClasses } from '../item-fields';
import { useToday } from '../today';
import { lineWords } from './repeat-words';

const Line = ({
  repeat,
  onOpen,
}: {
  readonly repeat: RepeatRead;
  readonly onOpen: () => void;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const today = useToday();
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const leaving = button.current;
    return (): void => {
      if (leaving === null || document.activeElement !== leaving) return;
      // Its repeat was deleted in the window that gave it the focus back: the property before it takes that, never the page's body.
      const stops = stopsIn(leaving.closest('[data-item-panel]') ?? document.body);
      stops[stops.indexOf(leaving) - 1]?.focus();
    };
  }, []);
  return (
    <Prop glyph="repeat" label={t('projects.itemRepeats.label')}>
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
        <span className="min-w-0 wrap-anywhere">{lineWords(t, locale, repeat, today)}</span>
      </button>
    </Prop>
  );
};

export const ItemRepeatLine = ({
  item,
  canEdit,
  onOpen,
}: {
  /** As it was read whole; undefined until then. */
  readonly item: ItemRead | undefined;
  readonly canEdit: boolean;
  /** Absent where there is no way in. */
  readonly onOpen: ((itemId: string) => void) | undefined;
}): React.JSX.Element | null =>
  item?.repeat === undefined || !canEdit || onOpen === undefined ? null : (
    <Line
      repeat={item.repeat}
      onOpen={() => {
        onOpen(item.id);
      }}
    />
  );
