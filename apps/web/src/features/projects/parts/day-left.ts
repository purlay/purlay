/**
 * What becomes of a day typed into the day picker (`day-picker.tsx`) and left: it is picked, as a field saves on leaving.
 * What is no day, or past a bound, changes nothing, and Escape is not this: it puts the day back. With no one day (the bar's,
 * for every chosen row) a typed day is taken by Enter alone: a stray press must not change many items at once.
 */
import { useEffect, useRef } from 'react';
import { useOutsidePress } from '../../../ui/use-outside-press';
import { readTypedDay } from './day-picker-model';

interface DayLeft {
  readonly open: boolean;
  readonly card: React.RefObject<Element | null>;
  /** Set once the picker is closing: what is told of the leaving after that picks nothing. */
  readonly closing: React.RefObject<boolean>;
  readonly typed: string;
  /** The field is emptied as its day is picked, so the day is picked once whatever is told of the leaving after. */
  readonly setTyped: (typed: string) => void;
  readonly value: string | null | undefined;
  readonly today: string;
  readonly locale: string;
  readonly allowed: (day: string) => boolean;
  readonly onChange: (day: string) => void;
  /** Closes the picker: a press outside, and not on its own button. */
  readonly close: () => void;
}

export const useDayLeft = ({
  open,
  card,
  closing,
  typed,
  setTyped,
  value,
  today,
  locale,
  allowed,
  onChange,
  close,
}: DayLeft): {
  /** For the leavings that are no main-button press: the focus taken, another button. */
  readonly keepTyped: () => void;
  /** Whether a press outside closed it: the focus then stays with what was pressed. */
  readonly pressedAway: React.RefObject<boolean>;
} => {
  const pressedAway = useRef(false);
  useEffect(() => {
    if (open) pressedAway.current = false;
  }, [open]);
  const keepTyped = (): void => {
    if (closing.current || value === undefined) return;
    const read = readTypedDay(typed, today, locale);
    if (read === 'unreadable' || read.day === null || !allowed(read.day)) return;
    setTyped('');
    if (read.day !== value) onChange(read.day);
  };
  useOutsidePress(open, card, (onItsButton) => {
    if (closing.current) return;
    keepTyped();
    // Its own button closes it by itself.
    if (onItsButton) return;
    closing.current = true;
    pressedAway.current = true;
    close();
  });
  return { keepTyped, pressedAway };
};
