/**
 * Where the rail and the sidebar go: in the layout on a wide window, in a dialog on a narrow one.
 *
 * Wide, they are beside the page, `w-rail` and `w-sidebar`. Narrow (`UX.md` §2) they are one
 * panel over the page's left edge with the conversation dimmed behind it, and everything a
 * panel like that has to do is Radix's, not hand-written, because focus and ARIA fail silently
 * when they are: Tab stays inside, Escape and a press outside the panel (on the scrim) close it, and
 * the page behind is hidden from a screen reader; the body never scrolls anyway (`shell.tsx`). What the frame adds is
 * where focus lands afterwards (`nav.tsx`): the toggle when the person dismissed it, the page
 * when they chose somewhere. It also keeps the screen behind hidden for as long as the panel is open (`shell.tsx`): Radix
 * hides the page once, as the panel opens, and leaves every live region's ancestors readable.
 *
 * The title and description are required by the primitive and are not drawn: the sidebar's own
 * headings say what is in it, and a dialog with no name is announced as nothing.
 */
import * as RadixDialog from '@radix-ui/react-dialog';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/i18n-provider';
import { forgetWaiting } from '../../ui/ask-for-focus';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { isModuleMatch, moduleOf } from '../../router/routes';
import { useRoute } from '../../router/router-provider';
import { sidebarModule } from '../../modules/registry';
import { useModules, useRunsIfAny } from '../session/session';
import { focusWhenThere, returnFocus, useNav } from './nav';
import { arrive, freeze, leave, navMotion, shiftX } from './nav-motion';
import { Rail } from './rail';
import { Sidebar } from './sidebar';

/**
 * On a wide window: the rail, then the sidebar, which the person may hide (left menu v1, decision 7). Hiding is one layout change
 * and then motion: the work area slides from where it was while the sidebar slides away under the rail, out of the flow; showing
 * is the same path back. Interrupted, both continue from where they are drawn.
 */
const WideSlot = ({ hidden }: { readonly hidden: boolean }): React.JSX.Element => {
  const [present, setPresent] = useState(!hidden);
  if (!hidden && !present) setPresent(true);
  const side = useRef<HTMLDivElement | null>(null);
  const was = useRef(hidden);
  useLayoutEffect(() => {
    if (was.current === hidden) return;
    was.current = hidden;
    const element = side.current;
    const work = document.querySelector<HTMLElement>('[data-shell="work"]');
    if (element === null) return;
    const width = element.offsetWidth;
    const motion = navMotion();
    freeze([element, work], false);
    if (hidden) {
      const hadFocus = element.contains(document.activeElement);
      arrive(
        work,
        { transform: shiftX(width), opacity: 1 },
        { duration: motion.layout, easing: motion.standard, calm: 'still' },
      );
      leave(
        element,
        { transform: shiftX(-width) },
        { duration: motion.layout, easing: motion.standard },
        () => {
          setPresent(false);
        },
      );
      // Focus that was in the sidebar goes to the door that brings it back.
      if (hadFocus) document.querySelector<HTMLElement>('[data-door-current]')?.focus();
      return;
    }
    arrive(
      work,
      { transform: shiftX(-width), opacity: 1 },
      { duration: motion.layout, easing: motion.standard, calm: 'still' },
    );
    arrive(
      element,
      { transform: shiftX(-width), opacity: 1 },
      { duration: motion.layout, easing: motion.standard },
    );
  }, [hidden]);
  const leaving = hidden && present;
  // The sidebar moves inside a box that starts at the rail's edge and clips it, so it slides under the rail, never over it.
  return (
    <div data-shell="navigation" className="relative flex shrink-0">
      <Rail />
      {present ? (
        <div
          inert={leaving}
          className={
            leaving ? 'absolute inset-y-0 left-full flex overflow-clip' : 'flex overflow-clip'
          }
        >
          <div ref={side} className="flex">
            <Sidebar />
          </div>
        </div>
      ) : null}
    </div>
  );
};

/**
 * While the drawer is up the dialog makes the body ignore the pointer (nothing outside the panel is pressed), and that inherited
 * change restyled the whole page as the drawer opened and again as it went (about 85 ms each at 4× CPU, measured). The frame
 * keeps `pointer-events: auto` as its own value while the panel is there, so the change stops at it; the scrim, which covers the
 * frame, still takes every press outside the panel. It is set in the commit that mounts the panel, the one that turns the
 * body's off, and taken away once the panel is gone, after the body had its own back as the drawer began to close (recorded),
 * so the frame's value never changes on the way.
 */
const FrameKeepsItsPointer = (): null => {
  useLayoutEffect(() => {
    const frame = document.querySelector<HTMLElement>('[data-shell="frame"]');
    if (frame === null) return;
    frame.style.pointerEvents = 'auto';
    return (): void => {
      frame.style.removeProperty('pointer-events');
    };
  }, []);
  return null;
};

/** What a Tab reaches first inside the panel's sidebar: a roving list's rows other than its one stop are left out. */
const firstStopOf = (panel: HTMLElement | null): HTMLElement | null =>
  panel
    ?.querySelector('[data-shell="sidebar"]')
    ?.querySelector<HTMLElement>(
      ':is(a[href], button:not(:disabled), input:not(:disabled), [tabindex="0"]):not([tabindex="-1"])',
    ) ?? null;

