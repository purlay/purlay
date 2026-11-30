/**
 * A project's List (design §6.17, §6.25; D-366): its items as a tree — stages, their tasks, their sub-tasks, indented, each
 * parent opened and closed, which ones kept per project on this device — or grouped across levels by status, assignee or
 * stage; sorted by due, start, creation, title or what is left. Derived in the browser from the snapshot, drawn in windows, so
 * 5 000 items scroll as 50 do.
 *
 * - **The keyboard walks the tree** (`UX.md` §7, the tree pattern): ↑ ↓ move between visible rows, → opens a parent or goes
 *   to its first child, ← closes it or goes to its parent, Enter opens the item in the panel.
 * - **Rows that change place move** (FLIP, `ui/flip.ts`): re-sorted, regrouped, a branch opened or closed, a status changed
 *   under a grouping, only the rows in the window, on `transform`; under reduced motion they jump.
 * - **A collapsed parent says what it hides**: its open overdue items below, in words.
 */
import { useLayoutEffect, useMemo, useRef } from 'react';
import {
  buildTree,
  flattenTree,
  groupItems,
  type ItemTree,
  type SnapshotItem,
  type TreeRow,
} from '@purlay/types';
import { Icon } from '../../../components/icon';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { captureBoxes, layoutMotion, playFlip, type Boxes } from '../../../ui/flip';
import { movementClass } from '../../../ui/motion';
import { useReducedMotion } from '../../../ui/reduced-motion';
import { WindowedRows, type WindowedRowsHandle } from '../../../ui/windowed-rows';
import { useNarrow } from '../../shell/narrow';
import { shortDay } from '../health-words';
import { isContainer, useExpanded } from '../project-work';
import type { ProjectViewProps, ProjectWork } from './project-views';
import { Assignee, StatusMenu, glyphOf, useRowHeight } from './row-parts';

/** At most this many items, a project never opened here starts with its top level open. */
const OPEN_AT_FIRST_UP_TO = 300;

/** A line of the list: a group's heading, or an item at its level. */
type Line =
  | { readonly kind: 'group'; readonly key: string; readonly title: string; readonly count: number }
  | ({ readonly kind: 'item' } & TreeRow);

/** A day as the row shows it, and whether it is past for an open item. */
const dueOf = (
  locale: ReturnType<typeof useI18n>['locale'],
  item: SnapshotItem,
  today: string,
): { readonly words: string; readonly late: boolean } | null =>
  item.dueOn === null
    ? null
    : {
        words: shortDay(locale, item.dueOn),
        late: item.state === 'open' && item.dueOn < today,
      };

/** The rows the tree or the groups show, in order. */
const linesOf = (
  work: ProjectWork,
  tree: ItemTree,
  expanded: ReadonlySet<string>,
  compare: (a: string, b: string) => number,
  words: { readonly nobody: string; readonly noStage: string },
): Line[] => {
  if (work.grouping === null)
    return flattenTree(tree, expanded, work.today).map((row) => ({ kind: 'item', ...row }));
  const grouping = work.grouping;
  const order =
    grouping === 'status'
      ? work.project.statuses.map((status) => status.id)
      : grouping === 'assignee'
        ? work.members.map((member) => member.user.id)
        : tree.roots.map((root) => root.id);
  const groups = groupItems(work.items, grouping, {
    sort: work.sort,
    compareTitles: compare,
    order,
    isStage: (item) => isContainer(work.project, item),
  });
  const titleOf = (key: string | null): string => {
    if (grouping === 'status')
      return work.project.statuses.find((status) => status.id === key)?.name ?? '';
    if (grouping === 'assignee')
      return key === null
        ? words.nobody
        : (work.members.find((member) => member.user.id === key)?.user.displayName ?? words.nobody);
    return key === null ? words.noStage : (tree.byId.get(key)?.title ?? words.noStage);
  };
  return groups.flatMap((group): Line[] => [
    {
      kind: 'group',
      key: `group:${group.key ?? 'none'}`,
      title: titleOf(group.key),
      count: group.items.length,
    },
    ...group.items.map((item): Line => ({
      kind: 'item',
      item,
      level: 2,
      hasChildren: false,
      expanded: false,
      overdueBelow: 0,
    })),
  ]);
};

