/**
 * A module's sidebar, drawn from its declaration (left menu v1, D-376): the shell's one renderer for every module's levels. The
 * module ships its declaration in the manifest and its data source in its own chunk; everything else is here, once — the stage
 * the levels stand in, the back row, the context header and its switcher, the folds, one Tab stop per level with the arrows, the
 * focus rule and the motion. Nothing here names a module.
 *
 * - **The route decides the level** (`placeOf`): a project's address opens its level, so a reload, a deep link, Back and Forward
 *   agree. **Back is a peek**: the root shows again with the open thing's row marked, and the page stays; a click on any row opens
 *   its level, and it is never written to the address.
 * - **No layout moves**: the levels are stacked in one stage; the one that is not shown is `hidden` and `inert`, and `inert`
 *   while it leaves.
 * - **Focus follows the person**: a level that hides while focus is in it hands focus to the new level's current item (a drill-in
 *   lands on the current page, Back on the thing's row); otherwise focus stays where it is.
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
import { flushSync } from 'react-dom';
import { NavGlyph } from '../../components/drawn-glyphs';
import { useI18n } from '../../i18n/i18n-provider';
import type { ModuleManifest } from '../../modules/manifest';
import {
  currentPageOf,
  foldsOf,
  NO_NAV_DATA,
  pagesOf,
  placeOf,
  type NavAddress,
  type NavContext,
  type NavData,
  type NavHeader,
  type NavLevel,
  type NavOption,
  type NavPage,
  type NavPlace,
  type NavRow,
  type NavRows,
  type NavSection,
  type NavSource,
} from '../../modules/navigation';
import { spell, type RouteName } from '../../router/routes';
import { handledByBrowser, useRoute } from '../../router/router-provider';
import { captureBoxes, playFlip } from '../../ui/flip';
import { cn } from '../../ui/cn';
import { keepFocusFor, MAIN_ID } from '../../ui/main';
import { prefersReducedMotion } from '../../ui/reduced-motion';
import { LoadingStatus, Skeleton } from '../../ui/skeleton';
import { Tooltip } from '../../ui/tooltip';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { useSession } from '../session/session';
import { arrive, freeze, leave, navMotion, shiftX, shiftY, snapStill } from './nav-motion';
import { ContextHeader } from './nav-switcher';
import { useNav } from './nav';
import { useRoving } from './roving';
import { useWorkspace } from './workspace';

type SidebarDeclaration = NonNullable<ModuleManifest['sidebar']>;

/** The header's stand-in while the chosen thing's own header loads. */
interface Provisional {
  readonly value: string;
  readonly name: string;
  readonly mark: React.ReactNode;
  readonly key: string;
}
interface NavModule {
  readonly id: string;
  readonly sidebar: SidebarDeclaration;
  readonly rail: ModuleManifest['rail'];
}

/** The approved design's navigation row (spec §5): 32px, 13px words, a 16px glyph in the muted navigation ink. */
const rowClasses =
  'flex h-control w-full min-w-0 shrink-0 items-center gap-2-5 rounded-md pr-2 pl-2-5 text-left text-control text-nav-ink transition-colors duration-hover ease-standard hover:bg-nav-hover max-narrow:h-touch';
/** Where you are reads at a glance (polish v5.2): a deeper fill than the pointer's, semibold words, the glyph in the accent. */
const hereClasses =
  'bg-work-nav-selected font-semibold hover:bg-work-nav-selected [&>svg]:text-accent-text';
/** A quarter turn back, written once: a folded section's chevron (the design's `rotate(-90deg)`). */
const TURNED = { rotate: '-90deg' } as const;
const headClasses =
  'flex h-7 items-center pr-1 pl-2-5 text-fine-loose font-semibold text-nav-ink-muted';

// One lazy source per module, made once: a new one on each draw would load and mount it again.
const sources = new Map<string, React.LazyExoticComponent<NavSource>>();
const sourceOf = (module: NavModule): React.LazyExoticComponent<NavSource> => {
  const known = sources.get(module.id);
  if (known !== undefined) return known;
  const made = lazy(module.sidebar.source);
  sources.set(module.id, made);
  return made;
};

