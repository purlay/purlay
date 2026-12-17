/**
 * The views bar (plan G1.V, views spec §2, the owner 2026-12-04): one row of tabs above the tasks, in the manner of Asana's
 * project tabs — the standard views, a hairline, the project's shared views, then the person's own. The current tab carries a
 * chevron that opens its menu; what does not fit goes to "N more" (labels first, `view-fit.ts`); "+" adds a view; a view changed
 * and not saved shows a dot on its tab and Modified · Reset · Save view at the bar's end. On a phone the bar is a strip that
 * scrolls sideways.
 *
 * - **One Tab stop** (the shell's roving model): Tab enters on the current view, ← → Home End move between the tabs, the
 *   chevron, N more and +, without wrapping; Enter or Space opens a view (a link: ⌘-click opens a new tab); Shift F10, the
 *   ContextMenu key or a right-click open the focused view's menu; F2 renames a view the person may change.
 * - **The ring** sits on each control, offset 0, as on every standalone control (UX §7); the phone's strip, which clips while
 *   it scrolls, gives its controls 2px of room inside its edge.
 * - **Motion**: the selection line slides from where it is drawn now (transform and opacity only, Web Animations, so a new
 *   choice takes it up mid-way); under reduced motion it jumps. A tab dragged moves 1:1 with the pointer and the others make
 *   way; Escape puts it back.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ShippedViewKind } from './shipped-views';
import { lengthPx } from '@purlay/tokens';
import * as Popover from '@radix-ui/react-popover';
import * as RadixMenu from '@radix-ui/react-dropdown-menu';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { parseDuration } from '../../../ui/motion';
import { prefersReducedMotion } from '../../../ui/reduced-motion';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { Tooltip } from '../../../ui/tooltip';
import { freeze } from '../../shell/nav-motion';
import { ActionButton, saveLabels } from '../parts/action-button';
import { useActionCycle } from '../parts/action-cycle';
import { WorkButton, workButtonClasses } from '../parts/work-button';
import { WorkGlyph, type WorkGlyphName } from '../parts/work-glyph';
import { WorkMenu, WorkMenuContent, WorkMenuItem, WorkMenuLabel } from '../parts/work-menu';
import { fitBar, type BarFit, type BarMeasures } from './view-fit';
import { AddViewMenu } from './add-view-menu';

/** Which part of the bar a view sits in: its order is standard · shared · personal. */
export type BarPart = 'standard' | 'shared' | 'personal';

export interface BarTab {
  readonly id: string;
  readonly label: string;
  readonly glyph: WorkGlyphName;
  /** The address the tab opens: a link, so it opens in a new tab as a link does. */
  readonly href: string;
  readonly part: BarPart;
}

/** Whether the New view form was opened from "+" or from a changed view's Save as new view…. */
export type AddMode = 'add' | 'save';

/** How the saved views stand: none here (the items in no project), on their way, failed, or read. */
export type SavedState = 'none' | 'loading' | 'failed' | 'ready';

/** Modified · Reset · Save view, for the view on screen. */
export interface BarChanges {
  readonly onReset: () => void;
  /**
   * Save into the view; absent where the person may not change it (Save as new view… only). It settles once answered and
   * rejects on a failure, for Save view to show Saved or Try again.
   */
  readonly onSave?: () => Promise<void>;
  /** What follows a save once Saved has shown: the changes are put away, and the bar with them. */
  readonly afterSave?: () => void;
  /** Save as new view…; absent for a guest, who keeps no view of their own. */
  readonly onSaveAsNew?: () => void;
  /** The view keeps options this build cannot show, so it is saved only as a new view; Modified says why (D-431). */
  readonly newer?: boolean;
}

export interface ViewBarProps {
  readonly tabs: readonly BarTab[];
  readonly currentId: string;
  /** What is shown differs from the current view's own state. */
  readonly changes: BarChanges | null;
  readonly saved: SavedState;
  readonly onRetry: () => void;
  /** Opens a view: the screen moves its content and writes the address. */
  readonly onChoose: (id: string) => void;
  /** Asks for a view's chunk ahead, when its tab is pointed at or focused. */
  readonly onReach?: (id: string) => void;
  /** A view's menu, its items; `null` for the bar with no menu (saved views not here). */
  readonly menuOf: ((id: string) => React.ReactNode) | null;
  /** The New view form, given whether it opens from + View or from Save as new view…; `null` where no view may be added. */
  readonly newView: ((mode: AddMode) => React.ReactNode) | null;
  /** Makes a view of a built type at once, from + View's menu. */
  readonly onMake: (kind: ShippedViewKind) => void;
  /** The New view form, open from "+" or from Save as new view…, or closed. */
  readonly adding: AddMode | null;
  readonly onAdding: (mode: AddMode | null) => void;
  /** The once-only hint beside "+"; null when it is not to be shown. */
  readonly hint: { readonly onDismiss: () => void } | null;
  /** The view being renamed in its tab, and how a rename is taken or refused. */
  readonly rename: {
    readonly id: string | null;
    readonly may: (id: string) => boolean;
    readonly start: (id: string) => void;
    /** Answers why a name is refused, in words, or null when it is taken. */
    readonly problem: (id: string, name: string) => string | null;
    readonly finish: (id: string, name: string | null) => void;
  };
  /** A view dragged to a new place among its part: the part's ids in their new order. */
  readonly reorder: {
    readonly may: (part: BarPart) => boolean;
    readonly onReorder: (part: BarPart, ids: readonly string[]) => void;
  };
}

