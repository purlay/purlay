/**
 * Where the rail and the sidebar go: in the layout on a wide window, in a dialog on a narrow one.
 *
 * Wide, they are beside the page, `w-rail` and `w-sidebar`. Narrow (`UX.md` §2) they are one
 * panel over the page's left edge with the conversation dimmed behind it, and everything a
 * panel like that has to do is Radix's, not hand-written, because focus and ARIA fail silently
 * when they are: Tab stays inside, Escape and a click on the scrim close it, the page behind is
 * hidden from a screen reader, and the body does not scroll under it. What the frame adds is
 * where focus lands afterwards (`nav.tsx`): the toggle when the person dismissed it, the page
 * when they chose somewhere.
 *
 * The title and description are required by the primitive and are not drawn: the sidebar's own
 * headings say what is in it, and a dialog with no name is announced as nothing.
 */
import * as RadixDialog from '@radix-ui/react-dialog';
import { useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/i18n-provider';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { isModuleMatch } from '../../router/routes';
import { useRoute } from '../../router/router-provider';
import { useRunsIfAny } from '../session/session';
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
        { duration: motion.layout, easing: motion.standard },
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
      { duration: motion.layout, easing: motion.standard },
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
    <div className="relative flex shrink-0">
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

export const SidebarSlot = (): React.JSX.Element => {
  const { t } = useI18n();
  const chat = useRunsIfAny('chat');
  const nav = useNav();
  const { match } = useRoute();
  // Hidden applies on a module's screens, whose door brings it back; a core screen (the inbox, settings, whose pages are the
  // column) has no door to do that, so the sidebar stays there.
  if (nav?.narrow !== true)
    return <WideSlot hidden={nav?.hidden === true && isModuleMatch(match)} />;
  return (
    <RadixDialog.Root open={nav.open} onOpenChange={nav.setOpen}>
      <RadixDialog.Portal>
        {/* The scrim fades in with the drawer and goes at once as it leaves: its fade-out, held by the dialog's scroll lock, cost
            a frame of layout each step on a slow phone (100 ms frames at 4× CPU, measured), the drawer's own slide none. */}
        <RadixDialog.Overlay className="fixed inset-0 z-overlay bg-scrim data-[state=open]:animate-nav-scrim-in" />
        <RadixDialog.Content
          id={nav.panelId}
          className="fixed inset-y-0 left-0 z-overlay flex max-w-full shadow-float outline-none data-[state=closed]:animate-nav-drawer-out data-[state=open]:animate-nav-drawer-in"
          onOpenAutoFocus={(event) => {
            // A screen that sent focus somewhere in the panel gets it there, not on the panel's first control.
            const wanted = nav.focusOnOpen.current;
            if (wanted === null) return;
            nav.focusOnOpen.current = null;
            event.preventDefault();
            focusWhenThere(wanted);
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
              {t(chat ? 'nav.description' : 'nav.description.noChat')}
            </VisuallyHidden>
          </RadixDialog.Description>
          <Rail overlay />
          <Sidebar overlay />
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
};
