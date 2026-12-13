/**
 * The rail: the places you go, down the window's left edge (D-110).
 *
 * The workspace's name heads the sidebar beside it, the one door to the
 * workspace menu (D-206). Every entry is a route or a menu that exists without the rail — it adds
 * no destination. Drawn to the approved design (2026-11-30): the workspace's mark at the top, the products' doors, a
 * hairline, the places, and at the foot the person, whose menu opens Settings (D-146), as the palette also does. Below the narrow
 * breakpoint it is not in the layout: it opens with the sidebar, in the same overlay.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n/i18n-provider';
import { noticesOf, running, sidebarModule, type RailEntry as Entry } from '../../modules/registry';
import { useUpdatesUnread } from '../../data/queries';
import { useDeepWork } from './deep-work';
import { isModuleMatch, moduleOf, type RouteName } from '../../router/routes';
import { Link, useRoute } from '../../router/router-provider';
import { cn } from '../../ui/cn';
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

/**
 * Where each product was last left, by workspace and module, for this page's life: its door opens it there again, as chat's
 * opens the channel you were last in (G0 minor 17). A door whose route is the core's front door keeps the core's own memory.
 */
const lastPlaces = new Map<string, string>();

/**
 * A product's door (design §6.10): its glyph with its name under it, so the products read as a choice and not as places
 * among places. Marked while any screen of its module is open, as a section is, since the screen's own row or tab is the
 * page; it opens the module where it was last left, else its route (chat's is the core's front door).
 */
