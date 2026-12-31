/**
 * A press outside an open card (a day picker, a picker of several, a cell's field), heard before what the press does.
 *
 * The popover library tells of a main-button press outside only once its click has passed, and not at all where the pressed
 * part stopped it: a click that sends a form or takes the card away came first, and what was typed in the card was lost
 * (#3020). Here it is heard by the click's capture on the document, ahead of every handler on the page, and what the card does
 * about it is on the page (`flushSync`) before the pressed part reads it.
 *
 * The click and not the press's start: a finger that goes down and scrolls gives no click, which is why the library waits too,
 * and nothing under the pointer moves between the press and its click. A press that began in the card is no press outside,
 * wherever it ends. Another button gives no click, but the menu it asks for (`contextmenu`) or `auxclick`: heard here too, as the
 * library does not tell of a press outside after one in a card that keeps its presses to itself (#3025).
 */
import { useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';

/** What the browser tells of a whole press: the main button's, another's, and the menu asked for by one or by a long touch. */
const PRESSED = ['click', 'auxclick', 'contextmenu'] as const;

/** Whether `pressed` is in the button that opens `card`, whose own press closes it. */
const onOpener = (card: Element, pressed: Element): boolean =>
  pressed.closest(`[aria-controls="${CSS.escape(card.id)}"]`) !== null;

export const useOutsidePress = (
  open: boolean,
  card: React.RefObject<Element | null>,
  onPress: (onItsOpener: boolean) => void,
): void => {
  const latest = useRef(onPress);
  latest.current = onPress;
  useEffect(() => {
    if (!open) return;
    let began = false;
    const outside = (target: EventTarget | null): target is Element =>
      target instanceof Element && card.current !== null && !card.current.contains(target);
    const onPointerDown = (event: PointerEvent): void => {
      began = outside(event.target);
    };
    const onPressed = (event: MouseEvent): void => {
      const pressed = event.target;
      const ours = began;
      began = false;
      const own = card.current;
      if (!ours || own === null || !outside(pressed)) return;
      flushSync(() => {
        latest.current(onOpener(own, pressed));
      });
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    for (const pressed of PRESSED) document.addEventListener(pressed, onPressed, true);
    return (): void => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      for (const pressed of PRESSED) document.removeEventListener(pressed, onPressed, true);
    };
  }, [open, card]);
};
