/**
 * The sorts a List and a Board are given from a menu (D-432, spec §4.3 and §10, the approved F6 prototype): Manual order and
 * each key, the List's own and then the project's fields (D-457). Choosing a key puts it first in its natural direction and keeps
 * the chain's other keys after it (`withFirst`); choosing the first key again turns it. The keys kept after it are made with
 * Shift and a click on a head, and named under the first.
 *
 * A desk's List has a menu of its own, as the approved prototype draws it: the first key's direction as a choice above the keys,
 * that empty values stay last either way, and each key with its column's glyph. A phone's options and the Board say the
 * direction under the chosen key instead.
 *
 * The List's whole chain, on a desk and a phone, is under the menu's foot, folded under Sort chain (D-432, kept there by D-457):
 * see `SortChainSection`.
 */
import {
  TREE_SORTS_MAX,
  type ProjectField,
  type SortDirection,
  type SortKey,
  type TreeSort,
} from '@purlay/types';
import { useEffect, useRef, useState } from 'react';
import { glyphOf } from '../fields/field-kinds';
import { fieldColumnOf } from '../fields/field-text';
import { useI18n } from '../../../i18n/i18n-provider';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { WorkButton } from '../parts/work-button';
import { WorkGlyph, type WorkGlyphName } from '../parts/work-glyph';
import {
  WorkMenu,
  WorkMenuChoice,
  WorkMenuFold,
  WorkMenuGroup,
  WorkMenuIconItem,
  WorkMenuItem,
  WorkMenuLabel,
  WorkMenuNote,
  WorkMenuSeparator,
  WorkMenuSub,
} from '../parts/work-menu';
import { LIST_COLUMNS } from './list-columns';
import type { ListDrag } from './manual-order';
import { SORT_KEYS, withFirst, withLast, withTurned, withoutLink } from './sort-chain';
import { SortChainLine } from './sort-chain-line';
import { sortKeyWord, sortValue } from './sort-words';

interface Way {
  readonly dir: SortDirection;
  readonly glyph: 'arrow-up' | 'arrow-down';
  readonly label: 'projects.toolbar.sortAscending' | 'projects.toolbar.sortDescending';
}
const ASCENDING: Way = { dir: 'asc', glyph: 'arrow-up', label: 'projects.toolbar.sortAscending' };
const DESCENDING: Way = {
  dir: 'desc',
  glyph: 'arrow-down',
  label: 'projects.toolbar.sortDescending',
};
const DIRECTIONS: readonly Way[] = [ASCENDING, DESCENDING];
const wayOf = (dir: SortDirection): Way => (dir === 'asc' ? ASCENDING : DESCENDING);

/** A key's glyph, its List column's; when an item was made has no column, so it is a day's. */
const GLYPH_OF_KEY: ReadonlyMap<SortKey, WorkGlyphName> = new Map(
  [...LIST_COLUMNS.values()].flatMap((column) =>
    column.sortKey === undefined ? [] : [[column.sortKey, column.glyph] as const],
  ),
);
const DAY_GLYPH: WorkGlyphName = 'calendar';

const markOf = (glyph: WorkGlyphName): React.JSX.Element => (
  <WorkGlyph name={glyph} className="text-ink-tertiary" />
);

interface SortProps {
  readonly chain: TreeSort;
  readonly onSort: (chain: TreeSort) => void;
  /** The project's own fields in its order, each a key after the List's own (D-457, F6); none on the Board. */
  readonly fields: readonly ProjectField[];
  /** Whether a row can be dragged, and if not why (`listDrag`, addendum A4). */
  readonly drag: ListDrag;
}

/**
 * Manual order, the List's keys and the project's fields, each a choice. `desk`: each with its glyph, and the chain named under
 * the first key only where Shift has kept others after it (the direction is the menu's own choice there).
 */