const ROVE = 'data-rove';
/** How near its end a scrolled strip counts as at its end, so a rounding pixel draws no fade. */
const EDGE_PX = 2;
/** How far the pointer moves before a press on a tab becomes a drag. */
const DRAG_FROM_PX = 4;
/**
 * Focuses a control of the bar, scrolled by the strip's padding (`view-strip`), which a focus's own scroll ignores: on a phone it
 * stops clear of the strip's faded edge.
 */
const focusInStrip = (control: HTMLElement | null | undefined): void => {
  control?.focus({ preventScroll: true });
  control?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
};

/** The longest a dropped tab waits for its new order to be drawn before its styles go anyway. */
const DROP_SETTLE_MS = 1000;
/** How a dragged tab is drawn: lifted over the others, raised, its corners all round. */
const DRAGGING = ['z-sticky', 'bg-table-surface', 'shadow-lift', 'rounded-md', 'cursor-grabbing'];

const isRove = (element: Element): element is HTMLElement =>
  element instanceof HTMLElement && element.hasAttribute(ROVE) && !element.closest('[hidden]');

/** The words of "N more" at their widest: the most views that could go there. */
const widestMoreCount = (tabs: readonly BarTab[]): number => Math.max(1, tabs.length - 1);

/** How far below the bar's line a view's menu opens. */
const MENU_STEP_PX = lengthPx['space-1'];

/** The part of a box a view's menu is placed from. */
interface Edge {
  readonly left: number;
  readonly bottom: number;
}

/** Where a view's menu opens, as Radix's offsets from the button that opens it. */
export interface TabMenuPlacement {
  readonly alignOffset: number;
  readonly sideOffset: number;
}

/**
 * A view's menu opens from its tab, as Asana's does and as a right-click on the tab opens it: its left edge under the tab's, a
 * step below the bar. Radix places it from the chevron, at the tab's far end and above the bar's line, so the offsets bring
 * it back; measured as it opens (D-388).
 */
export const tabMenuPlacement = (tab: Edge, trigger: Edge): TabMenuPlacement => ({
  alignOffset: tab.left - trigger.left,
  sideOffset: tab.bottom - trigger.bottom + MENU_STEP_PX,
});

const UNDER_TRIGGER: TabMenuPlacement = { alignOffset: 0, sideOffset: MENU_STEP_PX };

