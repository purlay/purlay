/**
 * The List's Sort popover (D-432, spec §4.3): up to three keys, each a field, its direction and a way to remove it; Add a sort;
 * Manual order; and the hint that Shift with a click on a column head adds a sort. Every change applies at once, as More
 * filters' do. Its button says the chain ("Sort · Priority, Due") with a count from two keys.
 */
import * as Popover from '@radix-ui/react-popover';
import { useEffect, useRef } from 'react';
import {
  TREE_SORTS_MAX,
  naturalDirection,
  type SortDirection,
  type ProjectField,
  type SortKey,
  type TreeSort,
} from '@purlay/types';
import { fieldColumnOf } from '../fields/field-text';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { Select } from '../../../ui/select';
import { segmentLook } from '../parts/density-switch';
import { SegmentTrack } from '../parts/segment-track';
import { WorkButton, WorkIconButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import {
  MENU_EDGE_PX,
  MENU_GAP_PX,
  workMenuContentClasses,
  workMenuLabelClasses,
  workMenuSeparatorClasses,
} from '../parts/work-menu';
import type { ListDrag } from './manual-order';
import { SORT_KEYS } from './sort-chain';
import { sortKeyWord, sortValue } from './sort-words';

/** A line of the popover: the menu's 32px item, its focus drawn inside it. */
const lineClasses =
  'flex h-control w-full cursor-pointer items-center gap-2 rounded-md px-3 text-left text-control font-normal text-ink transition-colors duration-hover ease-standard hover:bg-table-hover focus-visible:-outline-offset-focus max-narrow:h-touch';

const DIRECTIONS: readonly {
  readonly dir: SortDirection;
  readonly glyph: 'arrow-up' | 'arrow-down';
  readonly label: 'projects.toolbar.sortAscending' | 'projects.toolbar.sortDescending';
}[] = [
  { dir: 'asc', glyph: 'arrow-up', label: 'projects.toolbar.sortAscending' },
  { dir: 'desc', glyph: 'arrow-down', label: 'projects.toolbar.sortDescending' },
];

/** The chain with its link at `at` given another key, in that key's own first direction. */
const withKey = (chain: TreeSort, at: number, key: SortKey): TreeSort =>
  chain.map((link, place) => (place === at ? { key, dir: naturalDirection(key) } : link));

const withDirection = (chain: TreeSort, at: number, dir: SortDirection): TreeSort =>
  chain.map((link, place) => (place === at ? { ...link, dir } : link));

/** Where the focus goes once a change has been drawn: a row's field or Remove, or Add a sort when no row is left. */
type FocusAfter = { readonly at: number; readonly part: 'field' | 'remove' } | 'add';

/**
 * Where the focus goes after `at` is removed from a chain of `length` (WCAG 2.4.3: it is never lost to the page): the Remove of
 * the row that takes its place, else the one before it, else Add a sort.
 */
const focusAfterRemoving = (at: number, length: number): FocusAfter => {
  if (at < length - 1) return { at, part: 'remove' };
  if (at > 0) return { at: at - 1, part: 'remove' };
  return 'add';
};

/** A quiet line under the rows: the bound, why rows cannot be dragged, the hint. */
const noteClasses = 'm-0 px-3 py-1 text-fine-loose text-ink-tertiary';

/** Whether another link of the chain holds the key: a key is in the chain once, so it cannot be chosen at `at`. */
const heldElsewhere = (chain: TreeSort, at: number, key: SortKey): boolean =>
  chain.some((other, place) => place !== at && other.key === key);

/** The chain with one more key at its end: the first the chain does not hold, in its own first direction. */
const withAnother = (chain: TreeSort): TreeSort => {
  const key = SORT_KEYS.find((each) => !chain.some((link) => link.key === each));
  return key === undefined ? chain : [...chain, { key, dir: naturalDirection(key) }];
};

export const SortMenu = ({
  chain,
  onSort,
  drag,
  fields,
  className,
}: {
  readonly chain: TreeSort;
  /** The project's own fields in its order: each a key after the product's (D-457, F6). */
  readonly fields: readonly ProjectField[];
  readonly onSort: (chain: TreeSort) => void;
  /** Whether a row can be dragged, and if not why (`listDrag`): the popover says it (addendum A4). */
  readonly drag: ListDrag;
  readonly className?: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  const fieldKeys = fields.map(fieldColumnOf);
  const content = useRef<HTMLDivElement>(null);
  const focusAfter = useRef<FocusAfter | null>(null);
  // Opened by a pointer, the popover itself takes the focus, so no field shows the keyboard's ring for a click; from the keyboard
  // the first field does, as Radix does by default.
  const byPointer = useRef(false);
  const change = (next: TreeSort, after: FocusAfter): void => {
    focusAfter.current = after;
    onSort(next);
  };
  useEffect(() => {
    const after = focusAfter.current;
    const root = content.current;
    if (after === null || root === null) return;
    focusAfter.current = null;
    const target =
      after === 'add'
        ? root.querySelector<HTMLElement>('[data-sort-add]')
        : root.querySelectorAll<HTMLElement>(`[data-sort-${after.part}]`)[after.at];
    target?.focus();
  }, [chain]);
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <WorkButton
          glyph="sort"
          onPointerDown={() => {
            byPointer.current = true;
          }}
          onKeyDown={() => {
            byPointer.current = false;
          }}
          {...(className === undefined ? {} : { className })}
        >
          {t('projects.toolbar.sort')}
          <span className="font-normal text-ink-tertiary">{sortValue(t, chain, fields)}</span>
          {chain.length > 1 ? (
            // The keys are named beside it: the count is for the eye.
            <span
              aria-hidden="true"
              className="inline-grid h-4-5 min-w-4-5 place-items-center rounded-pill bg-ink px-1 text-door text-table-surface tabular-nums"
            >
              {chain.length}
            </span>
          ) : null}
        </WorkButton>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          ref={content}
          // Its left edge stays under the button's while the button's words grow and shrink with the chain, so the rows do not
          // slide from under the pointer as keys are added (the approved prototype's place).
          align="start"
          sideOffset={MENU_GAP_PX}
          collisionPadding={MENU_EDGE_PX}
          tabIndex={-1}
          onOpenAutoFocus={(event) => {
            if (!byPointer.current) return;
            event.preventDefault();
            content.current?.focus();
          }}
          aria-label={t('projects.toolbar.sortLabel')}
          className={cn(workMenuContentClasses, 'flex w-filter-panel flex-col outline-none')}
        >
          <p className={cn(workMenuLabelClasses, 'm-0')}>{t('projects.toolbar.sortBy')}</p>
          {chain.map((link, at) => {
            const number = at + 1;
            return (
              <div
                // Keyed by its place, so a row given another field is the same row and keeps the focus.
                key={number}
                data-sort-link=""
                className="flex items-center gap-2 py-1 pr-1 pl-3"
              >
                <span
                  aria-hidden="true"
                  className="w-3 text-fine-loose text-ink-tertiary tabular-nums"
                >
                  {number}
                </span>
                <Select
                  data-sort-field=""
                  aria-label={t('projects.toolbar.sortField', { number })}
                  value={link.key}
                  onChange={(event) => {
                    const chosen = event.currentTarget.value;
                    const key = [...SORT_KEYS, ...fieldKeys].find((each) => each === chosen);
                    if (key !== undefined) onSort(withKey(chain, at, key));
                  }}
                  className="min-w-0 flex-1"
                >
                  {SORT_KEYS.map((key) => (
                    <option key={key} value={key} disabled={heldElsewhere(chain, at, key)}>
                      {sortKeyWord(t, key, fields)}
                    </option>
                  ))}
                  {fieldKeys.length === 0 ? null : (
                    // The project's own fields after the product's keys, under their own heading (D-457, F6).
                    <optgroup label={t('projects.fieldViews.heading')}>
                      {fieldKeys.map((key) => (
                        <option key={key} value={key} disabled={heldElsewhere(chain, at, key)}>
                          {sortKeyWord(t, key, fields)}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </Select>
                <SegmentTrack
                  chosen={link.dir}
                  role="group"
                  aria-label={t('projects.toolbar.sortDirection', { number })}
                >
                  {DIRECTIONS.map((choice) => (
                    <button
                      key={choice.dir}
                      type="button"
                      aria-pressed={link.dir === choice.dir}
                      aria-label={t(choice.label)}
                      onClick={() => {
                        onSort(withDirection(chain, at, choice.dir));
                      }}
                      // The chosen side's mark is a fill, which forced colours drop: it keeps an outline (D-406's rule).
                      className={cn(
                        segmentLook(link.dir === choice.dir, 'icon'),
                        'calendar-pressed-forced',
                      )}
                    >
                      <WorkGlyph name={choice.glyph} size="sm" />
                    </button>
                  ))}
                </SegmentTrack>
                <WorkIconButton
                  glyph="close"
                  data-sort-remove=""
                  label={t('projects.toolbar.sortRemove', { number })}
                  onClick={() => {
                    change(
                      chain.filter((_, place) => place !== at),
                      focusAfterRemoving(at, chain.length),
                    );
                  }}
                />
              </div>
            );
          })}
          {chain.length === 0 ? null : (
            // Where an item without the key's value stands, either way (D-457, F6): the rows' order is never a guess.
            <p className={noteClasses}>{t('projects.fieldViews.sortEmptyLast')}</p>
          )}
          <div aria-hidden="true" className={workMenuSeparatorClasses} />
          {chain.length < TREE_SORTS_MAX ? (
            <button
              type="button"
              data-sort-add=""
              onClick={() => {
                change(withAnother(chain), { at: chain.length, part: 'field' });
              }}
              className={lineClasses}
            >
              <WorkGlyph name="plus" className="text-ink-tertiary" />
              {t('projects.toolbar.sortAdd')}
            </button>
          ) : (
            <p className={noteClasses}>{t('projects.toolbar.sortMax')}</p>
          )}
          <button
            type="button"
            aria-pressed={chain.length === 0}
            onClick={() => {
              onSort([]);
            }}
            className={lineClasses}
          >
            {t('projects.work.sort.manual')}
            {chain.length === 0 ? (
              // As a menu's chosen choice: its check at the line's end (`WorkMenuChoice`).
              <WorkGlyph name="check" className="ml-auto text-accent-text" />
            ) : null}
          </button>
          {drag === 'sort' || drag === 'narrowed' ? (
            <p className={noteClasses}>
              {t(drag === 'sort' ? 'projects.toolbar.dragSort' : 'projects.toolbar.dragNarrowed')}
            </p>
          ) : null}
          <p className="m-0 mt-1 border-t-hairline border-table-divider px-3 pt-2 pb-1 text-fine-loose text-ink-tertiary">
            {t('projects.toolbar.sortHint')}
          </p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};