/** Where a person's folds are kept: per person, workspace and module, on this device. */
const foldKey = (user: string, workspace: string, module: string): string =>
  `purlay.nav.folds.${user}.${workspace}.${module}`;

const readFolds = (key: string): Readonly<Record<string, boolean>> => {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    if (typeof stored !== 'object' || stored === null) return {};
    return Object.fromEntries(
      Object.entries(stored).filter(
        (entry): entry is [string, boolean] => typeof entry[1] === 'boolean',
      ),
    );
  } catch {
    return {};
  }
};

const writeFolds = (key: string, folds: Readonly<Record<string, boolean>>): void => {
  try {
    localStorage.setItem(key, JSON.stringify(folds));
  } catch {
    // A browser that keeps nothing keeps the folds for this page alone.
  }
};

/** An address of a route of the module, as a link's `href`. The declaration's routes are held to the router's by its test. */
const addressOf = (
  route: string,
  params: Readonly<Record<string, string>>,
  search?: string,
): string => {
  const path = spell(route as RouteName, params);
  return search === undefined || search === '' ? path : `${path}?${search}`;
};

interface Go {
  /** Opens an address as a link does: the browser keeps a click with a modifier. */
  readonly onClick: (event: React.MouseEvent<HTMLAnchorElement>, address: string) => boolean;
}

/** A page of a level: a link with its glyph, marked while it is the current place, with its count where it has one. */
const PageRow = ({
  page,
  params,
  current,
  count,
  go,
}: {
  readonly page: NavPage;
  readonly params: Readonly<Record<string, string>>;
  readonly current: boolean;
  readonly count: number | undefined;
  readonly go: Go;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const address = addressOf(page.route, params, page.search);
  return (
    <a
      href={address}
      data-rove={`page:${page.id}`}
      {...(current ? { 'data-rove-current': '', 'aria-current': 'page' as const } : {})}
      data-nav-arrive
      className={cn(rowClasses, current && hereClasses)}
      onClick={(event) => {
        go.onClick(event, address);
      }}
    >
      <NavGlyph name={page.glyph} className="text-nav-ink-muted" />
      <span className="min-w-0 truncate">{t(page.label)}</span>
      {count === undefined || count === 0 ? null : (
        <span className="ml-auto text-fine-loose font-medium text-nav-ink-muted tabular-nums">
          {format.number(count)}
        </span>
      )}
    </a>
  );
};

/** A row the module handed up: a link with its mark; a row that opens a level shows a chevron on hover and focus. */
const DataRow = ({
  row,
  slug,
  marked,
  onOpen,
  go,
}: {
  readonly row: NavRow;
  readonly slug: string;
  /** Its level is open behind a peek: tinted, and `aria-current="true"` (the page is inside it). */
  readonly marked: boolean;
  readonly onOpen: (row: NavRow, element: HTMLElement) => void;
  readonly go: Go;
}): React.JSX.Element => {
  const address = addressOf(row.route, { slug, ...row.params });
  return (
    <li className="flex flex-col">
      <a
        href={address}
        data-rove={`row:${row.id}`}
        {...(row.opens === undefined ? {} : { 'data-opens': row.opens })}
        {...(marked ? { 'data-rove-current': '', 'aria-current': 'true' as const } : {})}
        {...(row.title === undefined ? {} : { title: row.title })}
        className={cn(
          'group',
          rowClasses,
          marked && 'bg-work-nav-selected hover:bg-work-nav-selected',
        )}
        onClick={(event) => {
          if (handledByBrowser(event)) return;
          if (row.opens !== undefined) {
            event.preventDefault();
            onOpen(row, event.currentTarget);
            return;
          }
          go.onClick(event, address);
        }}
      >
        <span className="inline-grid size-4 shrink-0 place-items-center">{row.mark}</span>
        <span className="min-w-0 truncate">{row.label}</span>
        {row.spoken === undefined ? null : <VisuallyHidden>{row.spoken}</VisuallyHidden>}
        {row.opens === undefined ? null : (
          <NavGlyph
            name="chevron-right"
            size="sm"
            className={cn(
              'ml-auto text-nav-ink-muted opacity-0 transition-opacity duration-hover ease-standard group-hover:opacity-100 group-focus-visible:opacity-100',
              marked && 'text-accent-text opacity-100',
            )}
          />
        )}
      </a>
    </li>
  );
};

const Waiting = (): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <LoadingStatus label={t('common.loading')} className="flex flex-col gap-2 px-2-5 py-2">
      <Skeleton />
      <Skeleton />
    </LoadingStatus>
  );
};

