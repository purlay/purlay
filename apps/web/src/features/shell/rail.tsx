/**
 * The rail: the places you go, down the window's left edge (D-110), each product's places under its own door (D-437).
 *
 * The workspace's name heads the sidebar beside it, the one door to the workspace menu (D-206). Every entry is a route or a menu
 * that exists without the rail — it adds no destination. Drawn to the approved design (2026-11-30, D-437): the workspace's
 * mark at the top; each product's door with its places under it on a tray while one of its screens is open, one product open at
 * a time; a hairline, and at the foot the places every product shares (the inbox and its mentions, or the core's Updates where
 * chat does not run) and the person, whose menu opens Settings (D-146). Which door is open and which place is current is
 * `rail-model.ts`; nothing here names a module. Below the narrow breakpoint it is not in the layout: it opens with the
 * sidebar, in the same overlay, where a place carries its name under its glyph and a door keeps the drawer open.
 *
 * The rail is one Tab stop (D-437), as the sidebar's list is: ↑ ↓ walk it, Home and End jump to its ends.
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
import { Link, useRoute } from '../../router/router-provider';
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
import { useRoving } from './roving';
import { railOf, type RailGroup } from './rail-model';

/**
 * Where each product was last left, by workspace and module, for this page's life: its door opens it there again, as chat's
 * opens the channel you were last in (G0 minor 17). A door whose route is the core's front door keeps the core's own memory.
 */
const lastPlaces = new Map<string, string>();

/** The id of a door's group of places, which the door says it controls. */
const groupIdOf = (module: string): string => `rail-places-${module}`;

/** What the roving stop and a screen reader read off an item: its stop's name, and whether it is the one Tab lands on. */
const stopOf = (name: string, entry: boolean): Readonly<Record<string, string>> => ({
  'data-rove': name,
  ...(entry ? { 'data-rove-current': '' } : {}),
});

/**
 * A product's door (design §6.10): its glyph with its name under it, so the products read as a choice and not as places
 * among places. Marked while any screen of its module is open, as a section is, since the place under it or the screen's own
 * row is the page; it says whether its places are open under it, and opens the module where it was last left, else its route
 * (chat's is the core's front door). On a narrow window it keeps the drawer open: the next choice is among its places.
 */
const DoorLink = ({
  group,
  entry: tabEntry,
}: {
  readonly group: RailGroup;
  readonly entry: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { pathname, search, navigate } = useRoute();
  const { door, module, here, open } = group;
  const place = `${workspace.id}:${module}`;
  const remembers = door.route !== 'workspace';
  useEffect(() => {
    if (here && remembers) lastPlaces.set(place, `${pathname}${search}`);
  }, [here, remembers, place, pathname, search]);
  const address = (remembers ? lastPlaces.get(place) : undefined) ?? null;
  const nav = useNav();
  const look = {
    ...(here ? { 'aria-current': 'true' as const, 'data-door-current': '' } : {}),
    'aria-expanded': open,
    'aria-controls': groupIdOf(module),
    'data-rail-door': '',
    ...stopOf(`door:${module}`, tabEntry),
    className: railDoorClasses(here),
  };
  const choose = (event: React.MouseEvent<HTMLAnchorElement>, to: string): boolean => {
    // The open module's door brings a hidden sidebar back (left menu v1, decision 7).
    if (here && nav?.hidden === true) {
      event.preventDefault();
      nav.setHidden(false);
      return false;
    }
    // In the drawer a door opens its module and leaves the drawer up, its places and its sidebar to choose from (D-437).
    if (nav?.open === true && to !== `${pathname}${search}`) nav.keepOpen.current = true;
    return true;
  };
  const inside = (
    <>
      <RailMark glyph={door.glyph} />
      {/* A name longer than the door wraps, hyphenated in the page's language, rather than run into the rail's edge. */}
      <span className="max-w-full px-1 text-center break-words hyphens-auto">{t(door.label)}</span>
    </>
  );
  if (address === null || here)
    return (
      <Link
        to={door.route}
        params={{ slug: workspace.slug }}
        {...look}
        onClick={(event) => {
          choose(event, spell(door.route, { slug: workspace.slug }));
        }}
      >
        {inside}
      </Link>
    );
  return (
    <a
      href={address}
      {...look}
      onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
          return;
        event.preventDefault();
        if (choose(event, address)) navigate(address);
      }}
    >
      {inside}
    </a>
  );
};

