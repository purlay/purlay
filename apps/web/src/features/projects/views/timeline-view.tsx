/**
 * A project's Timeline (design 2026-12-12 `timeline-calendar-v1`, D-397, D-398): the List's rows down the left, each item on
 * the days it spans, the project's plan read at a glance. Derived in the browser from the snapshot, as every view is.
 *
 * - **Its controls** are its own line under the screen's toolbar: the zoom's four presets, Today, and on the right the No dates
 *   tray's switch with how many items wait there. A phone has Chart | List, Week | Month and Today.
 * - **Its zoom and its tray** are the person's, per view, on this device (`timeline-prefs.ts`).
 * - **The rows** are the List's tree, opened and closed as the List's (the same store), with what a search finds opened.
 * - **Read only in this stage** (D-398): a guest is told so; on a phone it is for reading, with a list beside the chart.
 *
 * **Dependencies** (D-403): the arrows between blockers and what they block are the grid's; the critical path is the toolbar's
 * Critical path switch, a line saying what it found under it. A phone draws no arrows: its list says which items start early.
 *
 * Not drawn yet: moving and making items on the grid (next).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildTree, type SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { useReducedMotion } from '../../../ui/reduced-motion';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { useSession } from '../../session/session';
import { usePhone } from '../../shell/narrow';
import { isContainer, useExpanded } from '../project-work';
import { SegmentTrack } from '../parts/segment-track';
import { TABLE_FRAME } from '../parts/table-frame';
import { WorkButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import { WorkState } from '../parts/work-states';
import { segmentLook } from '../parts/density-switch';
import type { ProjectViewProps } from './project-views';
import { inPlanOrder } from './tree-lines';
import { useRevealed } from './revealed';
import { useReschedule } from './calendar-moves';
import { useRefusalToasts } from './refusal-toasts';
import { TimelineGrid, type TimelineGridHandle } from './timeline-grid';
import { TimelineContextMenu } from './timeline-context-menu';
import { useItemContextMenu } from '../parts/item-context-menu';
import { useKeptPlace } from '../parts/kept-place';
import { useProjectLeftWords } from '../parts/left-words';
import {
  ZOOMS,
  dayNumber,
  rangeOf,
  rollupsOf,
  spansOf,
  timelineRows,
  undatedOf,
  weekStartOf,
  type ZoomId,
} from './timeline-model';
import { timelinePrefsKey, useTimelinePrefs } from './timeline-prefs';
import { useTimelinePlan } from './timeline-plan';
import { TimelineList, TimelineTray } from './timeline-tray';
import { timelineWords } from './timeline-words';
import { useItemLooks } from './item-looks';
import { useSortContext } from './sort-context';

/** A project this large opens with its branches closed, as the List does. */
const OPEN_AT_FIRST_UP_TO = 300;
/** The tray is open at first from this width of the window on; narrower, the grid keeps the room. */
const TRAY_FROM_WIDTH = 1200;
const NOTHING_CHOSEN: ReadonlySet<string> = new Set();