/** A rows section's body in its state: waiting, failed with Retry where it stands, empty in words, or its rows. */
const RowsBody = ({
  rows,
  slug,
  marked,
  onOpen,
  go,
}: {
  readonly rows: NavRows | undefined;
  readonly slug: string;
  readonly marked: string | null;
  readonly onOpen: (row: NavRow, element: HTMLElement) => void;
  readonly go: Go;
}): React.JSX.Element => {
  const { t } = useI18n();
  if (rows === undefined || rows.kind === 'loading') return <Waiting />;
  if (rows.kind === 'failed') {
    return (
      <div role="alert" className="flex flex-col items-start gap-1 px-2-5 py-1">
        <p className="text-fine text-nav-ink-muted">{rows.words}</p>
        <button
          type="button"
          data-rove="retry"
          data-ring-on
          onClick={rows.retry}
          className="press-icon inline-flex h-small items-center rounded-md px-2 text-control font-medium text-nav-ink hover:bg-nav-hover"
        >
          {t('common.retry')}
        </button>
      </div>
    );
  }
  if (rows.rows.length === 0) {
    return <p className="px-2-5 py-1 text-fine text-nav-ink-muted">{rows.empty}</p>;
  }
  return (
    <>
      <ul className="flex flex-col">
        {rows.rows.map((row) => (
          <DataRow
            key={row.id}
            row={row}
            slug={slug}
            marked={marked === row.id}
            onOpen={onOpen}
            go={go}
          />
        ))}
      </ul>
      {rows.more === undefined ? null : (
        <button
          type="button"
          data-rove="more"
          data-ring-on
          disabled={rows.more.busy}
          onClick={rows.more.load}
          className="press-icon inline-flex h-small items-center self-start rounded-md px-2-5 text-control font-medium text-nav-ink hover:bg-nav-hover disabled:text-nav-ink-muted"
        >
          {rows.more.label}
        </button>
      )}
    </>
  );
};

interface LevelProps {
  readonly module: string;
  readonly level: NavLevel;
  readonly params: Readonly<Record<string, string>>;
  readonly address: NavAddress;
  readonly data: NavData;
  readonly open: ReadonlySet<string>;
  readonly onFold: (section: string, open: boolean, head: HTMLElement) => void;
  readonly marked: string | null;
  readonly onOpen: (row: NavRow, element: HTMLElement) => void;
  readonly go: Go;
}