const SortChoices = ({
  chain,
  onSort,
  fields,
  drag,
  desk,
}: SortProps & { readonly desk: boolean }): React.JSX.Element => {
  const { t } = useI18n();
  const [first, ...kept] = chain;
  const choice = (key: SortKey, glyph: WorkGlyphName): React.JSX.Element => {
    const chosen = first?.key === key ? first : undefined;
    const described = chosen !== undefined && (!desk || kept.length > 0);
    return (
      <WorkMenuChoice
        key={key}
        checked={chosen !== undefined}
        {...(desk ? { mark: markOf(glyph) } : {})}
        onSelect={() => {
          // The key already first turns, so a phone, which has no head to click, sorts either way (spec §10).
          onSort(
            chosen === undefined
              ? withFirst(chain, key)
              : [{ key, dir: chosen.dir === 'asc' ? 'desc' : 'asc' }, ...kept],
          );
        }}
        {...(described
          ? { description: <SortChainLine first={chosen} kept={kept} fields={fields} /> }
          : {})}
      >
        {sortKeyWord(t, key, fields)}
      </WorkMenuChoice>
    );
  };
  return (
    <>
      <WorkMenuChoice
        checked={first === undefined}
        {...(desk ? { mark: markOf('grip') } : {})}
        onSelect={() => {
          onSort([]);
        }}
      >
        {t('projects.work.sort.manual')}
      </WorkMenuChoice>
      {SORT_KEYS.map((key) => choice(key, GLYPH_OF_KEY.get(key) ?? DAY_GLYPH))}
      {fields.length === 0 ? null : (
        <>
          <WorkMenuSeparator />
          <WorkMenuGroup label={t('projects.fieldViews.heading')}>
            {fields.map((field) => choice(fieldColumnOf(field), glyphOf(field)))}
          </WorkMenuGroup>
          {/* Said once: on a desk it stands under the direction. */}
          {desk ? null : <WorkMenuNote>{t('projects.fieldViews.sortEmptyLast')}</WorkMenuNote>}
        </>
      )}
      {drag === 'sort' || drag === 'narrowed' ? (
        <>
          <WorkMenuSeparator />
          <WorkMenuLabel>
            {t(drag === 'sort' ? 'projects.toolbar.dragSort' : 'projects.toolbar.dragNarrowed')}
          </WorkMenuLabel>
        </>
      ) : null}
    </>
  );
};

/** The sorts under their name, one key at a time (spec §10): the Board's, which reads the first key alone, and a phone's. */
export const SortGroup = (props: SortProps): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <WorkMenuGroup label={t('projects.toolbar.sortLabel')}>
      <SortChoices {...props} desk={false} />
    </WorkMenuGroup>
  );
};

/** A desk's List: the Sort button, which names the chain's first key and "+n" for the rest, and its menu. */
export const SortMenu = ({
  chain,
  onSort,
  fields,
  drag,
  className,
}: SortProps & { readonly className?: string }): React.JSX.Element => {
  const { t } = useI18n();
  const [first, ...kept] = chain;
  // Kept while the menu is shut, so a key added (which closes it) leaves the chain open for the next.
  const [chainOpen, setChainOpen] = useState(false);
  const named = t('projects.toolbar.sortNamed', { keys: sortValue(t, chain, fields) });
  return (
    <WorkMenu
      label={t('projects.toolbar.sortLabel')}
      tip={named}
      trigger={
        // The chain's first key and how many follow it, so a long chain never pushes New item to a second line (#2185): the
        // button's tip says every key (its description to a screen reader, the name staying the words it shows), and a key's
        // name too long for a view's label is cut.
        <WorkButton glyph="sort" {...(className === undefined ? {} : { className })}>
          {t('projects.toolbar.sort')}
          <span className="max-w-view-label min-w-0 truncate font-normal text-ink-tertiary">
            {sortValue(t, chain.slice(0, 1), fields)}
          </span>
          {kept.length > 0 ? (
            <span className="font-normal text-ink-tertiary tabular-nums">{`+${String(kept.length)}`}</span>
          ) : null}
        </WorkButton>
      }
    >
      {first === undefined ? null : (
        <>
          <WorkMenuGroup label={t('projects.toolbar.sortDirection')}>
            {DIRECTIONS.map((way) => (
              <WorkMenuChoice
                key={way.dir}
                checked={first.dir === way.dir}
                mark={markOf(way.glyph)}
                onSelect={() => {
                  onSort([{ ...first, dir: way.dir }, ...kept]);
                }}
              >
                {t(way.label)}
              </WorkMenuChoice>
            ))}
          </WorkMenuGroup>
          {/* Where an item without the key's value stands, either way (D-457, F6): the rows' order is never a guess. */}
          <WorkMenuNote>{t('projects.fieldViews.sortEmptyLast')}</WorkMenuNote>
          <WorkMenuSeparator />
        </>
      )}
      <SortChoices chain={chain} onSort={onSort} fields={fields} drag={drag} desk />
      <SortChainSection
        chain={chain}
        onSort={onSort}
        fields={fields}
        open={chainOpen}
        onOpenChange={setChainOpen}
        desk
      />
    </WorkMenu>
  );
};

/** Where the focus goes once a removed line is drawn away: the next line's Remove, else the one before it, else Sort chain. */
type FocusAfter = number | 'fold';

const focusAfterRemoving = (at: number, length: number): FocusAfter => {
  if (at < length - 1) return at;
  if (at > 0) return at - 1;
  return 'fold';
};