const DoorLink = ({
  entry,
  module,
}: {
  readonly entry: Entry;
  readonly module: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { match, pathname, search, navigate } = useRoute();
  const current =
    match.name === entry.route || (match.name !== 'notFound' && moduleOf(match.name) === module);
  const place = `${workspace.id}:${module}`;
  const remembers = entry.route !== 'workspace';
  useEffect(() => {
    if (current && remembers) lastPlaces.set(place, `${pathname}${search}`);
  }, [current, remembers, place, pathname, search]);
  const address = (remembers ? lastPlaces.get(place) : undefined) ?? null;
  const nav = useNav();
  const look = {
    ...(current ? { 'aria-current': 'true' as const, 'data-door-current': '' } : {}),
    className: railDoorClasses(current),
  };
  // The open module's door brings a hidden sidebar back (left menu v1, decision 7).
  const reveal = (event: React.MouseEvent<HTMLAnchorElement>): void => {
    if (!current || nav?.hidden !== true) return;
    event.preventDefault();
    nav.setHidden(false);
  };
  const inside = (
    <>
      <RailMark glyph={entry.glyph} />
      {/* A name longer than the door wraps, hyphenated in the page's language, rather than run into the rail's edge. */}
      <span className="max-w-full px-1 text-center break-words hyphens-auto">{t(entry.label)}</span>
    </>
  );
  if (address === null || current)
    return (
      <Link to={entry.route} params={{ slug: workspace.slug }} {...look} onClick={reveal}>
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
        navigate(address);
      }}
    >
      {inside}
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

/**
 * A place that is a link and no more: the page it opens is the one it says it is on. A place that is a view of a page (the
 * inbox's mentions) is current only with its query.
 */
/** The query a place opens its route with, where it has one. */
const searchOf = (entry: Entry): string | undefined =>
  'search' in entry ? entry.search : undefined;

const PlaceLink = ({ entry }: { readonly entry: Entry }): React.JSX.Element => {
  const { t } = useI18n();
  const query = searchOf(entry);
  const { workspace } = useWorkspace();
  const { match, search } = useRoute();
  const current =
    match.name === entry.route &&
    (query === undefined || new URLSearchParams(search).toString() === query);
  return (
    <Tooltip look="slip" content={t(entry.label)} side="right">
      <Link
        to={entry.route}
        params={{ slug: workspace.slug }}
        {...(query === undefined ? {} : { search: query })}
        {...(current ? { 'aria-current': 'page' as const } : {})}
        className={railItemClasses(current)}
      >
        <RailItemContent glyph={entry.glyph} label={t(entry.label)} />
      </Link>
    </Tooltip>
  );
};

/**
 * The places that are more than a link — a dot, a count, a panel — and so draw themselves, by the route they are
 * on the rail for. Every other entry a manifest lists is a `PlaceLink`.
 */
const OWN_ITEMS: Partial<Record<RouteName, () => React.JSX.Element>> = {
  inbox: InboxLink,
};

/**
 * A place that opens the command palette on another module's screens (`paletteElsewhere`, design §6.34): the same square, a
 * button now, its tip naming the chord that opens the palette too.
 */
const PaletteButton = ({
  entry,
  open,
}: {
  readonly entry: Entry;
  readonly open: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const mod = useMemo(() => keyLabels(isMacPlatform(navigator)).mod, []);
  return (
    <Tooltip look="slip" content={`${t(entry.label)}  ${mod} K`} side="right">
      <button
        type="button"
        aria-keyshortcuts="Control+K Meta+K"
        onClick={open}
        className={railItemClasses(false)}
      >
        <RailItemContent glyph={entry.glyph} label={t(entry.label)} />
      </button>
    </Tooltip>
  );
};

const RailItem = ({
  entry,
  module,
}: {
  readonly entry: Entry;
  readonly module: string;
}): React.JSX.Element => {
  const { match } = useRoute();
  const openPalette = useOverlayDoor();
  const here = isModuleMatch(match) ? moduleOf(match.name) : null;
  if ('paletteElsewhere' in entry && here !== null && here !== module && openPalette !== null)
    return <PaletteButton entry={entry} open={openPalette} />;
  const Own = searchOf(entry) === undefined ? OWN_ITEMS[entry.route] : undefined;
  return Own === undefined ? <PlaceLink entry={entry} /> : <Own />;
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

interface RailProps {
  /** Inside the narrow window's overlay: as tall as the panel. */
  readonly overlay?: boolean;
}

export const Rail = ({ overlay = false }: RailProps): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const modules = useModules();
  const { match } = useRoute();
  // Beside a module's own column (Projects'), the rail's edge is that column's, a step firmer than chat's (polish v5.2).
  const own =
    match.name !== 'settings' &&
    match.name !== 'settingsHome' &&
    sidebarModule(isModuleMatch(match) ? moduleOf(match.name) : null, modules) !== null;
  // The core's own place, Updates, where chat is not there to hold them (`UpdatesLink`).
  const core = !modules.includes('chat') && Object.keys(noticesOf(modules)).length > 0;
  const entries = running(modules).flatMap((module) =>
    module.rail.map((entry: Entry) => ({ module: module.id, entry })),
  );
  const doors = entries.filter(({ entry }) => 'door' in entry);
  const places = entries.filter(({ entry }) => !('door' in entry));
  const doorBox = useRef<HTMLDivElement | null>(null);
  const tint = useDoorTint(
    doorBox,
    isModuleMatch(match) ? (moduleOf(match.name) ?? '') : match.name,
  );
  return (
    <nav
      aria-label={t('rail.label')}
      data-shell="rail"
      data-ring-on
      className={
        overlay
          ? cn(
              'work-type flex h-full w-rail shrink-0 flex-col items-center gap-1 bg-nav-rail py-3',
              // In the drawer too, Projects' menu shares the rail's tone in light, so the hairline parts them (D-390).
              own && 'border-r-hairline border-work-nav-border',
            )
          : cn(
              'work-type flex w-rail shrink-0 flex-col items-center gap-1 border-r-hairline bg-nav-rail py-3',
              own ? 'border-work-nav-border' : 'border-nav-border',
            )
      }
    >
      {/* The workspace's mark heads the rail (approved design, 2026-11-30): its first letter on the accent, a picture and not
          a control; its name and its menu are the sidebar's band beside it. */}
      <span
        aria-hidden="true"
        className="mb-2 inline-grid size-10 shrink-0 place-items-center rounded-row bg-accent text-workspace text-on-accent"
      >
        {Array.from(initialsOf(workspace.name))[0]}
      </span>
      {/* The products first, a hairline under them, then the places, one column of squares a step apart; at the foot the
          person, whose menu holds Settings, the theme and signing out. */}
      <div ref={doorBox} className="relative flex shrink-0 flex-col items-center gap-1">
        {tint === null ? null : (
          <span
            aria-hidden="true"
            data-door-tint
            className="pointer-events-none absolute inset-x-0 rounded-row bg-nav-selected"
            style={{ top: tint.top, height: tint.height }}
          />
        )}
        {doors.map(({ module, entry }) => (
          <DoorLink key={`${module}.${entry.route}`} module={module} entry={entry} />
        ))}
      </div>
      {places.length > 0 || core ? (
        <>
          <div role="separator" className="my-2 h-hair w-8 shrink-0 bg-nav-border" />
          {places.map(({ module, entry }) => (
            <RailItem
              key={`${module}.${entry.route}.${searchOf(entry) ?? ''}`}
              entry={entry}
              module={module}
            />
          ))}
          {core && <UpdatesLink />}
        </>
      ) : null}
      <div className="mt-auto flex flex-col items-center gap-1">
        <AccountMenu />
      </div>
    </nav>
  );
};
