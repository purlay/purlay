/**
 * The navigation as a thing that can be open or closed — which only matters on a narrow
 * window, where the sidebar is an overlay (`UX.md` §2, D-98).
 *
 * Above the breakpoint the sidebar is part of the layout and none of this does anything: the
 * toggle is not drawn, `open` is never true. Below it, the sidebar is a dialog the toggle
 * opens, and the frame (`shell.tsx`) puts it in one. What lives here is the state both ends
 * share and the three rules that keep a keyboard user oriented:
 *
 * - **Choosing somewhere closes it, and focus goes to the page**, not back to the toggle:
 *   the person asked to be somewhere else, and the toggle is where they were.
 * - **Closing any other way returns focus to the toggle** that opened it.
 * - **Widening the window closes it**, so a sidebar that is part of the layout again is
 *   never also an open, trapped overlay.
 * - **Opening a project's level keeps it open a moment** (left menu v1 §6): the person sees where
 *   they went, then it closes.
 *
 * Above the breakpoint the sidebar can be **hidden** instead (left menu v1, decision 7): the rail
 * stays, the current door or ⌘\ (Ctrl \) brings it back, and the choice is remembered on the
 * device. Below it the same key opens and closes the overlay.
 *
 * Outside a provider (a screen mounted alone, as a test does) the toggle is not drawn and the
 * state is closed: a header does not need to know whether it has a sidebar to open.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useI18n } from '../../i18n/i18n-provider';
import { isModuleMatch } from '../../router/routes';
import { useRoute } from '../../router/router-provider';
import { IconButton } from '../../ui/icon-button';
import { MAIN_ID } from '../../ui/main';
import { NarrowPortContext, useNarrow } from './narrow';

interface Nav {
  readonly narrow: boolean;
  readonly open: boolean;
  readonly setOpen: (open: boolean) => void;
  /** The id of the overlay, for `aria-controls`. */
  readonly panelId: string;
  readonly toggle: React.RefObject<HTMLButtonElement | null>;
  /** Set when the overlay closes because the person chose a place: focus then goes to the page. */
  readonly arrived: React.RefObject<boolean>;
  /** The id of what takes focus when the overlay next opens, in place of its first control: a screen sending focus into it. */
  readonly focusOnOpen: React.RefObject<string | null>;
  /** Set before a navigation that should leave the overlay open a moment (a project's level opening) before it closes. */
  readonly closeLater: React.RefObject<boolean>;
  /** The sidebar is hidden on a wide window (never on a narrow one, where it is the overlay, nor on a core screen). */
  readonly hidden: boolean;
  /** Whether it may be hidden here: a module's screen, whose door brings it back. */
  readonly hideable: boolean;
  readonly setHidden: (hidden: boolean) => void;
}

/** Where the hidden sidebar is remembered: this device's choice, as the theme is. */
const HIDDEN_KEY = 'purlay.sidebar.hidden';
/** How long the overlay stays open after a project's level opened in it (left menu v1 §6). */
const CLOSE_LATER_MS = 300;

const readHidden = (): boolean => {
  try {
    return localStorage.getItem(HIDDEN_KEY) === '1';
  } catch {
    return false;
  }
};

const writeHidden = (hidden: boolean): void => {
  try {
    if (hidden) localStorage.setItem(HIDDEN_KEY, '1');
    else localStorage.removeItem(HIDDEN_KEY);
  } catch {
    // A browser that keeps nothing (a private window) hides it for this page alone.
  }
};

/**
 * ⌘\ on a Mac, Ctrl \ elsewhere: the key that hides and shows the sidebar. Read by the character, so a layout that types `\`
 * with Option (a Turkish Q Mac) has it too, and by the key's place, where the character is another one.
 */
const isSidebarKey = (event: KeyboardEvent): boolean =>
  (event.metaKey || event.ctrlKey) &&
  !event.shiftKey &&
  (event.key === '\\' || (!event.altKey && event.code === 'Backslash'));

const NavContext = createContext<Nav | null>(null);