/** A line's place in the chain, from 1, in the glyph column the menu's other items draw their glyph in. */
const PLACE_CLASSES =
  'inline-grid size-icon-md shrink-0 place-items-center text-fine-loose text-ink-tertiary tabular-nums';

/**
 * The List's whole chain of sorts (D-432), under the Sort menu's foot on a desk and a phone's options, folded under Sort chain
 * (the owner's decision on D-457: the approved menu above it, the chain kept). Open, a line per key in its place: the key and
 * its direction, which choosing turns, and Remove, the middle key's too; then Add a sort (the keys the chain does not hold, the
 * List's own and then the project's fields), that three is the most, and on a desk that Shift with a click on a head adds a
 * key. A phone draws no head, so it builds its chain here. Turning and removing keep the menu open, and a line removed hands the
 * focus on (WCAG 2.4.3); a key added closes the menu, as a key chosen above does, and the chain stays open for the next.
 */
export const SortChainSection = ({
  chain,
  onSort,
  fields,
  open,
  onOpenChange,
  desk,
}: Omit<SortProps, 'drag'> & {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly desk: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  const lines = useRef<HTMLDivElement>(null);
  const focusAfter = useRef<FocusAfter | null>(null);
  useEffect(() => {
    const after = focusAfter.current;
    const root = lines.current;
    if (after === null || root === null) return;
    focusAfter.current = null;
    const target =
      after === 'fold'
        ? root.closest('[role="menu"]')?.querySelector<HTMLElement>('[data-menu-fold]')
        : root.querySelectorAll<HTMLElement>('[data-sort-remove]')[after];
    target?.focus();
  }, [chain]);
  const free = (keys: readonly SortKey[]): readonly SortKey[] =>
    keys.filter((key) => !chain.some((link) => link.key === key));
  const freeOwn = free(SORT_KEYS);
  const freeFields = fields.filter((field) => free([fieldColumnOf(field)]).length > 0);
  const add = (key: SortKey, glyph: WorkGlyphName): React.JSX.Element => (
    <WorkMenuItem
      key={key}
      mark={markOf(glyph)}
      onSelect={() => {
        onSort(withLast(chain, key));
      }}
    >
      {sortKeyWord(t, key, fields)}
    </WorkMenuItem>
  );
  return (
    <>
      <WorkMenuSeparator />
      <WorkMenuFold label={t('projects.toolbar.sortChain')} open={open} onOpenChange={onOpenChange}>
        <div ref={lines} className="contents">
          {chain.map((link, at) => {
            const place = at + 1;
            const way = wayOf(link.dir);
            const word = sortKeyWord(t, link.key, fields);
            return (
              // Keyed by its place, so a line whose key moves up keeps the focus where it was.
              <div key={place} data-sort-link="" className="flex items-center">
                <WorkMenuItem
                  keepsOpen
                  mark={
                    <span aria-hidden="true" className={PLACE_CLASSES}>
                      {place}
                    </span>
                  }
                  description={
                    <span className="inline-flex items-center gap-1">
                      <WorkGlyph name={way.glyph} size="xs" />
                      {t(way.label)}
                      <VisuallyHidden>. {t('projects.toolbar.sortTurn')}</VisuallyHidden>
                    </span>
                  }
                  onSelect={() => {
                    onSort(withTurned(chain, at));
                  }}
                >
                  {word}
                </WorkMenuItem>
                <WorkMenuIconItem
                  glyph="close"
                  data-sort-remove=""
                  label={t('projects.toolbar.sortRemove', { number: place, key: word })}
                  onSelect={() => {
                    focusAfter.current = focusAfterRemoving(at, chain.length);
                    onSort(withoutLink(chain, at));
                  }}
                />
              </div>
            );
          })}
        </div>
        {chain.length < TREE_SORTS_MAX ? (
          <WorkMenuSub glyph="plus" label={t('projects.toolbar.sortAdd')}>
            {freeOwn.map((key) => add(key, GLYPH_OF_KEY.get(key) ?? DAY_GLYPH))}
            {freeFields.length === 0 ? null : (
              <>
                <WorkMenuSeparator />
                <WorkMenuLabel>{t('projects.fieldViews.heading')}</WorkMenuLabel>
                {freeFields.map((field) => add(fieldColumnOf(field), glyphOf(field)))}
              </>
            )}
          </WorkMenuSub>
        ) : null}
        <WorkMenuNote>{t('projects.toolbar.sortMax')}</WorkMenuNote>
        {/* A phone draws no head to click. */}
        {desk ? <WorkMenuNote>{t('projects.toolbar.sortHint')}</WorkMenuNote> : null}
      </WorkMenuFold>
    </>
  );
};