/** A level's sections in order: pages, a folded or open section of rows, each head with its action. */
const Sections = ({
  module,
  level,
  params,
  address,
  data,
  open,
  onFold,
  marked,
  onOpen,
  go,
}: LevelProps): React.JSX.Element => {
  const { t, format } = useI18n();
  const current = currentPageOf(
    level.sections.flatMap((section) => section.pages ?? []),
    address,
  );
  return (
    <>
      {level.sections.map((section: NavSection, index) => {
        const folded = section.fold !== undefined && !open.has(section.id);
        const rows = section.rows === true ? data.rows[section.id] : undefined;
        const count = rows?.kind === 'ready' ? rows.count : undefined;
        const bodyId = `nav-${module}-${section.id}`;
        const action =
          section.action !== undefined && data.actions[section.id] === true ? section.action : null;
        const actionAddress = action === null ? '' : addressOf(action.route, params);
        return (
          <section
            key={section.id}
            data-nav-section
            {...(section.label === undefined ? {} : { 'aria-labelledby': `${bodyId}-label` })}
            className={cn(
              'flex shrink-0 flex-col',
              index > 0 && section.label !== undefined && 'mt-5',
            )}
          >
            {section.label === undefined ? null : (
              <div className={cn(headClasses, 'mb-0-5')}>
                {section.fold === undefined ? (
                  <h2 id={`${bodyId}-label`}>{t(section.label)}</h2>
                ) : (
                  <h2 id={`${bodyId}-label`} className="min-w-0 flex-1">
                    <button
                      type="button"
                      id={`nav-fold-${module}-${section.id}`}
                      data-rove={`fold:${section.id}`}
                      data-fold
                      aria-expanded={!folded}
                      aria-controls={bodyId}
                      onClick={(event) => {
                        onFold(section.id, folded, event.currentTarget);
                      }}
                      className="-ml-2-5 flex h-7 w-full items-center gap-1-5 rounded-md pr-1-5 pl-2-5 text-left font-semibold hover:text-nav-ink max-narrow:h-touch"
                    >
                      <NavGlyph
                        name="chevron"
                        size="xs"
                        className="transition-transform duration-opening ease-standard"
                        {...(folded ? { style: TURNED } : {})}
                      />
                      {t(section.label)}
                      {count === undefined ? null : (
                        <span className="ml-auto pr-0-5 font-medium tabular-nums">
                          <span aria-hidden="true">{format.number(count.value)}</span>
                          <VisuallyHidden>{count.spoken}</VisuallyHidden>
                        </span>
                      )}
                    </button>
                  </h2>
                )}
                {action === null ? null : (
                  <Tooltip look="slip" side="bottom" content={t(action.label)}>
                    <a
                      href={actionAddress}
                      data-rove={`action:${section.id}`}
                      data-ring-on
                      aria-label={t(action.label)}
                      onClick={(event) => {
                        go.onClick(event, actionAddress);
                      }}
                      // 24 drawn, 32 to press (polish v5.2: no target under 24); a finger's 44 below the narrow line.
                      className="press-icon relative ml-auto inline-grid size-6 shrink-0 place-items-center rounded-md text-nav-ink-muted after:absolute after:-inset-1 hover:bg-nav-hover hover:text-nav-ink max-narrow:size-touch"
                    >
                      <NavGlyph name={action.glyph} size="sm" />
                    </a>
                  </Tooltip>
                )}
              </div>
            )}
            <div id={bodyId} data-nav-body className="flex flex-col" hidden={folded}>
              {folded ? null : (
                <>
                  {(section.pages ?? []).map((page) => (
                    <PageRow
                      key={page.id}
                      page={page}
                      params={params}
                      current={current === page.id}
                      count={page.counter === undefined ? undefined : data.counters[page.counter]}
                      go={go}
                    />
                  ))}
                  {section.rows === true ? (
                    <RowsBody
                      rows={rows}
                      slug={params['slug'] ?? ''}
                      marked={marked}
                      onOpen={onOpen}
                      go={go}
                    />
                  ) : null}
                </>
              )}
            </div>
          </section>
        );
      })}
    </>
  );
};

/** The person's folds over the declaration's, and a section the module unfolds until the person folds it. */
const useFolds = (
  module: NavModule,
  data: NavData,
): readonly [ReadonlySet<string>, (section: string, open: boolean) => void] => {
  const { user } = useSession();
  const { workspace } = useWorkspace();
  const key = foldKey(user.id, workspace.id, module.id);
  const [chosen, setChosen] = useState(() => readFolds(key));
  const declared = useMemo(() => foldsOf(module.sidebar.levels), [module.sidebar.levels]);
  const open = useMemo(() => {
    const result = new Set<string>();
    for (const [section, openByDefault] of declared) {
      const rows = data.rows[section];
      const unfold = rows?.kind === 'ready' && rows.unfold === true;
      if (chosen[section] ?? (unfold || openByDefault)) result.add(section);
    }
    return result;
  }, [declared, chosen, data.rows]);
  const setFold = useCallback(
    (section: string, next: boolean): void => {
      setChosen((now) => {
        const stored = { ...now, [section]: next };
        writeFolds(key, stored);
        return stored;
      });
    },
    [key],
  );
  return [open, setFold];
};

/** The work area's page rises in as the sidebar moves (left menu v1 §7): it snaps on an interrupt, as everything does. */
const pageArrives = (): void => {
  const main = document.getElementById(MAIN_ID);
  const motion = navMotion();
  freeze([main], false);
  arrive(
    main,
    { opacity: 0, transform: shiftY(motion.rise) },
    {
      duration: motion.pageIn,
      delay: motion.pageDelay,
      easing: motion.enter,
    },
  );
};