const TreeView = ({ work, label }: ProjectViewProps): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const narrow = useNarrow();
  const reduced = useReducedMotion();
  const rowHeight = useRowHeight('--size-row', '--size-touch');
  const collator = useMemo(() => new Intl.Collator(locale), [locale]);
  const tree = useMemo(
    () => buildTree(work.items, work.sort, collator.compare),
    [work.items, work.sort, collator],
  );
  const { expanded, toggle } = useExpanded(work.project.id, () =>
    work.items.length > OPEN_AT_FIRST_UP_TO
      ? []
      : tree.roots.filter((root) => tree.children.has(root.id)).map((root) => root.id),
  );
  const lines = useMemo(
    () =>
      linesOf(work, tree, expanded, collator.compare, {
        nobody: t('projects.items.nobody'),
        noStage: t('projects.work.group.noStage'),
      }),
    [work, tree, expanded, collator, t],
  );

  // The rows' inner boxes, by item, for FLIP: measured before a change that moves them, played after it is drawn.
  const inner = useRef(new Map<string, HTMLElement>());
  const pending = useRef<Boxes | null>(null);
  const measure = (): void => {
    pending.current = captureBoxes(inner.current.values());
  };
  useLayoutEffect(() => {
    const first = pending.current;
    if (first === null) return;
    pending.current = null;
    const still = new Map([...first].filter(([element]) => element.isConnected));
    playFlip(still, layoutMotion(reduced));
  });
  // A sort or a grouping chosen in the bar re-orders the rows: measured as the address changes, before they are drawn again.
  const shownAs = `${work.grouping ?? ''}:${work.sort}`;
  const lastShownAs = useRef(shownAs);
  if (lastShownAs.current !== shownAs) {
    lastShownAs.current = shownAs;
    if (pending.current === null) measure();
  }

  const handle = useRef<WindowedRowsHandle>(null);
  const indexOf = useRef(new Map<string, number>());
  indexOf.current = new Map(
    lines.flatMap((line, at) => (line.kind === 'item' ? [[line.item.id, at] as const] : [])),
  );
  work.focusItem.current = (itemId) => {
    const at = indexOf.current.get(itemId);
    if (at !== undefined) handle.current?.focusRow(at);
  };

  const open = (line: Line & { kind: 'item' }, to: boolean): void => {
    if (!line.hasChildren || line.expanded === to) return;
    measure();
    toggle(line.item.id, to);
  };

  return (
    <div className="min-h-0 flex-1 overflow-hidden rounded-xl border-hairline border-table-border bg-table-surface shadow-card">
      <WindowedRows
        role={work.grouping === null ? 'treegrid' : 'grid'}
        label={label}
        rows={lines}
        rowHeight={rowHeight}
        handle={handle}
        rowKey={(line) => (line.kind === 'group' ? line.key : line.item.id)}
        moveFrom={(key, at) => {
          const line = lines[at];
          if (line?.kind !== 'item' || work.grouping !== null) return null;
          if (key === 'ArrowRight') {
            if (!line.hasChildren) return null;
            if (!line.expanded) {
              open(line, true);
              return at;
            }
            return at + 1;
          }
          if (key === 'ArrowLeft') {
            if (line.expanded) {
              open(line, false);
              return at;
            }
            const parent =
              line.item.parentId === null ? undefined : indexOf.current.get(line.item.parentId);
            return parent ?? null;
          }
          return null;
        }}
        renderRow={(line, attributes) => {
          if (line.kind === 'group') {
            return (
              <div
                {...attributes}
                role="row"
                aria-level={1}
                className={cn(
                  attributes.className,
                  'outline-none focus-visible:-outline-offset-focus',
                )}
              >
                <div
                  role="gridcell"
                  aria-colspan={4}
                  className="flex h-full items-center gap-2 border-b-hairline border-table-divider bg-table-group px-3 text-caption font-semibold text-ink"
                >
                  <span className="truncate">{line.title}</span>
                  <span className="font-normal text-ink-muted tabular-nums">
                    {format.number(line.count)}
                  </span>
                </div>
              </div>
            );
          }
          const { item } = line;
          const selected = work.openId === item.id;
          const due = dueOf(locale, item, work.today);
          const noted = work.notes.get(item.id);
          const done = item.state === 'done';
          const stop = attributes.tabIndex;
          return (
            <div
              {...attributes}
              role="row"
              aria-level={line.level}
              aria-expanded={line.hasChildren ? line.expanded : undefined}
              aria-selected={selected}
              data-item-row=""
              onClick={() => {
                work.open(item.id);
              }}
              onKeyDown={(event) => {
                if (event.target !== event.currentTarget || event.key !== 'Enter') return;
                event.preventDefault();
                work.open(item.id);
              }}
              className={cn(
                attributes.className,
                'cursor-default outline-none focus-visible:-outline-offset-focus',
              )}
            >
              <div
                ref={(element) => {
                  if (element === null) inner.current.delete(item.id);
                  else inner.current.set(item.id, element);
                }}
                onAnimationEnd={() => {
                  if (work.movingBack.has(item.id)) work.movedBack(item.id);
                }}
                style={{
                  paddingInlineStart: `calc(var(--space-6) * ${String(line.level - 1)} + var(--space-2))`,
                }}
                className={cn(
                  'flex h-full items-center gap-2 border-b-hairline border-table-divider pr-3 text-body transition-colors duration-hover ease-standard hover:bg-table-hover',
                  selected && 'bg-table-selected',
                  work.movingBack.has(item.id) && movementClass('move-back', reduced),
                )}
              >
                <span role="gridcell" className="flex min-w-0 flex-1 items-center gap-2">
                  {line.hasChildren ? (
                    <button
                      type="button"
                      tabIndex={-1}
                      aria-label={t(
                        line.expanded ? 'projects.work.collapse' : 'projects.work.expand',
                        {
                          title: item.title,
                        },
                      )}
                      onClick={(event) => {
                        event.stopPropagation();
                        open(line, !line.expanded);
                      }}
                      className="inline-flex size-icon-lg shrink-0 items-center justify-center rounded-sm text-ink-muted hover:bg-surface-200 hover:text-ink"
                    >
                      <Icon name={line.expanded ? 'collapse' : 'expand'} size="sm" />
                    </button>
                  ) : (
                    <span aria-hidden="true" className="size-icon-lg shrink-0" />
                  )}
                  <span
                    aria-hidden="true"
                    className={cn(
                      'inline-flex shrink-0',
                      isContainer(work.project, item) ? 'text-accent-text' : 'text-ink-muted',
                    )}
                  >
                    <Icon name={glyphOf(work, item)} size="sm" />
                  </span>
                  <span
                    className={cn(
                      'min-w-0 truncate',
                      done ? 'text-ink-muted line-through' : 'text-ink',
                      line.level === 1 && !done && 'font-medium',
                    )}
                    title={item.title}
                  >
                    {item.title}
                  </span>
                  {noted !== undefined ? (
                    <span
                      className={cn(
                        'min-w-0 truncate text-caption',
                        noted.refused ? 'text-table-danger-text' : 'text-ink-muted',
                      )}
                      title={noted.words}
                    >
                      {noted.words}
                    </span>
                  ) : (
                    !line.expanded &&
                    line.overdueBelow > 0 && (
                      <span className="shrink-0 rounded-pill border-hairline border-current px-2 text-caption font-medium text-table-danger-text">
                        {t('projects.work.overdueBelow', { count: line.overdueBelow })}
                      </span>
                    )
                  )}
                </span>
                <span role="gridcell" className="flex w-1/6 shrink-0 justify-end max-narrow:w-auto">
                  <StatusMenu work={work} item={item} tabIndex={stop} onBeforeChange={measure} />
                </span>
                <span
                  role="gridcell"
                  className="flex w-1/6 shrink-0 items-center text-caption text-ink-muted max-narrow:w-auto"
                >
                  <Assignee work={work} item={item} named={!narrow} />
                </span>
                <span
                  role="gridcell"
                  className={cn(
                    'w-16 shrink-0 text-right text-caption tabular-nums max-narrow:w-12',
                    due?.late === true ? 'font-medium text-table-danger-text' : 'text-ink-muted',
                  )}
                >
                  {due === null ? null : due.late ? (
                    <span aria-label={t('projects.work.dueLate', { date: due.words })}>
                      {due.words}
                    </span>
                  ) : (
                    due.words
                  )}
                </span>
              </div>
            </div>
          );
        }}
      />
    </div>
  );
};

export default TreeView;