/**
 * The core's Updates (design §8.1), where the workspace has no chat to show them in its inbox and a module it runs writes
 * them: a link with a dot while one waits unread, said in words, and nothing in Deep Work, as the inbox's dot does. It takes
 * the inbox's place at the rail's foot.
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
        {...stopOf('updates', current)}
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

/** The name of a place's roving stop: its module, its route and its query, unique on the rail. */
const placeStop = (module: string, entry: RailPlaceEntry): string =>
  `place:${module}.${entry.route}.${searchOf(entry) ?? ''}`;

/**
 * A place that is a link and no more: the page it opens is the one it says it is on, with the count its module hands up for
 * it, said in words.
 */
const PlaceLink = ({
  module,
  entry,
  current,
  ground,
  count,
}: {
  readonly module: string;
  readonly entry: RailPlaceEntry;
  readonly current: boolean;
  readonly ground: 'rail' | 'tray';
  readonly count?: number | undefined;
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
        {...stopOf(placeStop(module, entry), current)}
        className={railItemClasses(current, ground)}
      >
        <RailItemContent
          glyph={entry.glyph}
          label={t(entry.label)}
          ground={ground}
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
 * The places that are more than a link — a count of their own — and so draw themselves, by the route they are on the rail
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
  module,
  entry,
}: {
  readonly module: string;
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
        {...stopOf(`palette:${module}`, false)}
        onClick={open}
        className={railItemClasses(false, 'tray')}
      >
        <RailItemContent glyph={entry.glyph} label={t(entry.label)} ground="tray" />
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

/** The counts of the open module's places, from its own source, mounted only while its places are open. */
const useRailCounts = (
  module: ModuleManifestOf | undefined,
): { readonly counts: RailCounts; readonly source: React.ReactNode } => {
  const [counts, setCounts] = useState<RailCounts>(NO_COUNTS);
  const Source = module === undefined ? null : countSourceOf(module);
  const onCounts = useCallback((next: RailCounts): void => {
    setCounts(next);
  }, []);
  const id = module?.id ?? null;
  // Another module's numbers are never drawn under this one's door, even for the moment before its source answers.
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

/** The places under a door, open on its tray or folded away. */
const Places = ({
  group,
  counts,
}: {
  readonly group: RailGroup;
  readonly counts: RailCounts;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <div
      id={groupIdOf(group.module)}
      role="group"
      aria-label={t(group.door.label)}
      data-rail-places
      hidden={!group.open}
      className="flex flex-col items-center gap-1"
    >
      {group.items.map((item, index) =>
        item.kind === 'palette' ? (
          <PaletteButton
            key={`palette.${String(index)}`}
            module={group.module}
            entry={item.entry}
          />
        ) : (
          <PlaceLink
            key={placeStop(group.module, item.entry)}
            module={group.module}
            entry={item.entry}
            current={item.current}
            ground="tray"
            count={'counter' in item.entry ? counts[item.entry.counter] : undefined}
          />
        ),
      )}
    </div>
  );
};

/**
 * The rail's one moving tint (left menu v1 §7): drawn behind the open module's door, it slides from the door it was on to the
 * next when the module changes, from where it is drawn if a slide is still running. Its place is measured from the door
 * (`offsetTop`, which a running transform does not move); there is none on a core screen.
 */
const useDoorTint = (
  doors: React.RefObject<HTMLDivElement | null>,
  key: string,
): { readonly top: number; readonly height: number } | null => {
  const [box, setBox] = useState<{ readonly top: number; readonly height: number } | null>(null);
  const tint = useRef<number | null>(null);
  useLayoutEffect(() => {
    const door = doors.current?.querySelector<HTMLElement>('[data-door-current]') ?? null;
    const group = door?.closest<HTMLElement>('[data-rail-group]') ?? null;
    const next =
      door === null || group === null
        ? null
        : {
            top: door.offsetTop,
            height: door.offsetHeight,
            from: group.offsetTop + door.offsetTop,
          };
    const was = tint.current;
    tint.current = next?.from ?? null;
    setBox(next === null ? null : { top: next.top, height: next.height });
    const element = doors.current?.querySelector<HTMLElement>('[data-door-tint]') ?? null;
    if (was === null || next === null || was === next.from || element === null) return;
    const motion = navMotion();
    freeze([element]);
    arrive(
      element,
      { transform: shiftY(was - next.from), opacity: 1 },
      {
        duration: motion.module,
        easing: motion.standard,
      },
    );
  }, [doors, key]);
  return box;
};

/**
 * Focus on a place whose group folds away (the module changed by a key or Back while it was there) goes to that module's door,
 * where the person can walk on from, never to the page's body.
 */
const useFocusLeavesWithPlaces = (open: string | null): void => {
  const was = useRef(open);
  useLayoutEffect(() => {
    const leaving = was.current;
    was.current = open;
    if (leaving === null || leaving === open) return;
    const places = document.getElementById(groupIdOf(leaving));
    if (!places?.contains(document.activeElement)) return;
    places.parentElement
      ?.querySelector<HTMLElement>(`[aria-controls="${groupIdOf(leaving)}"]`)
      ?.focus({ preventScroll: true });
  }, [open]);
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
  const openGroup = model.groups.find((group) => group.open);
  const { counts, source } = useRailCounts(run.find((module) => module.id === openGroup?.module));
  const roving = useRoving<HTMLElement>();
  useFocusLeavesWithPlaces(openGroup?.module ?? null);
  const doorBox = useRef<HTMLDivElement | null>(null);
  const tint = useDoorTint(doorBox, model.groups.find((group) => group.here)?.module ?? '');
  return (
    <nav
      ref={roving.ref}
      aria-label={t('rail.label')}
      data-shell="rail"
      data-ring-on
      // The capture phase: an arrow on the person's button walks the rail rather than opening its menu.
      onKeyDownCapture={roving.onKeyDown}
      onFocus={roving.onFocus}
      className={
        overlay
          ? 'work-type flex h-full w-rail shrink-0 flex-col items-center bg-nav-rail py-3'
          : 'work-type flex w-rail shrink-0 flex-col items-center border-r-hairline border-nav-border bg-nav-rail py-3'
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
      {/* The doors, each with its places under it; in a short window this part scrolls and the mark and the foot stay. */}
      <div
        ref={doorBox}
        className="relative flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-x-hidden overflow-y-auto py-0-5 scrollbar-none"
      >
        {model.groups.map((group) => (
          <div
            key={group.module}
            data-rail-group={group.module}
            className="relative flex w-16 shrink-0 flex-col items-center gap-1 py-1"
          >
            {group.open ? (
              // The tray: the open door and its places read as one, on the left menu's ground (D-437).
              <span
                aria-hidden="true"
                data-rail-tray
                className="pointer-events-none absolute inset-0 rounded-3 bg-nav-surface inset-ring inset-ring-nav-border"
              />
            ) : null}
            {group.here && tint !== null ? (
              <span
                aria-hidden="true"
                data-door-tint
                className="pointer-events-none absolute inset-x-1 rounded-row bg-nav-selected"
                style={{ top: tint.top, height: tint.height }}
              />
            ) : null}
            <DoorLink group={group} entry={group.here && !model.current} />
            <Places group={group} counts={counts} />
          </div>
        ))}
      </div>
      <div className="flex shrink-0 flex-col items-center gap-1 pt-3">
        {model.shared.length > 0 || core ? (
          <>
            <div role="separator" className="mb-2 h-hair w-8 shrink-0 bg-nav-border" />
            {model.shared.map(({ module, entry, current }) => {
              const Own = searchOf(entry) === undefined ? OWN_ITEMS[entry.route] : undefined;
              return Own === undefined ? (
                <PlaceLink
                  key={placeStop(module, entry)}
                  module={module}
                  entry={entry}
                  current={current}
                  ground="rail"
                />
              ) : (
                <Own key={placeStop(module, entry)} />
              );
            })}
            {core && <UpdatesLink />}
          </>
        ) : null}
        {/* The person a step apart from the places above them, as the design draws it. */}
        <div className="mt-1 flex">
          <AccountMenu />
        </div>
      </div>
    </nav>
  );
};