export const ViewBar = memo(function ViewBar({
  tabs,
  currentId,
  changes,
  saved,
  onRetry,
  onChoose,
  onReach,
  menuOf,
  newView,
  adding,
  onAdding,
  onMake,
  hint,
  rename,
  reorder,
}: ViewBarProps): React.JSX.Element {
  const { t } = useI18n();
  const bar = useRef<HTMLElement | null>(null);
  const measure = useRef<HTMLDivElement | null>(null);
  const strip = useRef<HTMLDivElement | null>(null);
  const line = useRef<HTMLSpanElement | null>(null);
  const addButton = useRef<HTMLButtonElement | null>(null);
  // The New view form has no trigger of its own (it opens from + View's menu or from Save as new view…): closed with the focus
  // left nowhere, the focus goes back to + View.
  const wasAdding = useRef(adding);
  useEffect(() => {
    const closed = wasAdding.current !== null && adding === null;
    wasAdding.current = adding;
    if (closed && (document.activeElement === null || document.activeElement === document.body))
      addButton.current?.focus({ preventScroll: true });
  }, [adding]);
  const [fit, setFit] = useState<BarFit>({ hidden: new Set(), compact: new Set(), tight: false });
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [placement, setPlacement] = useState<TabMenuPlacement>(UNDER_TRIGGER);
  const withMenu = menuOf !== null;
  const standard = useMemo(() => tabs.filter((tab) => tab.part === 'standard'), [tabs]);
  const savedTabs = useMemo(() => tabs.filter((tab) => tab.part !== 'standard'), [tabs]);
  const canAdd = newView !== null && saved === 'ready';
  const hidden = tabs.filter((tab) => fit.hidden.has(tab.id));
  const savedShown = savedTabs.some((tab) => !fit.hidden.has(tab.id));
  const moreCount = widestMoreCount(tabs);

  // Measured on every change of what the bar holds and of its width: never a fixed count.
  const refit = useCallback((): void => {
    const root = bar.current;
    const ruler = measure.current;
    if (root === null || ruler === null) return;
    // A phone's strip scrolls: nothing goes to "N more".
    if (window.matchMedia('(max-width: 719.98px)').matches) {
      setFit((was) =>
        was.hidden.size === 0 && was.compact.size === 0 && !was.tight
          ? was
          : { hidden: new Set(), compact: new Set(), tight: false },
      );
      return;
    }
    const width = (selector: string): number =>
      ruler.querySelector<HTMLElement>(selector)?.getBoundingClientRect().width ?? 0;
    const measures: BarMeasures = {
      width: root.clientWidth,
      gap: Number.parseFloat(getComputedStyle(root).columnGap) || 0,
      standard: standard.map((tab) => ({
        id: tab.id,
        full: width(`[data-full="${tab.id}"]`),
        compact: width(`[data-compact="${tab.id}"]`),
      })),
      saved: savedTabs.map((tab) => ({ id: tab.id, full: width(`[data-full="${tab.id}"]`) })),
      currentId,
      option: withMenu ? width('[data-measure="option"]') : 0,
      divider: width('[data-measure="divider"]'),
      more: width('[data-measure="more"]'),
      add: canAdd ? width('[data-measure="add"]') : 0,
      cluster:
        changes === null
          ? null
          : {
              full: width('[data-measure="cluster"]'),
              tight: width('[data-measure="cluster-tight"]'),
            },
    };
    const next = fitBar(measures);
    setFit((was) =>
      sameSet(was.hidden, next.hidden) &&
      sameSet(was.compact, next.compact) &&
      was.tight === next.tight
        ? was
        : next,
    );
  }, [standard, savedTabs, currentId, withMenu, canAdd, changes]);

  useLayoutEffect(() => {
    refit();
  }, [refit, tabs, t]);
  useEffect(() => {
    const root = bar.current;
    if (root === null || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => {
      refit();
    });
    watch.observe(root);
    return (): void => {
      watch.disconnect();
    };
  }, [refit]);

  // The selection line: under the current tab, sliding there from where it is drawn now.
  // A phone's strip: the current tab brought to its middle, and its edges faded while more waits that way.
  const edges = useCallback((): void => {
    const row = strip.current;
    if (row === null) return;
    const more = row.scrollWidth - row.clientWidth;
    row.toggleAttribute('data-more-start', more > 0 && row.scrollLeft > EDGE_PX);
    row.toggleAttribute('data-more-end', more > 0 && row.scrollLeft < more - EDGE_PX);
  }, []);
  useLayoutEffect(() => {
    const row = strip.current;
    if (row === null || row.scrollWidth <= row.clientWidth) {
      edges();
      return;
    }
    const tab = row.querySelector<HTMLElement>(`[data-tab="${CSS.escape(currentId)}"]`);
    if (tab !== null) row.scrollLeft = tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2;
    edges();
  }, [currentId, edges, tabs]);

  const placed = useRef(false);
  useLayoutEffect(() => {
    const root = bar.current;
    const mark = line.current;
    if (root === null || mark === null) return;
    const tab = root.querySelector<HTMLElement>(`[data-tab="${CSS.escape(currentId)}"]`);
    if (tab === null) {
      mark.style.opacity = '0';
      return;
    }
    const left = tab.getBoundingClientRect().left - root.getBoundingClientRect().left;
    const to = `translateX(${String(left)}px) scaleX(${String(tab.offsetWidth)})`;
    const slide = placed.current && !prefersReducedMotion() && typeof mark.animate === 'function';
    placed.current = true;
    if (!slide) {
      freeze([mark], false);
      mark.style.transform = to;
      mark.style.opacity = '1';
      return;
    }
    // From its presentation value: a choice made mid-slide starts from where the line is drawn.
    const from = getComputedStyle(mark).transform;
    freeze([mark], false);
    mark.style.transform = to;
    mark.style.opacity = '1';
    if (from === to || from === 'none') return;
    const css = getComputedStyle(document.documentElement);
    mark.animate([{ transform: from }, { transform: to }], {
      duration: parseDuration(css.getPropertyValue('--duration-view-line')),
      easing: css.getPropertyValue('--easing-standard').trim() || 'ease',
    });
  }, [currentId, fit, tabs]);

  // Roving: the focused item is the bar's one Tab stop while focus is inside; leaving puts it back on the current view.
  const rovers = (): HTMLElement[] =>
    bar.current === null ? [] : [...bar.current.querySelectorAll(`[${ROVE}]`)].filter(isRove);
  const settleStop = (focused: HTMLElement | null): void => {
    for (const each of rovers()) each.tabIndex = each === focused ? 0 : -1;
  };
  const onFocus = (event: React.FocusEvent<HTMLElement>): void => {
    if (isRove(event.target)) settleStop(event.target);
  };
  const onBlur = (event: React.FocusEvent<HTMLElement>): void => {
    if (bar.current?.contains(event.relatedTarget) === true) return;
    const home = bar.current?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(currentId)}"]`);
    settleStop(home ?? null);
  };

  /** Opens a view's menu, placed from its tab where its chevron opens it. */
  const openMenu = (id: string): void => {
    const tab = bar.current?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(id)}"]`);
    const chevron = bar.current?.querySelector<HTMLElement>(
      `[data-view-options="${CSS.escape(id)}"]`,
    );
    setPlacement(
      tab == null || chevron == null
        ? UNDER_TRIGGER
        : tabMenuPlacement(tab.getBoundingClientRect(), chevron.getBoundingClientRect()),
    );
    setMenuFor(id);
  };

  const focusTab = (id: string): void => {
    window.requestAnimationFrame(() => {
      focusInStrip(bar.current?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(id)}"]`));
    });
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>): void => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || target.tagName === 'INPUT') return;
    const tabId = target.dataset['tab'];
    if ((event.key === 'F10' && event.shiftKey) || event.key === 'ContextMenu') {
      if (tabId === undefined || !withMenu) return;
      event.preventDefault();
      openMenu(tabId);
      return;
    }
    // A held modifier makes the key the browser's (Alt+Left is Back, Ctrl+Home scrolls), as the shell's roving lists do.
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === 'F2' && tabId !== undefined && rename.may(tabId)) {
      event.preventDefault();
      rename.start(tabId);
      return;
    }
    if (event.key === ' ' && tabId !== undefined) {
      event.preventDefault();
      target.click();
      return;
    }
    const items = rovers();
    const at = items.indexOf(target);
    if (at === -1) return;
    const to =
      event.key === 'ArrowRight'
        ? Math.min(items.length - 1, at + 1)
        : event.key === 'ArrowLeft'
          ? Math.max(0, at - 1)
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? items.length - 1
              : null;
    if (to === null) return;
    event.preventDefault();
    focusInStrip(items[to]);
  };

  const drag = useTabDrag({ bar, reorder, tabs });

  const choose = (event: React.MouseEvent<HTMLAnchorElement>, id: string): void => {
    if (drag.swallowClick()) {
      event.preventDefault();
      return;
    }
    // A new tab or window is the browser's: the link opens there as any link does.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)
      return;
    event.preventDefault();
    if (id === currentId) return;
    onChoose(id);
    focusTab(id);
  };

  const tabLook = (tab: BarTab, compact: boolean): React.JSX.Element => (
    <>
      <WorkGlyph
        name={tab.glyph}
        size="md"
        className={tab.id === currentId ? 'text-accent-text' : 'text-ink-tertiary'}
      />
      {compact ? null : <span className="max-w-view-label truncate">{tab.label}</span>}
      {tab.part === 'shared' && !compact ? (
        <WorkGlyph name="people" size="sm" className="-ml-0-5 text-ink-tertiary" />
      ) : null}
      {tab.id === currentId && changes !== null ? (
        <span aria-hidden="true" className="size-2 shrink-0 rounded-pill bg-accent" />
      ) : null}
    </>
  );

  const spoken = (tab: BarTab): string =>
    [
      tab.label,
      tab.part === 'shared' ? t('projects.views.sharedSpoken') : null,
      tab.id === currentId && changes !== null ? t('projects.views.modified') : null,
    ]
      .filter((part) => part !== null)
      .join(', ');

  const renderTab = (tab: BarTab): React.JSX.Element => {
    const isCurrent = tab.id === currentId;
    const compact = fit.compact.has(tab.id) && !isCurrent;
    const renaming = rename.id === tab.id;
    const link = renaming ? (
      <span key={tab.id} data-tab={tab.id} className={cn(TAB, 'text-ink')}>
        <WorkGlyph name={tab.glyph} size="md" className="text-accent-text" />
        <RenameField
          tab={tab}
          problem={(name) => rename.problem(tab.id, name)}
          onDone={(name) => {
            rename.finish(tab.id, name);
            focusTab(tab.id);
          }}
        />
      </span>
    ) : (
      <a
        key={tab.id}
        href={tab.href}
        draggable={false}
        data-tab={tab.id}
        data-part={tab.part}
        {...{ [ROVE]: '' }}
        hidden={fit.hidden.has(tab.id) || undefined}
        aria-current={isCurrent ? 'page' : undefined}
        aria-label={spoken(tab)}
        tabIndex={isCurrent ? 0 : -1}
        onClick={(event) => {
          choose(event, tab.id);
        }}
        onPointerEnter={() => onReach?.(tab.id)}
        onFocus={() => onReach?.(tab.id)}
        onPointerDown={(event) => {
          drag.press(event, tab);
        }}
        onContextMenu={(event) => {
          if (!withMenu) return;
          event.preventDefault();
          openMenu(tab.id);
        }}
        className={cn(
          TAB,
          compact ? 'px-2' : 'px-3',
          // The first view's icon starts where the page's title does.
          !compact && tab.id === standard[0]?.id && FLUSH_FIRST,
          isCurrent ? 'text-ink' : 'text-ink-secondary hover:bg-table-hover hover:text-ink',
          isCurrent && withMenu && 'pr-0-5',
        )}
      >
        {tabLook(tab, compact)}
      </a>
    );
    const wrapped =
      compact && !renaming ? (
        <Tooltip key={tab.id} look="slip" side="bottom" content={tab.label}>
          {link}
        </Tooltip>
      ) : (
        link
      );
    if (!withMenu) return wrapped;
    if (isCurrent && !renaming) {
      return (
        <span key={tab.id} className="contents">
          {wrapped}
          <TabMenu
            open={menuFor === tab.id}
            onOpenChange={(open) => {
              if (open) openMenu(tab.id);
              else setMenuFor(null);
            }}
            placement={placement}
            label={t('projects.views.options', { name: tab.label })}
            trigger={
              <button
                type="button"
                {...{ [ROVE]: '' }}
                data-view-options={tab.id}
                tabIndex={-1}
                aria-label={t('projects.views.options', { name: tab.label })}
                className={OPTIONS}
              >
                <WorkGlyph name="chevron" size="sm" />
              </button>
            }
            tip={t('projects.views.optionsTip')}
          >
            {menuOf(tab.id)}
          </TabMenu>
        </span>
      );
    }
    if (menuFor !== tab.id) return wrapped;
    // Another view's menu, asked for from the keyboard or a right-click: drawn from its tab.
    return (
      <span key={tab.id} className="relative inline-flex shrink-0">
        {wrapped}
        <TabMenu
          open
          onOpenChange={(open) => {
            if (!open) setMenuFor(null);
          }}
          placement={UNDER_TRIGGER}
          label={t('projects.views.options', { name: tab.label })}
          // Where the menu is drawn from, and the name it takes (the menu is labelled by its trigger).
          trigger={
            <span
              aria-hidden="true"
              aria-label={t('projects.views.options', { name: tab.label })}
              className="absolute bottom-0 left-0 size-0"
            />
          }
          onClosed={() => {
            focusTab(tab.id);
          }}
        >
          {menuOf(tab.id)}
        </TabMenu>
      </span>
    );
  };

  const moreWords = (count: number): React.JSX.Element => (
    <>
      {t('projects.views.more', { count })}
      <WorkGlyph name="chevron" size="sm" className="text-ink-tertiary" />
    </>
  );

  const parts: readonly { readonly part: BarPart; readonly label: string }[] = [
    { part: 'standard', label: t('projects.views.partStandard') },
    { part: 'shared', label: t('projects.views.partShared') },
    { part: 'personal', label: t('projects.views.partPersonal') },
  ];

  return (
    <nav
      ref={bar}
      data-ring-on=""
      data-view-bar=""
      aria-label={t('projects.views.label')}
      aria-describedby={`${currentId}-bar-hint`}
      onFocus={onFocus}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
      className="relative mt-5 flex min-w-0 items-end gap-1 after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-hair after:bg-edge-container max-phone:-mx-4 max-phone:gap-0 max-phone:px-2"
    >
      <span id={`${currentId}-bar-hint`} hidden>
        {t('projects.views.hint')}
      </span>
      <div
        ref={strip}
        onScroll={edges}
        data-view-tabs=""
        className="flex min-w-0 items-end gap-0-5 max-phone:flex-1 max-phone:overflow-x-auto max-phone:view-strip max-phone:-mb-1 max-phone:px-0-5 max-phone:pt-0-5 max-phone:pb-1"
      >
        {standard.map(renderTab)}
        {savedTabs.length > 0 && savedShown ? (
          <span
            aria-hidden="true"
            className="mx-2 h-4 w-hair shrink-0 self-center bg-edge-strong"
          />
        ) : null}
        {savedTabs.map(renderTab)}
      </div>
      {hidden.length === 0 ? null : (
        <WorkMenu
          align="end"
          label={t('projects.views.label')}
          trigger={
            <button type="button" {...{ [ROVE]: '' }} tabIndex={-1} className={SMALL}>
              {moreWords(hidden.length)}
            </button>
          }
        >
          {parts.map(({ part, label }) => {
            const inPart = hidden.filter((tab) => tab.part === part);
            if (inPart.length === 0) return null;
            return (
              <div key={part}>
                <WorkMenuLabel>{label}</WorkMenuLabel>
                {inPart.map((tab) => (
                  <WorkMenuItem
                    key={tab.id}
                    glyph={tab.glyph}
                    onSelect={() => {
                      onChoose(tab.id);
                      focusTab(tab.id);
                    }}
                  >
                    {tab.label}
                  </WorkMenuItem>
                ))}
              </div>
            );
          })}
        </WorkMenu>
      )}
      {canAdd ? (
        <Popover.Root open={hint !== null && adding === null}>
          <Popover.Anchor asChild>
            {/* No margin of its own: the button's (SMALL's 4) sets it on the line as N more is. */}
            <span className="inline-flex shrink-0 self-end">
              <Popover.Root
                open={adding !== null}
                onOpenChange={(open) => {
                  if (!open) onAdding(null);
                }}
              >
                <Popover.Anchor asChild>
                  <span className="flex">
                    <AddViewMenu
                      ref={addButton}
                      rove={{ [ROVE]: '' }}
                      onPress={() => hint?.onDismiss()}
                      onMake={onMake}
                      onCustomize={() => {
                        onAdding('add');
                      }}
                      className={ADD}
                    />
                  </span>
                </Popover.Anchor>
                {adding === null ? null : newView(adding)}
              </Popover.Root>
            </span>
          </Popover.Anchor>
          {hint === null ? null : <FirstUseHint onDismiss={hint.onDismiss} />}
        </Popover.Root>
      ) : null}
      {saved === 'failed' ? (
        <p className="mb-2-25 ml-2 self-end whitespace-nowrap text-control font-normal text-ink-tertiary">
          {t('projects.views.loadError')}{' '}
          <button
            type="button"
            onClick={onRetry}
            className="font-medium text-accent-text hover:underline"
          >
            {t('common.retry')}
          </button>
        </p>
      ) : null}
      {changes === null ? null : (
        <ChangedCluster changes={changes} tight={fit.tight} className="ml-auto max-phone:hidden" />
      )}
      <span
        ref={line}
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-0 z-raised h-0-5 w-hair origin-top-left rounded-pill bg-accent opacity-0 view-line"
      />
      {/* What every part measures, drawn out of sight and out of reach: the fit reads it, nobody else. */}
      <div
        ref={measure}
        aria-hidden="true"
        inert
        className="pointer-events-none invisible absolute top-0 left-0 flex items-end gap-1 whitespace-nowrap"
      >
        {tabs.map((tab) => (
          <span key={tab.id} className="contents">
            <span
              data-full={tab.id}
              className={cn(
                TAB,
                'px-3',
                tab.id === standard[0]?.id && FLUSH_FIRST,
                tab.id === currentId && withMenu && 'pr-0-5',
              )}
            >
              {tabLook(tab, false)}
            </span>
            <span data-compact={tab.id} className={cn(TAB, 'px-2')}>
              {tabLook(tab, true)}
            </span>
          </span>
        ))}
        {/* All it adds to the strip in one width: the strip's gap before it, its box and its margin after (a margin is not in
            what a box measures). */}
        <span data-measure="option" className="inline-block box-content size-6 pr-1 pl-0-5" />
        <span data-measure="divider" className="mx-2 inline-block h-4 w-hair" />
        <span data-measure="more" className={SMALL}>
          {moreWords(moreCount)}
        </span>
        <span data-measure="add" className={ADD}>
          <WorkGlyph name="plus" size="md" />
          {t('projects.views.addWord')}
        </span>
        {changes === null ? null : (
          <>
            <ClusterRuler changes={changes} tight={false} />
            <ClusterRuler changes={changes} tight />
          </>
        )}
      </div>
    </nav>
  );
});

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean =>
  a.size === b.size && [...a].every((each) => b.has(each));

