/**
 * A project's Board (design §6.17, §6.25; D-366): a column per status in the project's order, its cards by due date, each column
 * drawn in windows so one of 3 000 cards scrolls as one of 30. A card moves to another status by the browser's own drag and
 * drop or by its status menu, so nothing is drag-only; the move is shown at once, the card settling from where it was let go
 * (FLIP), and a refusal moves it back with the reason on it. A sub-item's card names what it is under.
 *
 * On a narrow window the board scrolls sideways inside its own region, never the page; on touch the status menu is the way.
 */
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ProjectStatus, SnapshotItem } from '@purlay/types';
import { Icon } from '../../../components/icon';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { layoutMotion, playFlip } from '../../../ui/flip';
import { movementClass } from '../../../ui/motion';
import { useReducedMotion } from '../../../ui/reduced-motion';
import { WindowedRows, type WindowedRowsHandle } from '../../../ui/windowed-rows';
import { shortDay } from '../health-words';
import type { ProjectViewProps, ProjectWork } from './project-views';
import { Assignee, StatusMenu, glyphOf, useRowHeight } from './row-parts';

/** What a drag carries: the item's id, under a type of the board's own so nothing else dropped here is taken for one. */
const DRAG_TYPE = 'application/x-purlay-work-item';

/** Cards by due day, the undated last, then in the order they were made. */
const byDue = (a: SnapshotItem, b: SnapshotItem): number => {
  if (a.dueOn !== b.dueOn) {
    if (a.dueOn === null) return 1;
    if (b.dueOn === null) return -1;
    return a.dueOn < b.dueOn ? -1 : 1;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
};

interface CardProps {
  readonly work: ProjectWork;
  readonly item: SnapshotItem;
  readonly parent: SnapshotItem | undefined;
  readonly attributes: React.HTMLAttributes<HTMLElement> & {
    readonly tabIndex: 0 | -1;
    readonly ref: (element: HTMLElement | null) => void;
  };
  readonly register: (element: HTMLElement | null) => void;
  readonly onBeforeChange: () => void;
}

const Card = ({
  work,
  item,
  parent,
  attributes,
  register,
  onBeforeChange,
}: CardProps): React.JSX.Element => {
  const { t, locale } = useI18n();
  const reduced = useReducedMotion();
  const noted = work.notes.get(item.id);
  const late = item.state === 'open' && item.dueOn !== null && item.dueOn < work.today;
  const movingBack = work.movingBack.has(item.id);
  return (
    <div
      {...attributes}
      role="row"
      aria-selected={work.openId === item.id}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData(DRAG_TYPE, item.id);
        event.dataTransfer.effectAllowed = 'move';
      }}
      onClick={() => {
        work.open(item.id);
      }}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget || event.key !== 'Enter') return;
        event.preventDefault();
        work.open(item.id);
      }}
      className={cn(attributes.className, 'px-2 pb-2 outline-none')}
    >
      <div
        ref={register}
        role="gridcell"
        onAnimationEnd={() => {
          if (movingBack) work.movedBack(item.id);
        }}
        className={cn(
          'flex h-full cursor-grab flex-col justify-between gap-1 rounded-lg border-hairline bg-table-head px-3 py-2 shadow-card transition-colors duration-hover ease-standard hover:bg-table-hover active:cursor-grabbing',
          work.openId === item.id ? 'border-accent' : 'border-table-border',
          noted?.refused === true && 'border-danger',
          movingBack && movementClass('move-back', reduced),
        )}
      >
        <span className="flex min-w-0 items-start gap-2">
          <span aria-hidden="true" className="mt-0 inline-flex shrink-0 text-ink-muted">
            <Icon name={glyphOf(work, item)} size="sm" />
          </span>
          <span
            className={cn(
              'line-clamp-2 min-w-0 text-label wrap-anywhere',
              item.state === 'done' ? 'text-ink-muted line-through' : 'text-ink',
            )}
          >
            {item.title}
          </span>
        </span>
        <span className="flex min-w-0 items-center gap-2 text-caption text-ink-muted">
          {noted !== undefined ? (
            <span
              className={cn('min-w-0 flex-1 truncate', noted.refused && 'text-table-danger-text')}
              title={noted.words}
            >
              {noted.words}
            </span>
          ) : (
            <span className="min-w-0 flex-1 truncate">
              {parent === undefined ? null : t('projects.board.under', { title: parent.title })}
            </span>
          )}
          {item.dueOn !== null && (
            <span
              className={cn('shrink-0 tabular-nums', late && 'font-medium text-table-danger-text')}
            >
              {late
                ? t('projects.work.dueLate', { date: shortDay(locale, item.dueOn) })
                : shortDay(locale, item.dueOn)}
            </span>
          )}
          <Assignee work={work} item={item} named={false} />
          <StatusMenu
            work={work}
            item={item}
            tabIndex={attributes.tabIndex}
            onBeforeChange={onBeforeChange}
          />
        </span>
      </div>
    </div>
  );
};