export const NavProvider = ({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const narrow = useNarrow(useContext(NarrowPortContext));
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const toggle = useRef<HTMLButtonElement | null>(null);
  const arrived = useRef(false);
  const focusOnOpen = useRef<string | null>(null);
  const closeLater = useRef(false);
  const [hidden, setHiddenNow] = useState(readHidden);
  const { pathname, search, match } = useRoute();
  // A choice of a page (List or Board) changes only the query: it is a place chosen as much as a new path is.
  const place = `${pathname}?${search}`;
  const lastPlace = useRef(place);

  useEffect(() => {
    if (lastPlace.current === place) return;
    lastPlace.current = place;
    if (!open) return;
    arrived.current = true;
    if (!closeLater.current) {
      setOpen(false);
      return;
    }
    closeLater.current = false;
    const timer = setTimeout(() => {
      setOpen(false);
    }, CLOSE_LATER_MS);
    return (): void => {
      clearTimeout(timer);
    };
  }, [place, open]);

  const setHidden = useCallback((next: boolean): void => {
    writeHidden(next);
    setHiddenNow(next);
  }, []);

  // On a core screen the sidebar is never hidden (`sidebar-slot.tsx`): the key leaves it be there.
  const moduleScreen = isModuleMatch(match);
  const latest = useRef({ narrow, open, hidden, moduleScreen });
  latest.current = { narrow, open, hidden, moduleScreen };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing || !isSidebarKey(event)) return;
      // A dialog of a screen is the topmost thing: the sidebar behind it does not move.
      const layer =
        event.target instanceof Element
          ? event.target.closest('[role="dialog"], [role="alertdialog"]')
          : null;
      if (layer !== null && layer.id !== panelId) return;
      event.preventDefault();
      const now = latest.current;
      if (now.narrow) setOpen(!now.open);
      else if (now.moduleScreen) setHidden(!now.hidden);
    };
    document.addEventListener('keydown', onKeyDown);
    return (): void => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [setHidden, panelId]);

  useEffect(() => {
    if (!narrow && open) setOpen(false);
  }, [narrow, open]);

  const value = useMemo<Nav>(
    () => ({
      narrow,
      open: narrow && open,
      setOpen,
      panelId,
      toggle,
      arrived,
      focusOnOpen,
      closeLater,
      hidden: !narrow && hidden && moduleScreen,
      hideable: !narrow && moduleScreen,
      setHidden,
    }),
    [narrow, open, panelId, hidden, setHidden, moduleScreen],
  );
  return <NavContext.Provider value={value}>{children}</NavContext.Provider>;
};

/** Where focus goes when the overlay closes: the page after a choice, the toggle otherwise. */
export const returnFocus = (nav: Nav): void => {
  if (nav.arrived.current) {
    nav.arrived.current = false;
    document.getElementById(MAIN_ID)?.focus();
    return;
  }
  nav.toggle.current?.focus();
};

export const useNav = (): Nav | null => useContext(NavContext);

/** How long an asked-for element is waited for once the overlay opens: its part of the sidebar may still be loading. */
const FOCUS_WAIT_MS = 2_000;

/**
 * Focus on the element a screen asked for, once it is in the overlay: tried each frame until it is there or the wait is over,
 * as a lazily loaded sidebar may draw it a moment after the overlay opens.
 */
export const focusWhenThere = (id: string): void => {
  const started = performance.now();
  const attempt = (): void => {
    const element = document.getElementById(id);
    if (element !== null) {
      element.focus();
      return;
    }
    if (performance.now() - started < FOCUS_WAIT_MS) requestAnimationFrame(attempt);
  };
  attempt();
};

/**
 * The button that opens the sidebar, for a screen's header. Drawn only on a narrow window
 * (`max-narrow:`), and then at the touch size; on a wide one it takes no room at all.
 */
export const NavToggle = (): React.JSX.Element | null => {
  const { t } = useI18n();
  const nav = useNav();
  if (nav === null) return null;
  return (
    <span className="hidden max-narrow:flex">
      <IconButton
        ref={nav.toggle}
        glyph="menu"
        label={t('nav.open')}
        aria-expanded={nav.open}
        aria-controls={nav.panelId}
        aria-haspopup="dialog"
        onClick={() => {
          nav.setOpen(true);
        }}
      />
    </span>
  );
};