/** A phone offers the zooms a thumb can read. */
const PHONE_ZOOMS: readonly ZoomId[] = ['week', 'month'];
const TimelineBody = ({ work, view, actions, label }: ProjectViewProps): React.JSX.Element => {
  const { t, locale } = useI18n();
  const { user } = useSession();
  const phone = usePhone();
  // One context menu for the whole chart, opened for the row or bar asked (D-417).
  const menu = useItemContextMenu<string>();
  const reduced = useReducedMotion();
  const { project } = work;
  const words = useMemo(
    () => timelineWords(locale, t, dayNumber(work.today)),
    [locale, t, work.today],
  );
  const weekStart = useMemo(() => weekStartOf(locale), [locale]);
  const today = dayNumber(work.today);
  const collator = useMemo(() => new Intl.Collator(locale), [locale]);
  const sortContext = useSortContext(collator, project.statuses, work.members, work.fields);
  const container = useCallback((item: SnapshotItem) => isContainer(project, item), [project]);

  const tree = useMemo(
    () => inPlanOrder(buildTree(work.items, view.sort, sortContext), container),
    [work.items, view.sort, sortContext, container],
  );
  const stored = useExpanded(project.id, () =>
    work.items.length > OPEN_AT_FIRST_UP_TO
      ? []
      : tree.roots.filter((root) => tree.children.has(root.id)).map((root) => root.id),
  );
  const { expanded, toggle } = useRevealed(
    stored,
    tree,
    work.finding === true && work.allItems !== undefined && work.items !== work.allItems,
  );
  const rows = useMemo(() => timelineRows(tree, expanded), [tree, expanded]);
  // An item gone from under its open menu or a picker it opened: the focus to the row beside it (#1812). The chart chooses none.
  const drawnIds = useMemo(() => [rows.map((row) => row.item.id)], [rows]);
  const leftWords = useProjectLeftWords(work);
  useKeptPlace({
    drawn: drawnIds,
    chosen: NOTHING_CHOSEN,
    focusItem: (itemId) => {
      actions.focusItem.current?.(itemId);
    },
    say: (words) => {
      actions.say?.(words);
    },
    onGone: menu.dismiss,
    leftWords,
  });
  const rollups = useMemo(() => rollupsOf(tree), [tree]);
  const spans = useMemo(() => spansOf(work.items, container), [work.items, container]);
  const range = useMemo(
    () => rangeOf([...spans.values()], today, weekStart),
    [spans, today, weekStart],
  );
  const undated = useMemo(() => undatedOf(work.items, container), [work.items, container]);
  const itemCount = useMemo(
    () => work.items.reduce((count, item) => (container(item) ? count : count + 1), 0),
    [work.items, container],
  );

  const { statusOf, personOf, keyOf } = useItemLooks(work);

  const [showCritical, setShowCritical] = useState(false);
  const plan = useTimelinePlan({
    items: work.allItems ?? work.items,
    links: work.links,
    linkedItems: work.linkedItems,
    isContainer: container,
    keyOf,
    otherProject: t('projects.timeline.otherProject'),
    // A phone has neither the switch nor the arrows: a path kept from a wider window is not shown there.
    showCritical: showCritical && !phone,
  });
  const loop = plan.view.cycle;

  const [prefs, setPrefs] = useTimelinePrefs(
    timelinePrefsKey(user.id, project.id, view.id ?? 'timeline'),
  );
  const [wide] = useState(
    () => typeof window === 'undefined' || window.innerWidth >= TRAY_FROM_WIDTH,
  );
  // Open at first on a wide window while something waits there; an empty tray would only take the chart's room.
  const trayOpen = !phone && (prefs.tray ?? (wide && undated.length > 0));
  // A phone offers week and month: a kept day or quarter opens at a week there.
  const [zoom, setZoom] = useState<ZoomId>(() =>
    phone && !PHONE_ZOOMS.includes(prefs.zoom) ? 'week' : prefs.zoom,
  );
  const [shownAs, setShownAs] = useState<'chart' | 'list'>('chart');
  const [said, setSaid] = useState('');
  const grid = useRef<TimelineGridHandle>(null);
  const reschedule = useReschedule(work, actions);
  useRefusalToasts(work, actions);

  const onZoom = useCallback(
    (next: ZoomId) => {
      setZoom(next);
      if (next !== prefs.zoom) setPrefs({ zoom: next });
    },
    [prefs.zoom, setPrefs],
  );
  const trayToggle = useRef<HTMLButtonElement>(null);
  // Closed from inside, the tray takes its close button with it: the focus goes back to the switch that opens it.
  const closeTray = useCallback(() => {
    setPrefs({ tray: false });
    trayToggle.current?.focus();
  }, [setPrefs]);
  const open = useCallback(
    (itemId: string) => {
      actions.open(itemId);
    },
    [actions],
  );

  // The panel gives the focus back to the item's row, and J and K step through the rows in the order they are drawn.
  useEffect(() => {
    actions.focusItem.current = (itemId): void => {
      grid.current?.focusItem(itemId);
    };
    if (actions.stepItem !== undefined)
      actions.stepItem.current = (itemId, by): string | null => {
        const at = rows.findIndex((row) => row.item.id === itemId);
        if (at === -1) return null;
        return rows[at + by]?.item.id ?? null;
      };
    return (): void => {
      actions.focusItem.current = null;
      if (actions.stepItem !== undefined) actions.stepItem.current = null;
    };
  }, [actions, rows]);

  const dated = spans.size > 0;
  const zooms = phone ? ZOOMS.filter((each) => PHONE_ZOOMS.includes(each.id)) : ZOOMS;
  // A guest reads the plan; an archived project says it is archived in the screen's own head, so it adds nothing here.
  const guest = !work.rights.edit && project.archivedAt === null;
  const note = guest
    ? t('projects.timeline.guestNote')
    : phone
      ? t('projects.timeline.phoneNote')
      : null;

  // Under the toolbar: what the critical path found, or why there is none. A phone has neither the switch nor the arrows.
  const criticalLine = phone
    ? null
    : plan.view.cycle !== null
      ? t('projects.timeline.criticalLoop', { name: plan.names.get(plan.view.cycle) ?? '' })
      : showCritical
        ? plan.view.endsOn === null
          ? t('projects.timeline.criticalNone')
          : t('projects.timeline.criticalSummary', {
              count: plan.critical.size,
              date: words.day(plan.view.endsOn),
            })
        : null;

  return (
    <div
      // On a phone the screen's head leaves the view little height: the view scrolls as one, the chart a Board's height in it.
      className="flex min-h-0 flex-1 flex-col gap-3 max-phone:overflow-y-auto"
      data-timeline=""
    >
      <div className="flex flex-wrap items-center gap-2">
        {phone ? (
          <SegmentTrack chosen={shownAs} role="group" aria-label={t('projects.timeline.showAs')}>
            {(['chart', 'list'] as const).map((each) => (
              <button
                key={each}
                type="button"
                aria-pressed={shownAs === each}
                onClick={() => {
                  setShownAs(each);
                }}
                className={segmentLook(shownAs === each, 'control', 'touch')}
              >
                {t(`projects.timeline.${each}`)}
              </button>
            ))}
          </SegmentTrack>
        ) : null}
        {phone && shownAs === 'list' ? null : (
          <SegmentTrack chosen={zoom} role="group" aria-label={t('projects.timeline.zoom')}>
            {zooms.map((each) => (
              <button
                key={each.id}
                type="button"
                aria-pressed={zoom === each.id}
                onClick={() => {
                  setZoom(each.id);
                  setPrefs({ zoom: each.id });
                  grid.current?.zoomTo(each.id);
                }}
                className={segmentLook(zoom === each.id, 'control', 'touch')}
              >
                {t(`projects.timeline.zoom.${each.id}`)}
              </button>
            ))}
          </SegmentTrack>
        )}
        {phone && shownAs === 'list' ? null : (
          <WorkButton
            glyph="calendar"
            phone="touch"
            onClick={() => {
              grid.current?.showToday();
            }}
          >
            {t('projects.timeline.today')}
          </WorkButton>
        )}
        {phone ? null : (
          <WorkButton
            glyph="blocks"
            aria-pressed={showCritical && loop === null}
            // A loop leaves it unavailable, but reachable: the line under the toolbar says why, and the button points at it.
            aria-disabled={loop !== null}
            {...(loop === null ? {} : { 'aria-describedby': 'timeline-critical-note' })}
            onClick={() => {
              if (loop === null) setShowCritical((was) => !was);
            }}
            className="aria-pressed:border-button-edge-hover aria-pressed:bg-button-press aria-disabled:cursor-not-allowed aria-disabled:border-transparent aria-disabled:bg-disabled-bg aria-disabled:text-disabled-ink aria-disabled:shadow-none"
          >
            {t('projects.timeline.criticalPath')}
          </WorkButton>
        )}
        {phone ? null : (
          <WorkButton
            ref={trayToggle}
            glyph="tray"
            aria-pressed={trayOpen}
            {...(trayOpen ? { 'aria-controls': 'timeline-tray' } : {})}
            onClick={() => {
              setPrefs({ tray: !trayOpen });
            }}
            className="ml-auto aria-pressed:border-button-edge-hover aria-pressed:bg-button-press"
          >
            {t('projects.timeline.noDates')}
            <span className="font-normal text-ink-tertiary tabular-nums">
              {words.number(undated.length)}
            </span>
          </WorkButton>
        )}
      </div>
      {criticalLine === null ? null : (
        <p
          id="timeline-critical-note"
          className="m-0 flex items-center gap-2 rounded-2 border-hairline border-edge-container bg-table-surface px-3 py-2 text-row text-ink-secondary"
        >
          <WorkGlyph name={loop === null ? 'blocks' : 'alert'} size="sm" />
          {criticalLine}
        </p>
      )}
      {note === null ? null : (
        <p className="m-0 flex items-center gap-2 rounded-2 border-hairline border-pill-neutral-edge bg-pill-neutral-bg px-3 py-2 text-row text-pill-neutral-ink">
          <WorkGlyph name="lock" size="sm" />
          {note}
        </p>
      )}
      <div className="flex min-h-0 flex-1 gap-3">
        <div
          className={cn(
            'relative flex min-h-0 min-w-0 flex-1 flex-col max-phone:min-h-board-min max-phone:shrink-0',
            TABLE_FRAME,
          )}
        >
          {phone && shownAs === 'list' ? (
            <TimelineList
              label={t('projects.timeline.label', { name: label })}
              tree={tree}
              spans={spans}
              rollups={rollups}
              marks={plan.marks}
              today={today}
              words={words}
              isContainer={container}
              statusOf={statusOf}
              keyOf={keyOf}
              open={open}
            />
          ) : (
            <TimelineGrid
              ref={grid}
              rows={rows}
              spans={spans}
              rollups={rollups}
              plan={plan}
              range={range}
              today={today}
              weekStart={weekStart}
              phone={phone}
              reduced={reduced}
              zoom={zoom}
              onZoom={onZoom}
              words={words}
              label={t('projects.timeline.label', { name: label })}
              itemCount={itemCount}
              isContainer={container}
              statusOf={statusOf}
              personOf={personOf}
              keyOf={keyOf}
              open={open}
              fold={toggle}
              canMove={work.rights.edit}
              move={reschedule}
              say={setSaid}
              menu={menu}
            />
          )}
          {dated || rows.length === 0 ? null : (
            <div className="pointer-events-none absolute inset-x-0 top-12 bottom-0 grid place-items-center p-6">
              <div className="pointer-events-auto rounded-3 border-hairline border-edge-container bg-table-surface p-6 shadow-raised">
                <WorkState
                  glyph="timeline"
                  title={t('projects.timeline.emptyTitle')}
                  body={
                    work.rights.edit
                      ? t('projects.timeline.emptyBody')
                      : t('projects.timeline.emptyBodyRead')
                  }
                />
              </div>
            </div>
          )}
        </div>
        {trayOpen ? (
          <TimelineTray
            items={undated}
            words={words}
            statusOf={statusOf}
            keyOf={keyOf}
            open={open}
            onClose={closeTray}
          />
        ) : null}
      </div>
      <TimelineContextMenu menu={menu} work={work} view={view} actions={actions} me={user.id} />
      <VisuallyHidden>
        <span role="status">{said}</span>
      </VisuallyHidden>
    </div>
  );
};

/**
 * One Timeline per view: the standard tab and each saved Timeline keep their own zoom, tray and scroll, so moving between two
 * of them draws the other afresh rather than carrying the first's over (D-398).
 */
const TimelineView = (props: ProjectViewProps): React.JSX.Element => (
  <TimelineBody key={props.view.id ?? 'timeline'} {...props} />
);

export default TimelineView;
