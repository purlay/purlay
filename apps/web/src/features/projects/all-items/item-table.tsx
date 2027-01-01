/**
 * The table of the list over every project: the rows chosen and their bar (`chosen-rows.ts`, `all-items-bar.tsx`), its column
 * names, held at the top, over windowed rows, and after the last row read a line that asks for the next page as it comes near (`data-more`), and says so where it cannot be had.
 */
import { useEffect, useRef } from 'react';
import type { User, WorkItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { WindowedRows, type RowAttributes } from '../../../ui/windowed-rows';
import { useReducedMotion } from '../../../ui/reduced-motion';
import { usePhone } from '../../shell/narrow';
import { ChooseAllBox } from '../my-work/my-work-columns';
import type { RowProject } from '../my-work/my-work-data';
import { itemName } from '../my-work/my-work-row';
import type { HealthShape } from '../parts/pill';
import { SHEET_HEIGHT, barRoomPixels } from '../parts/selection-bar';
import { TABLE_FRAME, TABLE_HEAD } from '../parts/table-frame';
import { WorkButton } from '../parts/work-button';
import { WorkGlyph, type WorkGlyphName } from '../parts/work-glyph';
import { viewRoomClasses } from '../parts/work-page';
import { tokenPixels } from '../views/row-parts';
import { AllItemsBar } from './all-items-bar';
import { useChosenRows, type ChosenRows } from './chosen-rows';
import { useItemActs } from './item-acts';
import type { PanelAsk } from '../views/project-views';
import { ALL_COL, CELL, ItemRow } from './item-row';
import { useRowActs } from './row-acts';

/** How far past the list's end counts as near it: half its height, so a page is usually there before the person. */
const NEAR_END = '50% 0px';

type Line =
  | { readonly kind: 'item'; readonly item: WorkItem }
  | { readonly kind: 'more'; readonly failed: boolean };

export interface ItemTableProps {
  readonly items: readonly WorkItem[];
  readonly whole: boolean;
  readonly heldNow: () => readonly WorkItem[];
  readonly moreFailed: boolean;
  readonly loadMore: () => void;
  readonly retry: () => void;
  readonly projectOf: ReadonlyMap<string, RowProject>;
  readonly healthOf: ReadonlyMap<string, HealthShape>;
  readonly personOf: (userId: string) => User | undefined;
  readonly today: string;
  readonly openId: string | null;
  readonly onOpen: (itemId: string, what?: PanelAsk) => void;
  /** Items deleted from the bar: a panel open on one of them closes. */
  readonly onLeft: (itemIds: readonly string[]) => void;
}

/** A column's type beside its name, as the List's heads have it (D-458): the eye's alone. */
const Type = ({ glyph }: { readonly glyph: WorkGlyphName }): React.JSX.Element => (
  <WorkGlyph name={glyph} size="head" className="text-ink-tertiary" />
);

const Head = ({ choose }: { readonly choose: ChosenRows['head'] }): React.JSX.Element => {
  const { t } = useI18n();
  const name = (
    column: keyof typeof ALL_COL,
    glyph: WorkGlyphName,
    words: string,
  ): React.JSX.Element => (
    <div role="columnheader" className={cn(ALL_COL[column], CELL, 'gap-1-5')}>
      <Type glyph={glyph} />
      {words}
    </div>
  );
  return (
    <div
      role="row"
      aria-rowindex={1}
      className={cn(
        'flex h-9 items-center text-fine-loose font-medium whitespace-nowrap text-ink-secondary max-phone:hidden',
        TABLE_HEAD,
      )}
    >
      <div
        role="columnheader"
        aria-hidden={choose === null ? true : undefined}
        className={cn(ALL_COL.check, 'flex h-full items-center pl-3')}
      >
        {choose === null ? null : <ChooseAllBox choose={choose} label={choose.label} />}
      </div>
      <div
        role="columnheader"
        className="flex h-full min-w-0 flex-1 items-center gap-1-5 pl-1 phone:border-r-hairline phone:border-table-divider"
      >
        <Type glyph="text" />
        {t('projects.list.column.item')}
      </div>
      {name('project', 'folder', t('projects.mine.column.project'))}
      {name('status', 'status', t('projects.list.column.status'))}
      {name('assignee', 'user', t('projects.list.column.assignee'))}
      {name('due', 'calendar', t('projects.list.column.due'))}
      {name('prio', 'signal', t('projects.list.column.priority'))}
      <div role="columnheader" className={cn(CELL, ALL_COL.estimate, 'justify-end gap-1-5 pr-4')}>
        <Type glyph="clock" />
        {t('projects.allItems.column.estimate')}
      </div>
    </div>
  );
};

const More = ({
  failed,
  count,
  attributes,
  loadMore,
  retry,
}: {
  readonly failed: boolean;
  /** How many are read: each page that lands asks again while the line stays in reach. */
  readonly count: number;
  readonly attributes: RowAttributes;
  readonly loadMore: () => void;
  readonly retry: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const line = useRef<HTMLDivElement>(null);
  // Asked as the line comes near what is in view, not as it is drawn: a list under `WINDOW_ALL_BELOW` rows is drawn whole.
  useEffect(() => {
    const element = line.current;
    if (failed || element === null) return;
    const list = element.closest('[role="grid"]');
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadMore();
      },
      // The list where it scrolls its own rows; the window where its rows flow in the page (a phone's short list).
      {
        root: list !== null && list.scrollHeight > list.clientHeight ? list : null,
        rootMargin: NEAR_END,
      },
    );
    observer.observe(element);
    return (): void => {
      observer.disconnect();
    };
  }, [count, failed, loadMore]);
  return (
    <div {...attributes} role="row" data-more="" className={cn(attributes.className, 'w-full')}>
      <div
        ref={line}
        role="gridcell"
        className="flex h-full items-center justify-center gap-3 text-control text-ink-tertiary"
      >
        {failed ? (
          <>
            <span role="alert">{t('projects.allItems.moreFailed')}</span>
            <WorkButton height="small" phone="touch" press="grown" onClick={retry}>
              {t('common.retry')}
            </WorkButton>
          </>
        ) : (
          <span role="status">{t('projects.allItems.more')}</span>
        )}
      </div>
    </div>
  );
};

