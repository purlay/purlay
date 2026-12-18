/**
 * The rail: the places you go, down the window's left edge (D-110).
 *
 * The workspace's name heads the sidebar beside it, the one door to the workspace menu (D-206). Every entry is a route or a menu
 * that exists without the rail — it adds no destination. Drawn to the approved design (2026-11-30): the workspace's mark at the
 * top, the products' doors, a hairline, the open product's places (D-438: chat's four on a chat screen and on a core screen,
 * Projects' own on a Projects screen, never another product's), and at the foot the person, whose menu opens Settings
 * (D-146), as the palette also does. Which module is open and which place is current is `rail-model.ts`; nothing here names a
 * module. Below the narrow breakpoint it is not in the layout: it opens with the sidebar, in the same overlay.
 */
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useI18n } from '../../i18n/i18n-provider';
import {
  running,
  noticesOf,
  type ModuleManifestOf,
  type RailPaletteEntry,
  type RailPlaceEntry,
} from '../../modules/registry';
import type { RailCounts, RailCountSource } from '../../modules/manifest';
import { useUpdatesUnread } from '../../data/queries';
import { useDeepWork } from './deep-work';
import { Link, handledByBrowser, useRoute } from '../../router/router-provider';
import { spell, type RouteName } from '../../router/routes';
import { Tooltip } from '../../ui/tooltip';
import { InboxLink } from '../chat/inbox/inbox-link';
import { RailItemContent, RailMark, railDoorClasses, railItemClasses } from './rail-item';
import { AccountMenu } from './account-menu';
import { initialsOf } from '../../ui/avatar';
import { useModules } from '../session/session';
import { useWorkspace } from './workspace';
import { useOverlayDoor } from './overlay';
import { isMacPlatform, keyLabels } from '../shortcuts/platform';
import { useNav } from './nav';
import { arrive, freeze, navMotion, shiftY } from './nav-motion';
import { railOf, type RailDoor } from './rail-model';

/**
 * Where each product was last left, by workspace and module, for this page's life: its door opens it there again, as chat's
 * opens the channel you were last in (G0 minor 17). A door whose route is the core's front door keeps the core's own memory.
 */
const lastPlaces = new Map<string, string>();

/**
 * A product's door (design §6.10): its glyph with its name under it, so the products read as a choice and not as places
 * among places. Marked while any screen of its module is open, as a section is, since the place under the hairline or the
 * screen's own row is the page; it opens the module where it was last left, else its route (chat's is the core's front door).
 * On a narrow window it keeps the drawer open: the next choice is among the places it brings.
 */
const DoorLink = ({ door }: { readonly door: RailDoor }): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { pathname, search, navigate } = useRoute();
  const { entry, module, here } = door;
  const place = `${workspace.id}:${module}`;
  const remembers = entry.route !== 'workspace';
  useEffect(() => {
    if (here && remembers) lastPlaces.set(place, `${pathname}${search}`);
  }, [here, remembers, place, pathname, search]);
  const address = (remembers ? lastPlaces.get(place) : undefined) ?? null;
  const nav = useNav();
  // The open module's door goes to its first page; another goes back where its module was left. One element either way, so
  // focus stays on the door a person pressed when it becomes the open one (in the drawer, which stays up, D-437).
  const to = here || address === null ? spell(entry.route, { slug: workspace.slug }) : address;
  const choose = (event: React.MouseEvent<HTMLAnchorElement>): void => {
    if (handledByBrowser(event)) return;
    event.preventDefault();
    // The open module's door brings a hidden sidebar back (left menu v1, decision 7).
    if (here && nav?.hidden === true) {
      nav.setHidden(false);
      return;
    }
    // In the drawer a door opens its module and leaves the drawer up, its places and its sidebar to choose from (D-437).
    if (nav?.open === true && to !== `${pathname}${search}`) nav.keepOpen.current = true;
    navigate(to);
  };
  return (
    <a
      href={to}
      {...(here ? { 'aria-current': 'true' as const, 'data-door-current': '' } : {})}
      data-rail-door={module}
      className={railDoorClasses(here)}
      onClick={choose}
    >
      <RailMark glyph={entry.glyph} />
      {/* A name longer than the door wraps, hyphenated in the page's language, rather than run into the rail's edge. */}
      <span className="max-w-full px-1 text-center break-words hyphens-auto">{t(entry.label)}</span>
    </a>
  );
};