/** The level's current item, or its first: where focus lands when a level appears under it. */
const entryItem = (level: HTMLElement | null, row: string | null): HTMLElement | null => {
  if (level === null) return null;
  const items = [...level.querySelectorAll<HTMLElement>('[data-rove]')];
  return (
    (row === null ? undefined : items.find((item) => item.dataset['rove'] === `row:${row}`)) ??
    items.find((item) => item.dataset['roveCurrent'] !== undefined) ??
    items[0] ??
    null
  );
};

/** How long a pointer rests on a row before what it opens is asked for ahead: a sweep across the list asks for nothing. */
const INTENT_MS = 100;

/** The path of an address, for `keepFocusFor`. */
const pathOf = (address: string): string => address.split('?')[0] ?? address;

export const ModuleNav = ({ module }: { readonly module: NavModule }): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { match, search, pathname, navigate } = useRoute();
  const nav = useNav();
  const levels = module.sidebar.levels;
  // On a wide window focus stays on the row chosen when the path changes; in the drawer it goes to the page as the drawer
  // closes, and a change of query alone moves no focus at all.
  const keepFocusOn = useCallback(
    (to: string): void => {
      if (nav?.narrow !== true && pathOf(to) !== pathname) keepFocusFor.current = pathOf(to);
    },
    [nav?.narrow, pathname],
  );
  const params = useMemo(
    (): Readonly<Record<string, string>> => ('params' in match ? match.params : {}),
    [match],
  );
  const address = useMemo(
    (): NavAddress => ({ route: match.name, params, search }),
    [match.name, params, search],
  );
  const routed = placeOf(levels, address);
  const routedValue = routed.level === 'context' ? routed.value : null;
  const [peeked, setPeeked] = useState<string | null>(null);
  // A peek lasts while its thing is open: another address ends it.
  if (peeked !== null && peeked !== routedValue) setPeeked(null);
  const peeking = peeked !== null && peeked === routedValue;
  const shown: NavPlace = peeking ? { level: 'root' } : routed;
  // The context level stays drawn after the route leaves it, so its leaving can be seen.
  const [kept, setKept] = useState<Extract<NavPlace, { level: 'context' }> | null>(
    routed.level === 'context' ? routed : null,
  );
  if (
    routed.level === 'context' &&
    (kept?.value !== routed.value || kept.context.id !== routed.context.id)
  ) {
    setKept(routed);
  }
  const [data, setData] = useState<NavData>(NO_NAV_DATA);
  // What the person chose stands in the header while its own answer comes (the row's or the switcher's name and mark), so the
  // header flies and stays in place rather than blinking through a skeleton.
  const [chosen, setChosen] = useState<Provisional | null>(null);
  const [open, setFold] = useFolds(module, data);
  const [switching, setSwitching] = useState(false);
  const Source = sourceOf(module);

  const stage = useRef<HTMLDivElement | null>(null);
  const rootLayer = useRef<HTMLDivElement | null>(null);
  const contextLayer = useRef<HTMLDivElement | null>(null);
  const flightFrom = useRef<DOMRect | null>(null);
  const pageMotion = useRef(false);

  const back = useCallback((): void => {
    if (routedValue !== null) setPeeked(routedValue);
  }, [routedValue]);
  const rootRoving = useRoving(null);
  const contextRoving = useRoving(back);

  const go = useMemo(
    (): Go => ({
      onClick: (event, to): boolean => {
        if (handledByBrowser(event)) return false;
        event.preventDefault();
        pageMotion.current = true;
        keepFocusOn(to);
        navigate(to);
        return true;
      },
    }),
    [navigate, keepFocusOn],
  );

  const onOpen = useCallback(
    (row: NavRow, element: HTMLElement): void => {
      flightFrom.current = element.getBoundingClientRect();
      setChosen({ value: row.id, name: row.label, mark: row.mark, key: '' });
      // The open thing's own row, behind a peek: its level comes back and the page stays.
      if (row.id === routedValue) {
        setPeeked(null);
        return;
      }
      if (nav?.open === true) nav.closeLater.current = true;
      pageMotion.current = true;
      setPeeked(null);
      const to = addressOf(row.route, { slug: workspace.slug, ...row.params });
      keepFocusOn(to);
      navigate(to);
    },
    [navigate, nav, routedValue, workspace.slug, keepFocusOn],
  );

  const onFold = useCallback(
    (section: string, opening: boolean, head: HTMLElement): void => {
      const levelElement = head.closest<HTMLElement>('[data-nav-level]');
      const ownSection = head.closest('[data-nav-section]');
      const below =
        levelElement === null
          ? []
          : [...levelElement.querySelectorAll<HTMLElement>('[data-nav-section]')].filter(
              (each) =>
                ownSection !== null &&
                (ownSection.compareDocumentPosition(each) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
            );
      const reduced = prefersReducedMotion();
      const first = captureBoxes(below);
      flushSync(() => {
        setFold(section, opening);
      });
      const motion = navMotion();
      playFlip(first, { duration: motion.layout, easing: motion.standard, reduced });
      if (opening) {
        const body = ownSection?.querySelector('[data-nav-body]') ?? null;
        arrive(
          body,
          { opacity: 0, transform: shiftY(-motion.rise) },
          {
            duration: motion.layout,
            easing: motion.standard,
          },
        );
      }
    },
    [setFold],
  );

  const shownKey = shown.level === 'root' ? 'root' : `context:${shown.value}`;
  const lastShown = useRef<string | null>(null);

  // The levels change by the person's hand or the route's: the one that leaves goes first and faster, the one that comes
  // arrives from its own side; a switch of the open thing moves only the header's words. Interrupted, everything continues
  // from where it is drawn.
  useLayoutEffect(() => {
    const rootElement = rootLayer.current;
    const contextElement = contextLayer.current;
    const was = lastShown.current;
    lastShown.current = shownKey;
    const showRoot = shownKey === 'root';
    const incoming = showRoot ? rootElement : contextElement;
    const outgoing = showRoot ? contextElement : rootElement;
    if (was === null) {
      // The first draw: the route's level, still.
      if (incoming !== null) {
        incoming.hidden = false;
        incoming.inert = false;
      }
      if (outgoing !== null) {
        outgoing.hidden = true;
        outgoing.inert = true;
      }
      return;
    }
    if (was === shownKey) return;
    freeze([stage.current]);
    // Whatever this change does not move again snaps to its place: nothing is left faded by the motion it interrupted.
    try {
      const motion = navMotion();
      const focusWasOut = outgoing?.contains(document.activeElement) === true;
      const switched = !showRoot && was.startsWith('context:');
      if (incoming !== null) {
        incoming.hidden = false;
        incoming.inert = false;
      }
      if (switched) {
        // Only the header's words rise; the pages stay.
        const words = contextElement?.querySelectorAll('[data-nav-words], [data-nav-meta]') ?? [];
        [...words].forEach((word, index) => {
          arrive(
            word,
            { opacity: 0, transform: shiftY(motion.rise * 1.5) },
            {
              duration: motion.pageIn,
              delay: index * motion.stagger,
              easing: motion.standard,
            },
          );
        });
        if (focusWasOut || contextElement?.contains(document.activeElement) !== true) return;
        contextElement.querySelector<HTMLElement>('[data-nav-header]')?.focus();
        return;
      }
      if (outgoing !== null) {
        outgoing.inert = true;
        leave(
          outgoing,
          { opacity: 0, transform: shiftX(showRoot ? motion.shift : -motion.shift) },
          {
            duration: motion.levelOut,
            easing: motion.exit,
          },
          () => {
            outgoing.hidden = true;
          },
        );
      }
      if (showRoot) {
        // Back: the thing's row is brought into view first, and the root comes from the left once the level going has gone, so
        // the two levels' words are never drawn over each other.
        const row = entryItem(rootElement, was.slice('context:'.length));
        row?.scrollIntoView({ block: 'nearest' });
        arrive(
          rootElement,
          { opacity: 0, transform: shiftX(-motion.shift) },
          {
            duration: motion.level,
            delay: motion.levelOut,
            easing: motion.standard,
          },
        );
        if (focusWasOut) row?.focus();
        return;
      }
      // A drill-in: the header rises from the row that was chosen, painted on the sidebar so nothing shows through; its line
      // under the name comes after; the pages arrive from the right, one after another.
      const header = contextElement?.querySelector<HTMLElement>('[data-nav-header]') ?? null;
      const from = flightFrom.current;
      flightFrom.current = null;
      if (header !== null && from !== null) {
        const to = header.getBoundingClientRect();
        arrive(
          header,
          { transform: shiftY(from.top - to.top), opacity: 1 },
          {
            duration: motion.level,
            easing: motion.standard,
          },
        );
        const meta = header.querySelector('[data-nav-meta]');
        arrive(
          meta,
          { opacity: 0, transform: 'none' },
          {
            duration: motion.level - motion.delay,
            delay: motion.delay,
            easing: motion.enter,
          },
        );
      } else {
        arrive(
          header,
          { opacity: 0, transform: shiftX(motion.shift) },
          {
            duration: motion.level,
            easing: motion.standard,
          },
        );
      }
      const pages = [
        ...(contextElement?.querySelectorAll('[data-nav-arrive], [data-nav-divider]') ?? []),
      ];
      pages.forEach((page, index) => {
        arrive(
          page,
          { opacity: 0, transform: shiftX(motion.shift) },
          {
            duration: motion.level,
            delay: motion.delay + index * motion.stagger,
            easing: motion.standard,
          },
        );
      });
      if (focusWasOut) entryItem(contextElement, null)?.focus();
    } finally {
      snapStill(stage.current);
    }
  }, [shownKey]);

  // The page a sidebar choice opens rises in beside it.
  const placeKey = `${match.name}:${routedValue ?? ''}?${search}`;
  const lastPlace = useRef(placeKey);
  useLayoutEffect(() => {
    if (lastPlace.current === placeKey) return;
    lastPlace.current = placeKey;
    if (!pageMotion.current) return;
    pageMotion.current = false;
    pageArrives();
  }, [placeKey]);

  // A row that opens a level, reached for: what its page reads is asked for ahead (`prefetch`). Focus is a choice of the row
  // already; a pointer only once it rests on the row, so a sweep across the list asks for nothing.
  const resting = useRef<{ readonly id: string; readonly timer: number } | null>(null);
  const prefetch = data.prefetch;
  const rowOf = (target: EventTarget): string | undefined =>
    target instanceof Element
      ? target.closest<HTMLElement>('[data-opens]')?.dataset['rove']?.slice('row:'.length)
      : undefined;
  const restOn = (target: EventTarget): void => {
    const id = rowOf(target);
    if (prefetch === undefined || id === resting.current?.id) return;
    if (resting.current !== null) window.clearTimeout(resting.current.timer);
    resting.current =
      id === undefined
        ? null
        : {
            id,
            timer: window.setTimeout(() => {
              prefetch(id);
            }, INTENT_MS),
          };
  };
  useEffect(
    () => (): void => {
      if (resting.current !== null) window.clearTimeout(resting.current.timer);
    },
    [],
  );

  const contextPlace = kept;
  const contextParams =
    contextPlace === null
      ? params
      : { ...params, slug: workspace.slug, [contextPlace.context.param]: contextPlace.value };
  const sourcePlace: NavPlace = routed;

  return (
    <nav
      aria-label={t(module.rail.find((entry) => entry.door === true)?.label ?? 'sidebar.label')}
      className="work-type work-surface relative flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      <Suspense fallback={null}>
        <Source place={sourcePlace} open={open} switching={switching} onData={setData} />
      </Suspense>
      <div
        ref={stage}
        onPointerOver={(event) => {
          restOn(event.target);
        }}
        onPointerOut={(event) => {
          // Where the pointer went: another row, or off the rows (nothing to rest on).
          restOn(event.relatedTarget ?? document.body);
        }}
        onFocus={(event) => {
          const id = rowOf(event.target);
          if (id !== undefined) prefetch?.(id);
        }}
        className="relative min-h-0 flex-1"
      >
        <div
          ref={(element) => {
            rootLayer.current = element;
            rootRoving.ref.current = element;
          }}
          data-nav-level="root"
          onKeyDown={rootRoving.onKeyDown}
          onFocus={rootRoving.onFocus}
          className="absolute inset-0 flex flex-col overflow-y-auto px-2 pt-1 pb-4"
        >
          <Sections
            module={module.id}
            level={levels.root}
            params={{ slug: workspace.slug }}
            address={address}
            data={data}
            open={open}
            onFold={onFold}
            marked={peeking ? peeked : null}
            onOpen={onOpen}
            go={go}
          />
        </div>
        {contextPlace === null ? null : (
          <ContextLevel
            ref={(element) => {
              contextLayer.current = element;
              contextRoving.ref.current = element;
            }}
            roving={contextRoving}
            module={module.id}
            context={contextPlace.context}
            value={contextPlace.value}
            params={contextParams}
            address={address}
            data={data}
            header={
              (data.header !== null && data.header.kind !== 'loading') ||
              chosen?.value !== contextPlace.value
                ? data.header
                : { kind: 'ready', name: chosen.name, mark: chosen.mark, key: chosen.key }
            }
            open={open}
            onFold={onFold}
            onOpen={onOpen}
            go={go}
            onBack={back}
            switching={switching}
            onSwitching={setSwitching}
            onChoose={(option) => {
              setChosen({
                value: option.id,
                name: option.name,
                mark: option.mark,
                key: option.key,
              });
              // The same page of the other thing: the current page's own address, with the other thing's param.
              const current = contextPlace.context.sections
                .flatMap((section) => section.pages ?? [])
                .find((page) => page.id === currentPageOf(pagesOf(contextPlace.context), address));
              // In the drawer the other thing's level is seen first, then the drawer closes (left menu v1 §6). The open thing
              // chosen again changes no address, so nothing would use the wait and the next choice would inherit it.
              if (nav?.open === true && option.id !== routedValue) nav.closeLater.current = true;
              pageMotion.current = true;
              const to = addressOf(
                current?.route ?? contextPlace.context.route,
                { slug: workspace.slug, [contextPlace.context.param]: option.id },
                current?.search,
              );
              keepFocusOn(to);
              navigate(to);
            }}
          />
        )}
      </div>
    </nav>
  );
};