/** A tab: 36 tall (40 on a phone), its top corners round, 13px medium words, a 16px glyph. */
/** A desk's first view drops its left padding, so its icon starts at the page title's edge (a phone keeps its own inset). */
const FLUSH_FIRST = 'phone:pl-0';

const TAB =
  'relative inline-flex h-view-tab shrink-0 items-center gap-1 rounded-view-tab text-control whitespace-nowrap no-underline transition-colors duration-hover ease-standard select-none max-phone:h-10 touch-pan-x';
/**
 * The current view's chevron: 24 drawn, 4 after the tab's words and centred on them, its press area 32 (44 on a phone) round
 * it.
 */
const OPTIONS =
  'relative mr-1 inline-grid size-6 shrink-0 place-items-center self-center rounded-chip text-ink-tertiary press-icon hover:bg-button-hover hover:text-ink aria-expanded:bg-button-press aria-expanded:text-ink after:absolute after:top-1/2 after:left-1/2 after:size-control after:-translate-1/2 max-phone:z-raised max-phone:after:size-touch';
/** N more: 28 tall, 4 above the line. */
const SMALL =
  'mb-1 inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-control whitespace-nowrap text-ink-secondary transition-colors duration-hover ease-standard hover:bg-button-hover hover:text-ink aria-expanded:bg-button-press aria-expanded:text-ink';

