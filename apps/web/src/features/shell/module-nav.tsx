/**
 * A module's sidebar, drawn from its declaration (left menu v1, D-376, D-379): the shell's one renderer for every module. The
 * module ships its declaration in the manifest and its data source in its own chunk; everything else is here, once — the
 * sections, the folds, one Tab stop with the arrows, the focus rule and the motion. Nothing here names a module.
 *
 * - **One level**: a row the module hands up (a project) links to its route and is the current place while the address is there,
 *   whatever the query (`isCurrentRow`); a page is current on its route (`currentPageOf`). Exactly one place is current.
 * - **Focus follows the person**: a page or a row chosen keeps focus on it on a wide window (`keepFocusFor`); in the drawer focus
 *   goes to the page as the drawer closes.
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
  isCurrentRow,
  NO_NAV_DATA,
  pagesOf,
  type NavAddress,
  type NavData,
  type NavPage,
  type NavRow,
  type NavRows,
  type NavSection,
  type NavSource,
} from '../../modules/navigation';
import type { CountKey } from '../../i18n/types';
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
import { arrive, freeze, navMotion, shiftY } from './nav-motion';
import { useNav } from './nav';
import { useRoving } from './roving';
import { useWorkspace } from './workspace';

type SidebarDeclaration = NonNullable<ModuleManifest['sidebar']>;

interface NavModule {
  readonly id: string;
  readonly sidebar: SidebarDeclaration;
  readonly rail: ModuleManifest['rail'];
}

/** The approved design's navigation row (spec §5): 32px, 13px words, a 16px glyph in the muted navigation ink. */
const rowClasses =
  'flex h-control w-full min-w-0 shrink-0 items-center gap-2 rounded-md pr-2 pl-2 text-left text-control text-nav-ink transition-colors duration-hover ease-standard hover:bg-nav-hover max-narrow:h-touch';
/** Where you are reads at a glance (polish v5.2): the navigation's selected fill (D-437), semibold words, the glyph in the accent. */
const hereClasses = 'bg-nav-selected font-semibold hover:bg-nav-selected [&>svg]:text-accent-text';
/** What the current place carries for the roving stop and for a screen reader, a page or a row alike. */
const HERE = { 'data-rove-current': '', 'aria-current': 'page' } as const;
/** A quarter turn back, written once: a folded section's chevron (the design's `rotate(-90deg)`). */
const TURNED = { rotate: '-90deg' } as const;
/** A section's heading; its left inset (the rows' glyph column) sits on the heading or, when it folds, on its button. */
const headClasses = 'flex h-7 items-center pr-1 text-fine-loose font-semibold text-nav-ink-muted';
/** The roving name a row the module handed up carries: `row:` and its id. */
const ROW_PREFIX = 'row:';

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
const addressOf = (route: string, params: Readonly<Record<string, string>>): string =>
  spell(route as RouteName, params);

interface Go {
  /** Opens an address as a link does: the browser keeps a click with a modifier. */
  readonly onClick: (event: React.MouseEvent<HTMLAnchorElement>, address: string) => void;
}

/** A page of the sidebar: a link with its glyph, marked while it is the current place, with its count where it has one. */
const PageRow = ({
  page,
  slug,
  current,
  count,
  go,
}: {
  readonly page: NavPage;
  readonly slug: string;
  readonly current: boolean;
  readonly count: number | undefined;
  readonly go: Go;
}): React.JSX.Element => {
  const { t } = useI18n();
  const address = addressOf(page.route, { slug });
  return (
    <a
      href={address}
      data-rove={`page:${page.id}`}
      {...(current ? HERE : {})}
      className={cn(rowClasses, current && hereClasses)}
      onClick={(event) => {
        go.onClick(event, address);
      }}
    >
      <NavGlyph name={page.glyph} className="text-nav-ink-muted" />
      <span className="min-w-0 truncate">{t(page.label)}</span>
      {count === undefined || count === 0 ? null : (
        <PageCount count={count} spoken={page.counterSpoken} />
      )}
    </a>
  );
};

/**
 * A page's count after its name, a small white badge 16 high in the menu's hairline (D-390), on the current row too. A count that changes lifts by a hair and settles (the
 * step's length; nothing under reduced motion), so a number that moved is seen to; one that says only a number to a screen reader
 * is said in its words where the page gives them ("My work, 12 open").
 */