interface ColumnProps {
  readonly work: ProjectWork;
  readonly status: ProjectStatus;
  readonly cards: readonly SnapshotItem[];
  readonly register: (itemId: string, element: HTMLElement | null) => void;
  readonly onDrop: (itemId: string, to: ProjectStatus, at: DOMRect | null) => void;
  readonly onBeforeChange: (itemId: string) => void;
  readonly handle: (element: WindowedRowsHandle | null) => void;
}

const Column = ({
  work,
  status,
  cards,
  register,
  onDrop,
  onBeforeChange,
  handle,
}: ColumnProps): React.JSX.Element => {
  const { t, format } = useI18n();
  const rowHeight = useRowHeight('--size-card-row', '--size-card-row');
  const [over, setOver] = useState(false);
  const label = t('projects.board.column', { status: status.name, count: cards.length });
  return (
    <section
      aria-label={label}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(event) => {
        setOver(false);
        const itemId = event.dataTransfer.getData(DRAG_TYPE);
        if (itemId === '') return;
        event.preventDefault();
        onDrop(itemId, status, null);
      }}
      className={cn(
        'flex w-board-column shrink-0 flex-col rounded-xl border-hairline transition-colors duration-feedback ease-standard',
        over
          ? 'border-accent bg-table-selected'
          : 'border-table-border bg-table-surface shadow-card',
      )}
    >
      <header className="flex h-header shrink-0 items-center gap-2 px-3 text-label text-ink">
        <Icon name={status.category === 'done' ? 'task-done' : 'task-open'} size="sm" />
        <span className="min-w-0 truncate font-semibold">{status.name}</span>
        <span className="text-ink-muted tabular-nums">{format.number(cards.length)}</span>
      </header>
      <div className="min-h-0 flex-1">
        {cards.length === 0 ? (
          <p className="px-3 py-2 text-caption text-ink-muted">{t('projects.board.empty')}</p>
        ) : (
          <WindowedRows
            label={label}
            rows={cards}
            rowHeight={rowHeight}
            handle={handle}
            rowKey={(card) => card.id}
            renderRow={(card, attributes) => (
              <Card
                work={work}
                item={card}
                parent={
                  card.parentId === null
                    ? undefined
                    : work.items.find((each) => each.id === card.parentId)
                }
                attributes={attributes}
                register={(element) => {
                  register(card.id, element);
                }}
                onBeforeChange={() => {
                  onBeforeChange(card.id);
                }}
              />
            )}
          />
        )}
      </div>
    </section>
  );
};

const BoardView = ({ work, label }: ProjectViewProps): React.JSX.Element => {
  const reduced = useReducedMotion();
  const columns = useMemo(() => {
    const by = new Map<string, SnapshotItem[]>(
      work.project.statuses.map((status) => [status.id, []]),
    );
    for (const item of work.items) by.get(item.statusId)?.push(item);
    for (const cards of by.values()) cards.sort(byDue);
    return by;
  }, [work.items, work.project.statuses]);

  const cards = useRef(new Map<string, HTMLElement>());
  const handles = useRef(new Map<string, WindowedRowsHandle>());
  // The box a card left from, played to where it lands once it is drawn there.
  const from = useRef<{ readonly itemId: string; readonly box: DOMRect } | null>(null);
  useLayoutEffect(() => {
    const leaving = from.current;
    if (leaving === null) return;
    const element = cards.current.get(leaving.itemId);
    if (element === undefined || !element.isConnected) return;
    from.current = null;
    playFlip(new Map([[element, leaving.box]]), layoutMotion(reduced));
  });

  const remember = (itemId: string): void => {
    const element = cards.current.get(itemId);
    if (element !== undefined) from.current = { itemId, box: element.getBoundingClientRect() };
  };

  work.focusItem.current = (itemId) => {
    const item = work.items.find((each) => each.id === itemId);
    const at = item === undefined ? -1 : (columns.get(item.statusId)?.indexOf(item) ?? -1);
    if (item !== undefined && at !== -1) handles.current.get(item.statusId)?.focusRow(at);
  };

  return (
    <div
      role="region"
      aria-label={label}
      className="flex min-h-0 flex-1 gap-3 overflow-x-auto overscroll-x-contain pb-4"
    >
      {work.project.statuses.map((status) => (
        <Column
          key={status.id}
          work={work}
          status={status}
          cards={columns.get(status.id) ?? []}
          register={(itemId, element) => {
            if (element === null) cards.current.delete(itemId);
            else cards.current.set(itemId, element);
          }}
          handle={(element) => {
            if (element === null) handles.current.delete(status.id);
            else handles.current.set(status.id, element);
          }}
          onBeforeChange={remember}
          onDrop={(itemId, to) => {
            const item = work.items.find((each) => each.id === itemId);
            if (item === undefined || item.statusId === to.id) return;
            // Played by FLIP from where it was let go, on the spring: the settle is the curve's overshoot.
            remember(itemId);
            work.change(item, { statusId: to.id, state: to.category }, { status: to.id });
          }}
        />
      ))}
    </div>
  );
};

export default BoardView;
