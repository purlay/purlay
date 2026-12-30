/** The sorts a column's menu offers: A to Z, Z to A, and, in a sort by several columns, joining, turning and leaving it. */
import type { SortKey, TreeSort } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { WorkMenuItem } from '../parts/work-menu';
import { headSort, placeInChain } from './sort-chain';

/** Add to the sort, or Flip in it: a chain of three takes no fourth, and says why. */
const SortAdd = ({
  chain,
  sortKey,
  onSort,
}: {
  readonly chain: TreeSort;
  readonly sortKey: SortKey;
  readonly onSort: (chain: TreeSort) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const asked = headSort(chain, sortKey, true);
  const inChain = placeInChain(chain, sortKey) !== null;
  return (
    <WorkMenuItem
      glyph={inChain ? 'sort' : 'plus'}
      disabled={'full' in asked}
      {...('full' in asked ? { description: t('projects.list.sortFull') } : {})}
      onSelect={() => {
        if ('chain' in asked) onSort(asked.chain);
      }}
    >
      {t(inChain ? 'projects.list.headMenuSortFlip' : 'projects.list.headMenuSortAdd')}
    </WorkMenuItem>
  );
};

export const ColumnSortItems = ({
  chain,
  sortKey,
  onSort,
}: {
  readonly chain: TreeSort;
  readonly sortKey: SortKey;
  readonly onSort: (chain: TreeSort) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const sorted = placeInChain(chain, sortKey) !== null;
  return (
    <>
      <WorkMenuItem
        glyph="arrow-up"
        onSelect={() => {
          onSort([{ key: sortKey, dir: 'asc' }]);
        }}
      >
        {t('projects.list.headMenuSortAsc')}
      </WorkMenuItem>
      <WorkMenuItem
        glyph="arrow-down"
        onSelect={() => {
          onSort([{ key: sortKey, dir: 'desc' }]);
        }}
      >
        {t('projects.list.headMenuSortDesc')}
      </WorkMenuItem>
      {/* A chain of others: this column joins it, or turns where it stands in it. Alone, the two above say it all. */}
      {chain.length === 0 || (chain.length === 1 && sorted) ? null : (
        <SortAdd chain={chain} sortKey={sortKey} onSort={onSort} />
      )}
      {!sorted ? null : (
        <WorkMenuItem
          glyph="close"
          onSelect={() => {
            onSort(chain.filter((link) => link.key !== sortKey));
          }}
        >
          {t('projects.list.headMenuSortRemove')}
        </WorkMenuItem>
      )}
    </>
  );
};