const PageCount = ({
  count,
  spoken,
}: {
  readonly count: number;
  readonly spoken: CountKey | undefined;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const shown = useRef<HTMLSpanElement>(null);
  const was = useRef(count);
  useEffect(() => {
    if (was.current === count) return;
    was.current = count;
    const motion = navMotion();
    arrive(
      shown.current,
      { transform: shiftY(-motion.countLift) },
      { duration: motion.pageIn, easing: motion.enter, calm: 'still' },
    );
  }, [count]);
  return (
    <span className="ml-auto inline-flex h-count-s min-w-count-s items-center justify-center rounded-pill bg-work-nav-count px-1 text-pill-small text-nav-ink-muted tabular-nums">
      <span
        ref={shown}
        className="inline-block"
        {...(spoken === undefined ? {} : { 'aria-hidden': true })}
      >
        {format.number(count)}
      </span>
      {spoken === undefined ? null : <VisuallyHidden>{`, ${t(spoken, { count })}`}</VisuallyHidden>}
    </span>
  );
};

/** A row the module handed up: a link with its mark, marked while its address is open. */
const DataRow = ({
  row,
  slug,
  current,
  go,
}: {
  readonly row: NavRow;
  readonly slug: string;
  readonly current: boolean;
  readonly go: Go;
}): React.JSX.Element => {
  const address = addressOf(row.route, { slug, ...row.params });
  return (
    <li className="flex flex-col">
      <a
        href={address}
        data-rove={`${ROW_PREFIX}${row.id}`}
        {...(current ? HERE : {})}
        {...(row.title === undefined ? {} : { title: row.title })}
        className={cn(rowClasses, current && hereClasses)}
        onClick={(event) => {
          go.onClick(event, address);
        }}
      >
        <span className="inline-grid size-4 shrink-0 place-items-center">{row.mark}</span>
        <span className="min-w-0 truncate">{row.label}</span>
        {row.spoken === undefined ? null : <VisuallyHidden>{row.spoken}</VisuallyHidden>}
      </a>
    </li>
  );
};

const Waiting = (): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <LoadingStatus label={t('common.loading')} className="flex flex-col gap-2 px-3 py-2">
      <Skeleton />
      <Skeleton />
    </LoadingStatus>
  );
};

