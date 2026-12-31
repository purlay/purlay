/**
 * A List column head that sorts (D-432, spec §4.1): a click sorts by the column alone, again turns it, a third time on the lone
 * sort is the manual order; Shift adds it to the chain or turns it there. Enter and Space on the focused head do the same, Shift
 * with them adding. The head stays the grid's own focus target (D-429), so the keys walk it as any head.
 *
 * The head is the grid's focus, keyboard and click target. Its words and arrow sit in a sort zone (`data-sort-zone`) that
 * fills the head but its own siblings, so the resize grip (plan PR 5b) can stand beside it inside the same `columnheader`.
 * The head menu's button stands over the box before the words (`HeadSlot`, #2245). Both stop their own clicks: neither is a
 * control of its own inside the head (D-433).
 *
 * Its look (review S13): sorted, the label in `ink` and the arrow before it in the type's place (#2245), and with two keys or
 * more the column's place as an 11 px tabular numeral after the arrow, never a superscript. The place is said in the head's name; `aria-sort` is on the first
 * key's head alone.
 */
import type { SortKey, TreeSort } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { WorkGlyph, type WorkGlyphName } from '../parts/work-glyph';
import { placeInChain } from './sort-chain';
import { headName } from './sort-words';

/** A head that takes the focus and sorts: the ring inside it, the pointer's and the press's grey on the head's band. */
const SORT_HEAD =
  'flex h-full min-w-0 cursor-pointer items-stretch select-none transition-colors duration-hover ease-standard hover:bg-table-hover hover:text-ink focus-visible:-outline-offset-focus active:bg-button-press';
/** The head's words and arrow: all of the head but what stands beside it. */
const SORT_ZONE = 'flex h-full min-w-0 flex-1 items-center gap-1';

/**
 * A head's column type (D-458): 14 px in the tertiary ink whether the head is sorted or hovered, 6 px from its words. Hidden
 * from a screen reader: the head's name is its column's.
 */
const HeadGlyph = ({ name }: { readonly name: WorkGlyphName }): React.JSX.Element => (
  <WorkGlyph name={name} size="head" className="mr-0-5 text-ink-tertiary" />
);

/**
 * The box before a head's words: its column's type, a sorted column's arrow in its place, and over either the button of the
 * head's menu, so that neither a hover nor a sort moves the words or cuts them (#2245). A finger's button fills the box,
 * which is then its 44 px: it shows in place of the type, and leaves a sorted column's arrow in sight.
 */
export const HeadSlot = ({
  glyph,
  chain,
  sortKey,
  menu,
}: {
  readonly glyph: WorkGlyphName;
  readonly chain?: TreeSort;
  readonly sortKey?: SortKey | undefined;
  readonly menu?: React.ReactNode;
}): React.JSX.Element => {
  const at = sortKey === undefined || chain === undefined ? null : placeInChain(chain, sortKey);
  const button = Boolean(menu);
  return (
    <span
      data-head-slot=""
      className={cn(
        'relative flex min-w-4 shrink-0 items-center',
        button && 'coarse:min-w-touch coarse:justify-center coarse:self-stretch',
      )}
    >
      {at === null ? (
        <span className={cn('flex', button && 'coarse:invisible')}>
          <HeadGlyph name={glyph} />
        </span>
      ) : (
        // Said by the head's name, so hidden from a reader.
        <span aria-hidden="true" data-sort-mark="" className="inline-flex items-center text-ink">
          <WorkGlyph name={at.link.dir === 'asc' ? 'arrow-up' : 'arrow-down'} size="xs" />
          {chain !== undefined && chain.length > 1 ? (
            <span className="text-door text-ink-secondary tabular-nums">{at.place}</span>
          ) : null}
        </span>
      )}
      {menu}
    </span>
  );
};

export interface SortHeadProps extends Omit<React.ComponentPropsWithoutRef<'div'>, 'onClick'> {
  readonly label: string;
  /** The column's type before its words (D-458): hidden from a screen reader, which hears the label alone. */
  readonly glyph: WorkGlyphName;
  readonly sortKey: SortKey;
  readonly chain: TreeSort;
  readonly colIndex: number;
  /** Asked with the key and whether the head adds to the chain (Shift) rather than sorts by the column alone. */
  readonly onSort: (key: SortKey, add: boolean) => void;
  /** The label's own classes: a person's column narrowed to its faces keeps its word out of sight. */
  readonly labelClassName?: string;
  /** The sort zone's own classes: its padding and where its words sit. */
  readonly zoneClassName?: string;
  /** The button of the head's menu, which stands over the box before its words (D-440). */
  readonly menu?: React.ReactNode;
  /** What stands beside the sort zone inside the head: its resize grip (D-440). */
  readonly children?: React.ReactNode;
}

export const SortHead = ({
  label,
  glyph,
  sortKey,
  chain,
  colIndex,
  onSort,
  labelClassName,
  zoneClassName,
  className,
  onKeyDown,
  menu,
  children,
  ...rest
}: SortHeadProps): React.JSX.Element => {
  const { t } = useI18n();
  const at = placeInChain(chain, sortKey);
  return (
    <div
      {...rest}
      role="columnheader"
      aria-colindex={colIndex}
      // Named in full: its label, and in a chain of two or more where it stands. The arrow and the numeral say it to the eye.
      aria-label={headName(t, label, chain, sortKey)}
      {...(at?.place === 1
        ? { 'aria-sort': at.link.dir === 'asc' ? 'ascending' : 'descending' }
        : {})}
      data-sorted={at === null ? undefined : ''}
      onClick={(event) => {
        // As from the keyboard, a chord is the screen's or the system's, never a sort; Shift alone adds.
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        onSort(sortKey, event.shiftKey);
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        // A key the head's owner took (Enter keeping a width in the width mode, D-440) is no sort.
        if (event.defaultPrevented) return;
        if (event.key !== 'Enter' && event.key !== ' ') return;
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        event.preventDefault();
        // A held key sorts once: a repeat would turn the column back and forth.
        if (event.repeat) return;
        onSort(sortKey, event.shiftKey);
      }}
      className={cn(SORT_HEAD, at !== null && 'text-ink', className)}
    >
      <div data-sort-zone="" className={cn(SORT_ZONE, zoneClassName)}>
        <HeadSlot glyph={glyph} chain={chain} sortKey={sortKey} menu={menu} />
        <span className={cn('truncate', labelClassName)}>{label}</span>
      </div>
      {children}
    </div>
  );
};