/**
 * + View: its plus and its word, as tall as a tab (36; 40 on a phone, its press grown to 48 by its frame), so its words sit on
 * the tabs' line with no nudge. Whole, not over SMALL: `cn` does not merge a height or a margin.
 */
const ADD =
  'inline-flex h-view-tab shrink-0 items-center gap-1 rounded-md px-2 text-control whitespace-nowrap text-ink-secondary transition-colors duration-hover ease-standard hover:bg-button-hover hover:text-ink aria-expanded:bg-button-press aria-expanded:text-ink max-phone:relative max-phone:h-10 max-phone:after:absolute max-phone:after:-inset-1';

/** A view's menu, opened from its chevron or, for another view, from its tab; either way it opens under the tab. */
const TabMenu = ({
  open,
  onOpenChange,
  placement,
  label,
  trigger,
  tip,
  onClosed,
  children,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly placement: TabMenuPlacement;
  readonly label: string;
  readonly trigger: React.ReactElement;
  readonly tip?: string;
  readonly onClosed?: () => void;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <RadixMenu.Root open={open} onOpenChange={onOpenChange}>
    {tip === undefined ? (
      <RadixMenu.Trigger asChild>{trigger}</RadixMenu.Trigger>
    ) : (
      <Tooltip look="slip" side="bottom" content={tip}>
        <RadixMenu.Trigger asChild>{trigger}</RadixMenu.Trigger>
      </Tooltip>
    )}
    <RadixMenu.Portal>
      <WorkMenuContent
        label={label}
        alignOffset={placement.alignOffset}
        sideOffset={placement.sideOffset}
        onClose={() => {
          onOpenChange(false);
        }}
        {...(onClosed === undefined
          ? {}
          : {
              onCloseAutoFocus: (event: Event): void => {
                event.preventDefault();
                onClosed();
              },
            })}
      >
        {children}
      </WorkMenuContent>
    </RadixMenu.Portal>
  </RadixMenu.Root>
);

/** The label at the head of a view's menu that says whose it is, its glyph in the items' column. */
export const MenuOwner = ({
  words,
  glyph,
}: {
  readonly words: string;
  readonly glyph: WorkGlyphName;
}): React.JSX.Element => <WorkMenuLabel glyph={glyph}>{words}</WorkMenuLabel>;

/** Modified · Reset · Save view (a split button with Save as new view…), or tightened to the dot's word and Reset's icon. */
/** The cluster's widths for the fit, whole or tightened: the same words and button boxes, nothing that can be pressed. */
const ClusterRuler = ({
  changes,
  tight,
}: {
  readonly changes: BarChanges;
  readonly tight: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  const button = (
    tier: 'ghost' | 'secondary',
    extra: string,
    children: React.ReactNode,
  ): React.JSX.Element => (
    <span className={cn(workButtonClasses(tier, 'small'), extra)}>{children}</span>
  );
  return (
    <span data-measure={tight ? 'cluster-tight' : 'cluster'} className={CLUSTER}>
      {tight ? null : <span className={MODIFIED_WORD}>{t('projects.views.modified')}</span>}
      {button(
        'ghost',
        tight ? 'w-7 px-0' : '',
        <>
          <WorkGlyph name="reset" />
          {tight ? null : t('projects.views.reset')}
        </>,
      )}
      {changes.onSave === undefined ? (
        changes.onSaveAsNew === undefined ? null : (
          button('secondary', '', t('projects.views.saveAsNew'))
        )
      ) : (
        <span className="inline-flex">
          {button('secondary', 'rounded-r-none', t('projects.views.save'))}
          {changes.onSaveAsNew === undefined
            ? null
            : button(
                'secondary',
                '-ml-px rounded-l-none w-7 px-0',
                <WorkGlyph name="chevron" size="sm" />,
              )}
        </span>
      )}
    </span>
  );
};

const CLUSTER = 'mb-1 ml-2 inline-flex shrink-0 items-center gap-1 self-end';
const MODIFIED_WORD = 'mr-1 text-control font-normal whitespace-nowrap text-ink-secondary';

/** Save view, as Create view is: it works, shows Saved while the bar holds, and the bar goes after (`afterDone`). */
const SaveViewButton = ({
  work,
  afterDone,
}: {
  readonly work: () => Promise<void>;
  readonly afterDone: (() => void) | undefined;
}): React.JSX.Element => {
  const { t } = useI18n();
  const cycle = useActionCycle();
  return (
    <ActionButton
      cycle={cycle}
      work={work}
      {...(afterDone === undefined ? {} : { afterDone })}
      labels={saveLabels(t)}
      tier="secondary"
      height="small"
      toastSaysDone
      className="rounded-r-none max-phone:h-10 focus-visible:z-raised"
    >
      {t('projects.views.save')}
    </ActionButton>
  );
};

export const ChangedCluster = ({
  changes,
  tight,
  className,
}: {
  readonly changes: BarChanges;
  readonly tight: boolean;
  readonly className?: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  const words = !tight;
  const reset = (
    <WorkButton
      tier="ghost"
      height="small"
      glyph="reset"
      onClick={changes.onReset}
      {...(words ? {} : { 'aria-label': t('projects.views.reset') })}
      className={cn('max-phone:h-10', !words && 'w-7 px-0')}
    >
      {words ? t('projects.views.reset') : null}
    </WorkButton>
  );
  return (
    <div className={cn(CLUSTER, className)}>
      {words ? (
        <Tooltip
          look="slip"
          side="bottom"
          content={t(
            changes.newer === true ? 'projects.views.newerTip' : 'projects.views.modifiedTip',
          )}
        >
          <span tabIndex={0} className={MODIFIED_WORD}>
            {t('projects.views.modified')}
          </span>
        </Tooltip>
      ) : null}
      {words ? (
        reset
      ) : (
        <Tooltip look="slip" side="bottom" content={t('projects.views.reset')}>
          {reset}
        </Tooltip>
      )}
      {changes.onSave === undefined ? (
        changes.onSaveAsNew === undefined ? null : (
          <WorkButton height="small" onClick={changes.onSaveAsNew} className="max-phone:h-10">
            {t('projects.views.saveAsNew')}
          </WorkButton>
        )
      ) : (
        <span className="inline-flex">
          <SaveViewButton work={changes.onSave} afterDone={changes.afterSave} />
          {changes.onSaveAsNew === undefined ? null : (
            <WorkMenu
              align="end"
              label={t('projects.views.save')}
              trigger={
                <WorkButton
                  height="small"
                  aria-label={t('projects.views.saveMore')}
                  className="-ml-hair rounded-l-none w-7 px-0 max-phone:w-10 max-phone:h-10 focus-visible:z-raised"
                >
                  <WorkGlyph name="chevron" size="sm" className="text-ink-secondary" />
                </WorkButton>
              }
            >
              <WorkMenuItem glyph="plus" onSelect={changes.onSaveAsNew}>
                {t('projects.views.saveAsNew')}
              </WorkMenuItem>
            </WorkMenu>
          )}
        </span>
      )}
    </div>
  );
};

/**
 * The rename field in a tab: Enter keeps the name; an empty or taken name keeps it open, marked invalid and said; leaving it
 * then keeps the old name and says so; Escape puts the old name back.
 */
const RenameField = ({
  tab,
  problem,
  onDone,
}: {
  readonly tab: BarTab;
  readonly problem: (name: string) => string | null;
  readonly onDone: (name: string | null) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const [name, setName] = useState(tab.label);
  const [refusal, setRefusal] = useState<string | null>(null);
  const field = useRef<HTMLInputElement | null>(null);
  const done = useRef(false);
  useLayoutEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  const finish = (value: string | null): void => {
    if (done.current) return;
    done.current = true;
    onDone(value);
  };
  return (
    <>
      <input
        ref={field}
        value={name}
        maxLength={60}
        aria-label={t('projects.views.rename')}
        aria-invalid={refusal === null ? undefined : true}
        aria-describedby={refusal === null ? undefined : `${tab.id}-rename-why`}
        onChange={(event) => {
          setName(event.target.value);
          setRefusal(null);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            finish(null);
            return;
          }
          if (event.key !== 'Enter') return;
          event.preventDefault();
          const why = problem(name);
          if (why !== null) {
            setRefusal(why);
            return;
          }
          finish(name.trim() === tab.label ? null : name.trim());
        }}
        onBlur={() => {
          finish(problem(name) === null && name.trim() !== tab.label ? name.trim() : null);
        }}
        className={cn(
          'h-6 w-view-rename rounded-chip border-hairline bg-table-surface px-2 text-control text-ink outline-none',
          refusal === null
            ? 'border-accent shadow-field-focus'
            : 'border-pill-red-dot shadow-title-error-inset',
        )}
      />
      <VisuallyHidden id={`${tab.id}-rename-why`} role="status">
        {refusal ?? ''}
      </VisuallyHidden>
    </>
  );
};

/** The first-use hint beside "+" (once): what a view of one's own is, and Got it. */
const FirstUseHint = ({ onDismiss }: { readonly onDismiss: () => void }): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <Popover.Portal>
      <Popover.Content
        // A note beside "+", not a dialog: it takes no focus and asks nothing.
        role="note"
        aria-label={t('projects.views.hintTitle')}
        side="bottom"
        align="end"
        sideOffset={8}
        collisionPadding={16}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
        }}
        // It may open over a menu that stays open (Fields): as the top layer it takes Escape first, so Escape is its Got it,
        // and the next Escape closes the menu, never a key that does nothing.
        onEscapeKeyDown={onDismiss}
        className="work-type work-inverse work-surface z-popover w-view-hint rounded-popover bg-toast-bg px-4 py-3-5 text-control font-normal text-toast-ink shadow-float"
      >
        <p className="mb-0-5 font-semibold">{t('projects.views.hintTitle')}</p>
        <p className="text-toast-ink-muted">{t('projects.views.hintBody')}</p>
        <div className="mt-3 flex justify-end">
          <button
            type="button"
            onClick={onDismiss}
            className="rounded-md px-2 py-1 font-semibold text-toast-action"
          >
            {t('projects.views.gotIt')}
          </button>
        </div>
      </Popover.Content>
    </Popover.Portal>
  );
};