/** A rows section's body in its state: waiting, failed with Retry where it stands, empty in words, or its rows. */
const RowsBody = ({
  rows,
  slug,
  address,
  go,
}: {
  readonly rows: NavRows | undefined;
  readonly slug: string;
  readonly address: NavAddress;
  readonly go: Go;
}): React.JSX.Element => {
  const { t } = useI18n();
  if (rows === undefined || rows.kind === 'loading') return <Waiting />;
  if (rows.kind === 'failed') {
    return (
      <div role="alert" className="flex flex-col items-start gap-1 px-3 py-1">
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
    return <p className="px-3 py-1 text-fine text-nav-ink-muted">{rows.empty}</p>;
  }
  return (
    <>
      <ul className="flex flex-col">
        {rows.rows.map((row) => (
          <DataRow
            key={row.id}
            row={row}
            slug={slug}
            current={isCurrentRow(row, address)}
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
          className="press-icon inline-flex h-small items-center self-start rounded-md px-3 text-control font-medium text-nav-ink hover:bg-nav-hover disabled:text-nav-ink-muted"
        >
          {rows.more.label}
        </button>
      )}
    </>
  );
};

/** The declaration's sections in order: pages, a folded or open section of rows, each head with its action. */
const Sections = ({
  module,
  sections,
  slug,
  address,
  data,
  open,
  onFold,
  go,
}: {
  readonly module: string;
  readonly sections: readonly NavSection[];
  readonly slug: string;
  readonly address: NavAddress;
  readonly data: NavData;
  readonly open: ReadonlySet<string>;
  readonly onFold: (section: string, open: boolean, head: HTMLElement) => void;
  readonly go: Go;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const current = currentPageOf(pagesOf({ sections }), address);
  return (
    <>
      {sections.map((section, index) => {
        const folded = section.fold !== undefined && !open.has(section.id);
        const rows = section.rows === true ? data.rows[section.id] : undefined;
        const count = rows?.kind === 'ready' ? rows.count : undefined;
        const bodyId = `nav-${module}-${section.id}`;
        const action =
          section.action !== undefined && data.actions[section.id] === true ? section.action : null;
        const actionAddress = action === null ? '' : addressOf(action.route, { slug });
        return (
          <section
            key={section.id}
            data-nav-section
            {...(section.label === undefined ? {} : { 'aria-labelledby': `${bodyId}-label` })}
            className={cn(
              'flex shrink-0 flex-col',
              // A section's head a step apart from what is above it: a band of its own between sections, and a short one under
              // the workspace's band when it heads the column (Projects, whose places are the rail's, D-437): 8px with the list's
              // own 4px, which keep a row's focus ring whole.
              section.label !== undefined && (index > 0 ? 'mt-5' : 'mt-1'),
            )}
          >
            {section.label === undefined ? null : (
              <div className={cn(headClasses, 'mb-0-5', section.fold === undefined && 'pl-2')}>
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
                      className="flex h-7 w-full items-center gap-1 rounded-md pr-4 pl-2 text-left font-semibold hover:text-nav-ink max-narrow:h-touch"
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
                      slug={slug}
                      current={current === page.id}
                      count={page.counter === undefined ? undefined : data.counters[page.counter]}
                      go={go}
                    />
                  ))}
                  {section.rows === true ? (
                    <RowsBody rows={rows} slug={slug} address={address} go={go} />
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

/** How long a pointer rests on a row before what it opens is asked for ahead: a sweep across the list asks for nothing. */
const INTENT_MS = 100;

/** The path of an address, for `keepFocusFor`. */
const pathOf = (address: string): string => address.split('?')[0] ?? address;

/** The id of the row the module handed up that an event's target is in, if any. */
const rowOf = (target: EventTarget): string | undefined => {
  if (!(target instanceof Element)) return undefined;
  const rove = target.closest<HTMLElement>(`[data-rove^="${ROW_PREFIX}"]`)?.dataset['rove'];
  return rove?.slice(ROW_PREFIX.length);
};

export const ModuleNav = ({ module }: { readonly module: NavModule }): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { match, search, pathname, navigate } = useRoute();
  const nav = useNav();
  // On a wide window focus stays on the row chosen when the path changes; in the drawer it goes to the page as the drawer
  // closes, and a change of query alone moves no focus at all.
  const keepFocusOn = useCallback(
    (to: string): void => {
      if (nav?.narrow !== true && pathOf(to) !== pathname) keepFocusFor.current = pathOf(to);
    },
    [nav?.narrow, pathname],
  );
  const address = useMemo(
    (): NavAddress => ({
      route: match.name,
      params: 'params' in match ? match.params : {},
      search,
    }),
    [match, search],
  );
  const [data, setData] = useState<NavData>(NO_NAV_DATA);
  const [open, setFold] = useFolds(module, data);
  const Source = sourceOf(module);
  const roving = useRoving();
  const pageMotion = useRef(false);

  const go = useMemo(
    (): Go => ({
      onClick: (event, to): void => {
        if (handledByBrowser(event)) return;
        event.preventDefault();
        pageMotion.current = true;
        keepFocusOn(to);
        navigate(to);
      },
    }),
    [navigate, keepFocusOn],
  );

  const onFold = useCallback(
    (section: string, opening: boolean, head: HTMLElement): void => {
      const list = head.closest<HTMLElement>('[data-nav-list]');
      const ownSection = head.closest('[data-nav-section]');
      const below =
        list === null
          ? []
          : [...list.querySelectorAll<HTMLElement>('[data-nav-section]')].filter(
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

  // The page a sidebar choice opens rises in beside it.
  const placeKey = `${pathname}?${search}`;
  const lastPlace = useRef(placeKey);
  useLayoutEffect(() => {
    if (lastPlace.current === placeKey) return;
    lastPlace.current = placeKey;
    if (!pageMotion.current) return;
    pageMotion.current = false;
    pageArrives();
  }, [placeKey]);

  // The current place is in view (views-v1 V5): a project opened from elsewhere, or its row arriving with the list, is scrolled
  // to, as little as it takes.
  const rows = data.rows;
  useEffect(() => {
    roving.ref.current
      ?.querySelector<HTMLElement>('[data-rove-current]')
      ?.scrollIntoView({ block: 'nearest' });
  }, [pathname, rows, roving.ref]);

  // A row reached for: what its page reads is asked for ahead (`prefetch`). Focus is a choice of the row already; a pointer
  // only once it rests on the row, so a sweep across the list asks for nothing.
  const resting = useRef<{ readonly id: string; readonly timer: number } | null>(null);
  const prefetch = data.prefetch;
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

  return (
    <nav
      aria-label={t(module.rail.find((entry) => 'door' in entry)?.label ?? 'sidebar.label')}
      className="work-type work-surface relative flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      <Suspense fallback={null}>
        <Source open={open} onData={setData} />
      </Suspense>
      <div
        ref={roving.ref}
        data-nav-list
        onKeyDown={roving.onKeyDown}
        onFocus={(event) => {
          roving.onFocus(event);
          const id = rowOf(event.target);
          if (id !== undefined) prefetch?.(id);
        }}
        onPointerOver={(event) => {
          restOn(event.target);
        }}
        onPointerOut={(event) => {
          // Where the pointer went: another row, or off the rows (nothing to rest on).
          restOn(event.relatedTarget ?? document.body);
        }}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pt-1 pb-4"
      >
        <Sections
          module={module.id}
          sections={module.sidebar.levels.root.sections}
          slug={workspace.slug}
          address={address}
          data={data}
          open={open}
          onFold={onFold}
          go={go}
        />
      </div>
    </nav>
  );
};