/** A context level: the back row, the header that switches, a divider, then its sections. */
const ContextLevel = ({
  ref,
  roving,
  module,
  context,
  value,
  params,
  address,
  data,
  open,
  onFold,
  onOpen,
  go,
  onBack,
  switching,
  onSwitching,
  onChoose,
  header,
}: Omit<LevelProps, 'level' | 'marked'> & {
  readonly header: NavHeader | null;
  readonly ref: React.Ref<HTMLDivElement>;
  readonly roving: ReturnType<typeof useRoving>;
  readonly context: NavContext;
  readonly value: string;
  readonly onBack: () => void;
  readonly switching: boolean;
  readonly onSwitching: (open: boolean) => void;
  readonly onChoose: (option: NavOption) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <div
      ref={ref}
      data-nav-level="context"
      onKeyDown={roving.onKeyDown}
      onFocus={roving.onFocus}
      className="absolute inset-0 flex flex-col"
    >
      <div className="shrink-0 px-2 pt-0-5 pb-2">
        <button
          type="button"
          data-rove="back"
          data-nav-arrive
          aria-label={t(context.backLabel)}
          onClick={onBack}
          className="flex h-7 w-full items-center gap-2-5 rounded-md pr-2 pl-2-5 text-left text-fine font-medium text-nav-ink-muted transition-colors duration-hover ease-standard hover:bg-nav-hover hover:text-nav-ink max-narrow:h-touch"
        >
          <NavGlyph name="chevron-left" />
          {t(context.back)}
        </button>
        <ContextHeader
          context={context}
          header={header}
          value={value}
          options={data.options}
          open={switching}
          onOpenChange={onSwitching}
          onChoose={onChoose}
          {...(data.prefetch === undefined ? {} : { onReach: data.prefetch })}
        />
      </div>
      <div data-nav-divider aria-hidden="true" className="h-hair shrink-0 bg-work-nav-border" />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pt-2-5 pb-4">
        {header?.kind === 'failed' ? null : (
          <Sections
            module={module}
            level={context}
            params={params}
            address={address}
            data={data}
            open={open}
            onFold={onFold}
            marked={null}
            onOpen={onOpen}
            go={go}
          />
        )}
      </div>
    </div>
  );
};