/**
 * The core's Updates (design §8.1), where the workspace has no chat to show them in its inbox and a module it runs writes
 * them: a link with a dot while one waits unread, said in words, and nothing in Deep Work, as the inbox's dot does.
 */
const UpdatesLink = (): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { match } = useRoute();
  const unread = useUpdatesUnread(workspace.id, true);
  const quiet = useDeepWork().until !== null;
  const current = match.name === 'updates';
  return (
    <Tooltip look="slip" content={t('inbox.category.updates')} side="right">
      <Link
        to="updates"
        params={{ slug: workspace.slug }}
        {...(current ? { 'aria-current': 'page' as const } : {})}
        className={railItemClasses(current)}
      >
        <RailItemContent
          glyph="notifications"
          label={t('inbox.category.updates')}
          {...(unread > 0 && !quiet
            ? { signal: { kind: 'dot' as const, words: t('sidebar.unread') } }
            : {})}
        />
      </Link>
    </Tooltip>
  );
};

/** The query a place opens its route with, where it has one. */
const searchOf = (entry: RailPlaceEntry): string | undefined =>
  'search' in entry ? entry.search : undefined;

/**
 * A place that is a link and no more: the page it opens is the one it says it is on, with the count its module hands up for
 * it, said in words.
 */
const PlaceLink = ({
  entry,
  current,
  count,
}: {
  readonly entry: RailPlaceEntry;
  readonly current: boolean;
  readonly count: number | undefined;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const query = searchOf(entry);
  const { workspace } = useWorkspace();
  const spoken = 'counterSpoken' in entry ? entry.counterSpoken : undefined;
  return (
    <Tooltip look="slip" content={t(entry.label)} side="right">
      <Link
        to={entry.route}
        params={{ slug: workspace.slug }}
        {...(query === undefined ? {} : { search: query })}
        {...(current ? { 'aria-current': 'page' as const } : {})}
        className={railItemClasses(current)}
      >
        <RailItemContent
          glyph={entry.glyph}
          label={t(entry.label)}
          {...(count === undefined || count === 0 || spoken === undefined
            ? {}
            : {
                signal: {
                  kind: 'tally' as const,
                  text: format.number(count),
                  words: t(spoken, { count }),
                },
              })}
        />
      </Link>
    </Tooltip>
  );
};

/**
 * The places that are more than a link — a dot, a count, a panel — and so draw themselves, by the route they are on the rail
 * for. Every other entry a manifest lists is a `PlaceLink`.
 */
const OWN_ITEMS: Partial<Record<RouteName, () => React.JSX.Element>> = {
  inbox: InboxLink,
};

/**
 * A place that opens the command palette (design §6.34, D-437): the same square, a button, its tip naming the chord that opens
 * the palette too. Without a palette to open (a screen drawn alone) it is not drawn.
 */
const PaletteButton = ({
  entry,
}: {
  readonly entry: RailPaletteEntry;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const open = useOverlayDoor();
  const mod = useMemo(() => keyLabels(isMacPlatform(navigator)).mod, []);
  if (open === null) return null;
  return (
    <Tooltip look="slip" content={`${t(entry.label)}  ${mod} K`} side="right">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+K Meta+K"
        onClick={open}
        className={railItemClasses(false)}
      >
        <RailItemContent glyph={entry.glyph} label={t(entry.label)} />
      </button>
    </Tooltip>
  );
};

/** One lazy count source per module, made once: a new one on each draw would load and mount it again. */
const countSources = new Map<string, React.LazyExoticComponent<RailCountSource>>();
const countSourceOf = (
  module: ModuleManifestOf,
): React.LazyExoticComponent<RailCountSource> | null => {
  if (!('railCounts' in module)) return null;
  const known = countSources.get(module.id);
  if (known !== undefined) return known;
  const made = lazy(module.railCounts);
  countSources.set(module.id, made);
  return made;
};

const NO_COUNTS: RailCounts = {};

/** The counts of the open module's places, from its own source, mounted only while its places are drawn. */
const useRailCounts = (
  module: ModuleManifestOf | undefined,
): { readonly counts: RailCounts; readonly source: React.ReactNode } => {
  const [counts, setCounts] = useState<RailCounts>(NO_COUNTS);
  const Source = module === undefined ? null : countSourceOf(module);
  const onCounts = useCallback((next: RailCounts): void => {
    setCounts(next);
  }, []);
  const id = module?.id ?? null;
  // Another module's numbers are never drawn on this one's places, even for the moment before its source answers.
  const [countsOf, setCountsOf] = useState(id);
  if (countsOf !== id) {
    setCountsOf(id);
    setCounts(NO_COUNTS);
  }
  return {
    counts,
    source:
      Source === null ? null : (
        <Suspense fallback={null}>
          <Source onCounts={onCounts} />
        </Suspense>
      ),
  };
};

/**
 * The rail's one moving tint (left menu v1 §7): drawn behind the open module's door, it slides to the next door when the module
 * changes, from where it is drawn if a slide is still running. Its place is measured from the door; there is none on a core
 * screen.
 */
const useDoorTint = (
  doors: React.RefObject<HTMLDivElement | null>,
  key: string,
): { readonly top: number; readonly height: number } | null => {
  const [box, setBox] = useState<{ readonly top: number; readonly height: number } | null>(null);
  const tint = useRef<{ top: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const door = doors.current?.querySelector<HTMLElement>('[data-door-current]') ?? null;
    const next = door === null ? null : { top: door.offsetTop, height: door.offsetHeight };
    const was = tint.current;
    tint.current = next;
    setBox(next);
    const element = doors.current?.querySelector<HTMLElement>('[data-door-tint]') ?? null;
    if (was === null || next === null || was.top === next.top || element === null) return;
    const motion = navMotion();
    freeze([element]);
    arrive(
      element,
      { transform: shiftY(was.top - next.top), opacity: 1 },
      {
        duration: motion.module,
        easing: motion.standard,
      },
    );
  }, [doors, key]);
  return box;
};

/**
 * When the open module changes, its places drop in under the hairline as the sidebar's column arrives (from where they are
 * drawn, if a change is still running; a fade under reduced motion). Focus on a place that left with the module it belonged
 * to goes to that module's door, where the person can walk on from, never to the page's body.
 */
const usePlacesChange = (
  rail: React.RefObject<HTMLElement | null>,
  places: React.RefObject<HTMLDivElement | null>,
  open: string | null,
): {
  readonly onFocus: (event: React.FocusEvent) => void;
  readonly onBlur: (event: React.FocusEvent) => void;
} => {
  const was = useRef(open);
  // The place that holds focus, kept while it is removed with its module (a removed element may say nothing as it goes).
  const focused = useRef<Element | null>(null);
  useLayoutEffect(() => {
    const leaving = was.current;
    was.current = open;
    if (leaving === open) return;
    const motion = navMotion();
    freeze([places.current]);
    arrive(
      places.current,
      { transform: shiftY(-motion.placeRise), opacity: 0 },
      { duration: motion.arrive, easing: motion.enter },
    );
    const left = focused.current;
    focused.current = null;
    const lost = document.activeElement === null || document.activeElement === document.body;
    if (left === null || left.isConnected || !lost || leaving === null) return;
    rail.current
      ?.querySelector<HTMLElement>(`[data-rail-door="${leaving}"]`)
      ?.focus({ preventScroll: true });
  }, [rail, places, open]);
  return {
    onFocus: (event): void => {
      focused.current = event.target;
    },
    onBlur: (event): void => {
      const { target } = event;
      // Focus that moved on, or left a place still drawn, is no longer the rail's to bring back.
      queueMicrotask(() => {
        if (focused.current === target && target.isConnected) focused.current = null;
      });
    },
  };
};

interface RailProps {
  /** Inside the narrow window's overlay: as tall as the panel. */
  readonly overlay?: boolean;
}

export const Rail = ({ overlay = false }: RailProps): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const modules = useModules();
  const { match, search } = useRoute();
  // The core's own place, Updates, where chat is not there to hold them (`UpdatesLink`).
  const core = !modules.includes('chat') && Object.keys(noticesOf(modules)).length > 0;
  const run = running(modules);
  const model = railOf(run, { route: match.name, search });
  const { counts, source } = useRailCounts(run.find((module) => module.id === model.open));
  const railBox = useRef<HTMLElement | null>(null);
  const doorBox = useRef<HTMLDivElement | null>(null);
  const placesBox = useRef<HTMLDivElement | null>(null);
  const here = model.doors.find((door) => door.here)?.module ?? match.name;
  const tint = useDoorTint(doorBox, here);
  const focus = usePlacesChange(railBox, placesBox, model.open);
  return (
    <nav
      ref={railBox}
      aria-label={t('rail.label')}
      data-shell="rail"
      data-ring-on
      className={
        overlay
          ? 'work-type flex h-full w-rail shrink-0 flex-col items-center gap-1 bg-nav-rail py-3'
          : 'work-type flex w-rail shrink-0 flex-col items-center gap-1 border-r-hairline border-nav-border bg-nav-rail py-3'
      }
    >
      {source}
      {/* The workspace's mark heads the rail (approved design, 2026-11-30): its first letter on the accent, a picture and not
          a control; its name and its menu are the sidebar's band beside it. */}
      <span
        aria-hidden="true"
        className="mb-2 inline-grid size-10 shrink-0 place-items-center rounded-row bg-accent text-workspace text-on-accent"
      >
        {Array.from(initialsOf(workspace.name))[0]}
      </span>
      {/* The products first, a hairline under them, then the open product's places, one column of squares a step apart; at the
          foot the person, whose menu holds Settings, the theme and signing out. */}
      <div ref={doorBox} className="relative flex shrink-0 flex-col items-center gap-1">
        {tint === null ? null : (
          <span
            aria-hidden="true"
            data-door-tint
            className="pointer-events-none absolute inset-x-0 rounded-row bg-nav-selected"
            style={{ top: tint.top, height: tint.height }}
          />
        )}
        {model.doors.map((door) => (
          <DoorLink key={door.module} door={door} />
        ))}
      </div>
      {model.places.length > 0 || core ? (
        <>
          <div role="separator" className="my-2 h-hair w-8 shrink-0 bg-nav-border" />
          <div
            ref={placesBox}
            data-rail-places={model.open ?? undefined}
            className="flex shrink-0 flex-col items-center gap-1"
            onFocus={focus.onFocus}
            onBlur={focus.onBlur}
          >
            {model.places.map((item, index) => {
              if (item.kind === 'palette')
                return (
                  <PaletteButton
                    key={`${model.open ?? ''}.palette.${String(index)}`}
                    entry={item.entry}
                  />
                );
              const key = `${model.open ?? ''}.${item.entry.route}.${searchOf(item.entry) ?? ''}`;
              const Own =
                searchOf(item.entry) === undefined ? OWN_ITEMS[item.entry.route] : undefined;
              return Own === undefined ? (
                <PlaceLink
                  key={key}
                  entry={item.entry}
                  current={item.current}
                  count={'counter' in item.entry ? counts[item.entry.counter] : undefined}
                />
              ) : (
                <Own key={key} />
              );
            })}
            {core && <UpdatesLink />}
          </div>
        </>
      ) : null}
      <div className="mt-auto flex flex-col items-center gap-1">
        <AccountMenu />
      </div>
    </nav>
  );
};
