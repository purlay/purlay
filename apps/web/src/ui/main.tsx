/**
 * The page's one `<main>`, the target of the skip link and of the focus the router
 * moves on every navigation (`app/app.tsx`).
 *
 * `tabIndex={-1}`: focusable by script and by a click, never by Tab, so moving focus
 * here announces the new content without putting an extra stop in the tab order. A
 * screen renders exactly one.
 *
 * **It takes focus when it appears after a navigation, not only when the address
 * changes.** A route that has to ask the server who the person is shows a skeleton
 * first, and `<main>` does not exist yet at the moment the address changes; focusing
 * "main" then finds nothing and the keyboard user is left on a link in a page that has
 * gone. The frame says a navigation has happened (`MainFocus`), and the `<main>` that
 * mounts afterwards claims focus itself.
 */
import { createContext, useContext, useEffect, useRef } from 'react';
import { askForFocus } from './ask-for-focus';
import { cn } from './cn';

/** The id the skip link and the router address. */
export const MAIN_ID = 'main';

/**
 * What the frame tells a `<main>` as it mounts: whether the address has changed at least once, and
 * whether a field the new page focused for itself keeps focus (a wide window) or `<main>` takes it
 * anyway (a narrow one, where a focused field opens the on-screen keyboard over the page, #697).
 */
export interface MainFocusState {
  readonly navigated: { current: boolean };
  readonly keepsField: { current: boolean };
}

export const MainFocus = createContext<MainFocusState>({
  navigated: { current: false },
  keepsField: { current: false },
});

/**
 * The address a sidebar's own navigation goes to while focus stays in the sidebar (left menu v1 §3): a page or a project chosen
 * keeps its row, so `<main>` does not take focus for that one navigation. Set only when the path changes, read once and cleared
 * by the next `takeFocus`.
 */
export const keepFocusFor: { current: string | null } = { current: null };

/**
 * The address whose own field keeps the focus in any window, a narrow one too: a page just made to be written in (a new channel,
 * #2550). It holds while that is the address, since more than one part may ask (`Main` as it mounts, the frame, the sidebar's
 * overlay as it closes), and ends with the next one.
 */
export const fieldFocusFor: { current: string | null } = { current: null };

/** The address at which the page has the focus rather than a field of its own, as `takeFocus` last decided it. */
let pageKeepsFocusAt: string | null = null;

/** Whether a navigation gave this page the focus over its fields (#697): one that comes later does not take it either. */
export const pageKeepsFocus = (): boolean => pageKeepsFocusAt === window.location.pathname;

/** On a heading a page focuses as what it opened: `takeFocus` leaves the focus there. */
export const KEEPS_FOCUS = 'data-keeps-focus';

/**
 * Moves focus to `<main>` — unless the new page has already put it on a field of its own inside
 * it and that is to be kept, as a channel's composer on a wide window: that field is where a
 * keyboard goes next, and its label says where the person is (#697). Its effect runs before this
 * one, so taking focus back would leave the composer dozens of Tab presses away. A sidebar that kept focus for this
 * navigation (`keepFocusFor`) keeps it.
 */
export const takeFocus = (main: HTMLElement | null, keepsField: boolean): void => {
  const kept = keepFocusFor.current;
  keepFocusFor.current = null;
  const fieldAsked = fieldFocusFor.current === window.location.pathname;
  if (!fieldAsked) fieldFocusFor.current = null;
  pageKeepsFocusAt = keepsField || fieldAsked ? null : window.location.pathname;
  if (main === null) return;
  if (kept !== null && kept === window.location.pathname) return;
  askForFocus(main, () => {
    const current = document.activeElement;
    if (current !== null && current !== main && main.contains(current)) {
      // A heading the new page put focus on says what was opened, and opens no keyboard: it keeps it in any window (#2367).
      if (keepsField || fieldAsked || current.hasAttribute(KEEPS_FOCUS)) return;
    }
    main.focus();
  });
};

export const Main = ({
  className,
  ...rest
}: React.ComponentPropsWithoutRef<'main'>): React.JSX.Element => {
  const element = useRef<HTMLElement>(null);
  const { navigated, keepsField } = useContext(MainFocus);
  useEffect(() => {
    if (navigated.current) takeFocus(element.current, keepsField.current);
  }, [navigated, keepsField]);
  return (
    <main
      id={MAIN_ID}
      ref={element}
      tabIndex={-1}
      className={cn('outline-none', className)}
      {...rest}
    />
  );
};