export const ItemTable = ({
  items,
  whole,
  heldNow,
  moreFailed,
  loadMore,
  retry,
  projectOf,
  healthOf,
  personOf,
  today,
  openId,
  onOpen,
  onLeft,
}: ItemTableProps): React.JSX.Element => {
  const { t } = useI18n();
  const phone = usePhone();
  const reduced = useReducedMotion();
  const { choosable, handle, chosen, runs, head, view, letGo, clear } = useChosenRows({
    items,
    whole,
    heldNow,
    nameOf: (item) =>
      itemName(item, item.projectId === null ? undefined : projectOf.get(item.projectId), (title) =>
        t('projects.mine.quoted', { title }),
      ),
    onOpen,
  });
  const choosing = chosen.size > 0;
  const acts = useItemActs({
    items,
    chosen,
    projects: projectOf,
    view,
    letGo,
    onLeft,
  });
  const rowActs = useRowActs({ runs, choosable, chosen, items, acts, onOpen });
  const lines: Line[] = items.map((item) => ({ kind: 'item', item }));
  if (!whole) lines.push({ kind: 'more', failed: moreFailed });
  return (
    <div className={viewRoomClasses}>
      <div
        className={cn(
          TABLE_FRAME,
          'relative flex min-h-0 flex-col max-phone:-mx-4 max-phone:rounded-none max-phone:border-none',
        )}
        data-choosing={choosing ? '' : undefined}
        // On a phone the bar is a sheet over the page's foot: the list ends above it while it is up.
        style={phone && choosing ? { marginBottom: SHEET_HEIGHT } : undefined}
      >
        <WindowedRows
          label={t('projects.allItems.list')}
          role="grid"
          multiselectable={choosable || undefined}
          rows={lines}
          rowHeight={tokenPixels(phone ? '--size-row-phone' : '--size-row-medium')}
          flowWhenShort={phone}
          fit
          insetBottom={choosing && !phone ? barRoomPixels() : 0}
          handle={handle}
          {...(phone
            ? {}
            : {
                head: {
                  height: tokenPixels('--space-9'),
                  landing: '',
                  columns: [],
                  render: () => <Head choose={head} />,
                },
              })}
          rowKey={(line) => (line.kind === 'item' ? line.item.id : 'more')}
          renderRow={(line, attributes) => {
            if (line.kind === 'more')
              return (
                <More
                  failed={line.failed}
                  count={items.length}
                  attributes={attributes}
                  loadMore={loadMore}
                  retry={retry}
                />
              );
            const { item } = line;
            const project = item.projectId === null ? undefined : projectOf.get(item.projectId);
            return (
              <ItemRow
                item={item}
                project={project}
                health={item.projectId === null ? undefined : healthOf.get(item.projectId)}
                assignee={item.assigneeId === null ? undefined : personOf(item.assigneeId)}
                today={today}
                open={openId === item.id}
                chosen={chosen.has(item.id)}
                reduced={reduced}
                attributes={attributes}
                runs={rowActs.runs}
              />
            );
          }}
        />
        {choosable ? (
          <AllItemsBar acts={acts} chosen={chosen} beside={openId !== null} onClear={clear} />
        ) : null}
        {rowActs.layer}
      </div>
    </div>
  );
};