interface Drag {
  readonly press: (event: React.PointerEvent<HTMLAnchorElement>, tab: BarTab) => void;
  /** Whether the click that ends a drag is to be swallowed: a drop never opens the view. */
  readonly swallowClick: () => boolean;
}

/**
 * A tab dragged within its part: 1:1 with the pointer, the others making way on `transform`, Escape putting it back. The drop
 * hands the part's ids in their new order up; nothing is written until it does. The tabs keep where the drop left them until
 * the bar draws that order (before the frame is painted), so the dropped tab never shows at its old place in between.
 */
const useTabDrag = ({
  bar,
  reorder,
  tabs,
}: {
  readonly bar: React.RefObject<HTMLElement | null>;
  readonly reorder: ViewBarProps['reorder'];
  readonly tabs: readonly BarTab[];
}): Drag => {
  const swallow = useRef(false);
  const latest = useRef({ reorder, tabs });
  latest.current = { reorder, tabs };
  /** Puts the dragged tabs' styles away once a drop's order is drawn. */
  const settle = useRef<(() => void) | null>(null);
  const order = tabs.map((each) => each.id).join(' ');
  useLayoutEffect(() => {
    settle.current?.();
  }, [order]);
  return useMemo((): Drag => {
    const press = (event: React.PointerEvent<HTMLAnchorElement>, tab: BarTab): void => {
      if (event.button !== 0 || tab.part === 'standard' || !latest.current.reorder.may(tab.part))
        return;
      const root = bar.current;
      if (root === null) return;
      const element = event.currentTarget;
      const startX = event.clientX;
      const pointer = event.pointerId;
      const siblings = [...root.querySelectorAll<HTMLElement>(`[data-part="${tab.part}"]`)].filter(
        (each) => !each.hidden,
      );
      const from = siblings.indexOf(element);
      const boxes = siblings.map((each) => each.getBoundingClientRect());
      const width = element.getBoundingClientRect().width;
      let dragging = false;
      let to = from;
      const still = prefersReducedMotion();
      const clear = (): void => {
        for (const each of siblings) {
          each.style.transform = '';
          each.style.transition = '';
          each.classList.remove(...DRAGGING);
        }
      };
      const move = (moved: PointerEvent): void => {
        if (moved.pointerId !== pointer) return;
        const dx = moved.clientX - startX;
        if (!dragging && Math.abs(dx) < DRAG_FROM_PX) return;
        if (!dragging) {
          dragging = true;
          element.setPointerCapture(pointer);
          element.classList.add(...DRAGGING);
        }
        element.style.transform = `translateX(${String(dx)}px)`;
        const centre = (boxes[from]?.left ?? 0) + dx + width / 2;
        to = boxes.findIndex((box) => centre < box.left + box.width / 2);
        if (to === -1) to = boxes.length - 1;
        else if (to > from) to -= 1;
        siblings.forEach((each, index) => {
          if (index === from) return;
          const shift =
            from < to && index > from && index <= to
              ? -width
              : from > to && index >= to && index < from
                ? width
                : 0;
          each.style.transition = still
            ? ''
            : 'transform var(--duration-view-in) var(--easing-standard)';
          each.style.transform = shift === 0 ? '' : `translateX(${String(shift)}px)`;
        });
      };
      const end = (cancelled: boolean): void => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', cancel);
        window.removeEventListener('keydown', escape, true);
        if (!dragging) {
          clear();
          return;
        }
        swallow.current = true;
        window.setTimeout(() => {
          swallow.current = false;
        }, 0);
        // The place is the view dropped on, by its id: views of the part in N more keep their places around it.
        const target = siblings[to]?.dataset['tab'];
        if (cancelled || to === from || target === undefined) {
          clear();
          return;
        }
        const next = latest.current.tabs
          .filter((each) => each.part === tab.part && each.id !== tab.id)
          .map((each) => each.id);
        next.splice(next.indexOf(target) + (to > from ? 1 : 0), 0, tab.id);
        // Should the order never be drawn (the bar gone, the write refused before it shows), the tabs still settle.
        const fallback = window.setTimeout(() => settle.current?.(), DROP_SETTLE_MS);
        settle.current = (): void => {
          settle.current = null;
          window.clearTimeout(fallback);
          clear();
        };
        latest.current.reorder.onReorder(tab.part, next);
      };
      const up = (released: PointerEvent): void => {
        if (released.pointerId === pointer) end(false);
      };
      const cancel = (): void => {
        end(true);
      };
      // Escape puts the tabs back at once, but the drag lasts until the pointer is let go: the click that release makes is
      // still the drag's to swallow, however long after Escape it comes.
      const escape = (key: KeyboardEvent): void => {
        if (key.key !== 'Escape' || !dragging) return;
        key.preventDefault();
        key.stopPropagation();
        window.removeEventListener('pointermove', move);
        window.removeEventListener('keydown', escape, true);
        to = from;
        clear();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', cancel);
      window.addEventListener('keydown', escape, true);
    };
    return { press, swallowClick: () => swallow.current };
  }, [bar]);
};