/**
 * A Tab that leaves one stop of the open panel for another is not lost to the panel itself (#2016). While focus is between two
 * stops the document's active element is the body, and Radix's focus scope takes any node removed from the panel then (a list
 * that loads, a tip that closes) as focus lost and puts it on the panel, which draws no ring: the Tab's move is cancelled and the
 * person needs another. The stop the move was for is noted as the old one lets go, and has focus again if the panel got it.
 * Native listeners, in the capture phase, so what noted it ran before anything the same blur set going.
 */
const useKeepsMoveToStop = (panelId: string | null): void => {
  useEffect(() => {
    if (panelId === null) return;
    let arriving: HTMLElement | null = null;
    const noteStop = (event: FocusEvent): void => {
      const panel = document.getElementById(panelId);
      const { relatedTarget } = event;
      arriving =
        relatedTarget instanceof HTMLElement && panel?.contains(relatedTarget) === true
          ? relatedTarget
          : null;
    };
    const restoreStop = (event: FocusEvent): void => {
      const stop = arriving;
      arriving = null;
      if (stop?.isConnected === true && event.target === document.getElementById(panelId)) {
        stop.focus();
      }
    };
    document.addEventListener('focusout', noteStop, true);
    document.addEventListener('focusin', restoreStop, true);
    return (): void => {
      document.removeEventListener('focusout', noteStop, true);
      document.removeEventListener('focusin', restoreStop, true);
    };
  }, [panelId]);
};

export const SidebarSlot = (): React.JSX.Element => {
  const { t } = useI18n();
  const chat = useRunsIfAny('chat');
  const { match } = useRoute();
  const modules = useModules();
  // The description says what the column holds, as `Sidebar` chooses it: chat's lists, or else a module's own column
  // (Projects'), the settings' pages or the core's places.
  const chatColumn =
    chat &&
    match.name !== 'settings' &&
    match.name !== 'settingsHome' &&
    sidebarModule(isModuleMatch(match) ? moduleOf(match.name) : null, modules) === null;
  const nav = useNav();
  useKeepsMoveToStop(nav?.narrow === true && nav.open ? nav.panelId : null);
  // Hidden applies on a module's screens only (`nav.tsx`): a core screen has no door to bring it back.
  if (nav?.narrow !== true) return <WideSlot hidden={nav?.hidden === true} />;
  return (
    <RadixDialog.Root open={nav.open} onOpenChange={nav.setOpen}>
      <RadixDialog.Portal>
        {/* The scrim fades in with the drawer and out as it leaves (left menu v1 §6), on opacity alone. It is the portal's own
            element, not the dialog's Overlay: the frame never scrolls the page (`shell.tsx`), so the Overlay's scroll lock had
            nothing to hold, and the custom property it sets on the body and takes away restyled the whole page each time
            (about 80 ms at 4× CPU, measured). A press on it is outside the panel, which closes the dialog as the Overlay's did; a drag on it pans nothing
            (`touch-none`). */}
        <div
          aria-hidden="true"
          data-state={nav.open ? 'open' : 'closed'}
          className="pointer-events-auto fixed inset-0 z-overlay touch-none bg-scrim data-[state=closed]:animate-nav-scrim-out data-[state=open]:animate-nav-scrim-in"
        />
        <RadixDialog.Content
          id={nav.panelId}
          className="fixed inset-y-0 left-0 z-overlay flex max-w-full card-edge-forced shadow-float outline-none data-[state=closed]:animate-nav-drawer-out data-[state=open]:animate-nav-drawer-in"
          onOpenAutoFocus={(event) => {
            forgetWaiting();
            // A screen that sent focus somewhere in the panel gets it there, not on the panel's first control.
            const wanted = nav.focusOnOpen.current;
            if (wanted !== null) {
              nav.focusOnOpen.current = null;
              event.preventDefault();
              focusWhenThere(wanted);
              return;
            }
            // Otherwise the sidebar's first stop, the workspace's name. The dialog's own choice is its first button, which
            // skips the rail's links and landed on a place below them (Search, or the account at the rail's foot) with that
            // place's tip open over the sidebar. A settings page's list may still be loading: then the dialog chooses.
            const first = firstStopOf(document.getElementById(nav.panelId));
            if (first === null) return;
            event.preventDefault();
            first.focus();
          }}
          onCloseAutoFocus={(event) => {
            // The dialog is controlled and its opener is not a Radix trigger: focus is ours to place.
            event.preventDefault();
            returnFocus(nav);
          }}
          onKeyDown={(event) => {
            // Escape is the panel's, whatever has focus: a rail place's tooltip, opened by that focus, is the topmost
            // layer and would take the first one (Radix gives Escape to the topmost layer), as the image viewer found
            // (#623), and has already marked the key handled. A menu or a dialog opened from the panel keeps its own.
            if (event.key !== 'Escape' || !(event.target instanceof Element)) return;
            const owner = event.target.closest(
              '[role="dialog"], [role="alertdialog"], [role="menu"]',
            );
            if (owner !== event.currentTarget) return;
            event.preventDefault();
            nav.setOpen(false);
          }}
        >
          <RadixDialog.Title asChild>
            <VisuallyHidden>{t('sidebar.label')}</VisuallyHidden>
          </RadixDialog.Title>
          <RadixDialog.Description asChild>
            <VisuallyHidden>
              {t(chatColumn ? 'nav.description' : 'nav.description.noChat')}
            </VisuallyHidden>
          </RadixDialog.Description>
          <FrameKeepsItsPointer />
          <Rail overlay />
          <Sidebar overlay />
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
};
