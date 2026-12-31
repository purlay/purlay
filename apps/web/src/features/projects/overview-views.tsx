/**
 * The Overview's views and the tabs that choose between them, in the head's row of actions: Dashboard, Table and Items (the
 * items of every project, #2386). The view shown is in the address (`view=`), and the person's own choice of tab is remembered
 * on this device.
 */
import { lengthPx } from '@purlay/tokens';
import { useI18n } from '../../i18n/i18n-provider';
import { cn } from '../../ui/cn';
import { Tooltip } from '../../ui/tooltip';
import { useNarrowerThan } from '../../ui/use-narrower-than';
import { ITEMS_PARAMS } from './all-items/view-model';
import { readStored } from './dashboard/stored';
import { LEAD_PARAM, OVERDUE_PARAM, TYPE_PARAM } from './overview-filter';
import { segmentLook } from './parts/density-switch';
import { preloadable } from './parts/preloadable';
import { SegmentTrack } from './parts/segment-track';
import { WorkGlyph, type WorkGlyphName } from './parts/work-glyph';
import { ITEM_PARAM } from './use-opened-item';
import { PROJECT_PARAM } from '../../router/project-addresses';

// Their own chunks: only the Overview asks for them. Preloadable (D-369): a view not shown is fetched as the person comes
// near its tab (the Table's once the page is idle too) and then drawn directly, so the switch never waits on a chunk.
export const tableView = preloadable(() => import('./overview-table'));
export const dashboardView = preloadable(() => import('./dashboard/overview-dashboard'));
export const itemsView = preloadable(() => import('./all-items/all-items-view'));

const VIEWS = ['dashboard', 'table', 'items'] as const;
export type OverviewView = (typeof VIEWS)[number];

const VIEW_PARAM = 'view';
export const VIEW_KEY = 'purlay.projects.overview.view';

const isView = (named: string | null): named is OverviewView =>
  VIEWS.some((view) => view === named);

/** The view the address names, else the one the person chose last on this device, else the dashboard. */
export const viewIn = (search: string): OverviewView => {
  const named = new URLSearchParams(search).get(VIEW_PARAM);
  if (isView(named)) return named;
  const stored = readStored<OverviewView>(VIEW_KEY, 'dashboard');
  // An address that opens one project (the find's) is the projects' own to answer, not the items' list.
  if (stored === 'items' && new URLSearchParams(search).has(PROJECT_PARAM)) return 'dashboard';
  return isView(stored) ? stored : 'dashboard';
};

/**
 * The address as one view is left for another: the items' list and the table each write an order of their own, so neither is
 * handed the other's parameters.
 */
export const paramsFor = (search: string, next: OverviewView): URLSearchParams => {
  const params = new URLSearchParams(search);
  if (next === 'items' || viewIn(search) === 'items') {
    for (const name of [...ITEMS_PARAMS, ITEM_PARAM]) params.delete(name);
  }
  if (next === 'items') {
    for (const name of [LEAD_PARAM, TYPE_PARAM, OVERDUE_PARAM, PROJECT_PARAM]) {
      params.delete(name);
    }
  }
  params.set(VIEW_PARAM, next);
  return params;
};

const TAB = {
  dashboard: {
    glyph: 'overview',
    words: 'projects.dashboard.head.dashboard',
    chunk: dashboardView,
  },
  table: { glyph: 'list', words: 'projects.dashboard.head.table', chunk: tableView },
  items: { glyph: 'task', words: 'projects.allItems.tab', chunk: itemsView },
} as const satisfies Record<
  OverviewView,
  { readonly glyph: WorkGlyphName; readonly [key: string]: unknown }
>;

/** Narrower than a finger's width a tab is its glyph: the stylesheet folds it (`work-dash-head`). */
const GLYPH_ALONE_UNDER_PX = lengthPx['size-touch'];

/** The arrow keys go round the tabs, as a tab list's do. */
const beside = (view: OverviewView, by: 1 | -1): OverviewView =>
  VIEWS[(VIEWS.indexOf(view) + by + VIEWS.length) % VIEWS.length] ?? view;

/** A view's tab: in a narrow head its glyph alone, which then names itself in a tooltip, as Export does. */
const OverviewTab = ({
  each,
  selected,
  onChoose,
  onArrow,
}: {
  readonly each: OverviewView;
  readonly selected: boolean;
  readonly onChoose: (view: OverviewView) => void;
  readonly onArrow: (view: OverviewView) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { ref, narrower } = useNarrowerThan(GLYPH_ALONE_UNDER_PX);
  const { glyph, words, chunk } = TAB[each];
  // The view's chunk is asked for as the pointer or the keyboard comes near, so the switch is instant.
  const near = (): void => {
    void chunk.preload();
  };
  // Always inside it, and muted while the words are drawn: a tab wrapped only when folded would be drawn anew, its focus lost.
  return (
    <Tooltip look="slip" side="bottom" content={t(words)} muted={!narrower}>
      <button
        ref={ref}
        id={`overview-view-${each}`}
        data-view-tab={each}
        type="button"
        role="tab"
        // The Weekly review is on top of a view, and goes back to it: that view's tab stays the selected one.
        aria-selected={selected}
        tabIndex={selected ? 0 : -1}
        onPointerEnter={near}
        onFocus={near}
        onClick={() => {
          onChoose(each);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          onArrow(beside(each, event.key === 'ArrowRight' ? 1 : -1));
        }}
        // A phone draws the tab 40 × 28 (spec v1.7 decision 2): its press reaches 44 high, into the head's own room.
        className={cn(segmentLook(selected, 'control'), 'max-phone:after:-inset-y-2')}
      >
        <WorkGlyph name={glyph} size="sm" />
        {/* On a phone the tab is its glyph alone (spec v1.7 decision 2): its name stays its accessible name. */}
        <span data-d="vl">{t(words)}</span>
      </button>
    </Tooltip>
  );
};

export const OverviewTabs = ({
  view,
  onChoose,
  onArrow,
}: {
  readonly view: OverviewView;
  readonly onChoose: (view: OverviewView) => void;
  readonly onArrow: (view: OverviewView) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <SegmentTrack chosen={view} role="tablist" aria-label={t('projects.dashboard.head.views')}>
      {VIEWS.map((each) => (
        <OverviewTab
          key={each}
          each={each}
          selected={view === each}
          onChoose={onChoose}
          onArrow={onArrow}
        />
      ))}
    </SegmentTrack>
  );
};
