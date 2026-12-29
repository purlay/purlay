/**
 * The Blocked and Blocks chips (plan G2.6, design §6.29, G2 design §2): plain spans of the pill's fixed height, never focusable
 * and hidden from a screen reader, which hears the row's one sentence instead (`blockedSentence`). Blocked is the approved
 * red pill with a lock; Blocks a quieter outline with an arrow to a bar, a fact rather than a problem. One tooltip for a whole
 * List or Board (`BlockedTip`) names the first open blockers when the pointer rests on a Blocked chip: no tooltip per row.
 */
import { lengthPx } from '@purlay/tokens';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Translate } from '../../../i18n/types';
import { cn } from '../../../ui/cn';
import { blockerWords, type BlockedEntry } from '../blocking';
import { WorkGlyph } from './work-glyph';

const CHIP =
  'inline-flex h-pill-sm shrink-0 cursor-default items-center gap-1 rounded-chip pr-1-75 pl-2 text-fine font-medium whitespace-nowrap';
/** The List's quiet look (D-458): the glyph and its words in their ink, no tint and no edge, so a row's one capsule is its status. */
const PLAIN =
  'inline-flex h-pill-sm shrink-0 cursor-default items-center gap-1 text-fine font-medium whitespace-nowrap';

/** The data attribute a Blocked chip carries its item's id in, which the one tooltip reads. */
const TIP_ATTRIBUTE = 'data-blocked-tip';

/** "Blocked", and "Blocked 2" with more than one open blocker. */
export const BlockedChip = ({
  itemId,
  count,
  short = false,
  plain = false,
  className,
}: {
  readonly itemId: string;
  readonly count: number;
  /** Its lock and its count alone, where a compact card has no room for the word (Board design v1). */
  readonly short?: boolean;
  /** The List's quiet look: no tint and no edge (D-458). */
  readonly plain?: boolean;
  readonly className?: string;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  return (
    <span
      aria-hidden="true"
      {...{ [TIP_ATTRIBUTE]: itemId }}
      data-chip="blocked"
      className={cn(
        plain
          ? cn(PLAIN, 'text-pill-red-ink')
          : cn(
              CHIP,
              'bg-pill-red-bg text-pill-red-ink inset-ring inset-ring-pill-red-edge',
              short && 'px-1',
            ),
        className,
      )}
    >
      <WorkGlyph name="lock" size="xs" />
      {short ? null : t('projects.chip.blocked')}
      {count > 1 ? (
        <span className="pl-0-5 font-semibold tabular-nums">{format.number(count)}</span>
      ) : null}
    </span>
  );
};

/** "Blocks n": how many open items wait on this one. */
export const BlocksChip = ({
  count,
  short = false,
  plain = false,
  className,
}: {
  readonly count: number;
  /** Its glyph and its count alone, on a compact card. */
  readonly short?: boolean;
  /** The List's quiet look: no edge, the tertiary ink (D-458). */
  readonly plain?: boolean;
  readonly className?: string;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  return (
    <span
      aria-hidden="true"
      data-chip="blocks"
      className={cn(
        plain
          ? cn(PLAIN, 'font-normal text-ink-tertiary')
          : cn(CHIP, 'text-ink-secondary inset-ring inset-ring-pill-neutral-edge', short && 'px-1'),
        className,
      )}
    >
      <WorkGlyph name="blocks" size="xs" />
      {short ? null : t('projects.chip.blocks')}
      <span className={cn('pl-0-5 tabular-nums', !plain && 'font-semibold')}>
        {format.number(count)}
      </span>
    </span>
  );
};

/** The row's one sentence for a screen reader: what blocks it first, and how many more. */
export const blockedSentence = (t: Translate, firstBlocker: string, count: number): string =>
  count > 1
    ? t('projects.chip.nameMore', { name: firstBlocker, count: count - 1 })
    : t('projects.chip.name', { name: firstBlocker });

/** "Blocks n open items", for a screen reader. */
export const blocksSentence = (t: Translate, count: number): string =>
  t('projects.chip.blocksName', { count });

interface Shown {
  readonly entry: BlockedEntry;
  readonly left: number;
  readonly top: number;
}

/**
 * The one tooltip of a List or a Board: it listens at the root for the pointer coming over a Blocked chip and names that item's
 * first open blockers under it, built only when shown. Touch has none: the panel lists the blockers.
 */
export const BlockedTip = ({
  root,
  entryOf,
}: {
  readonly root: { readonly current: HTMLElement | null };
  readonly entryOf: (itemId: string) => BlockedEntry | undefined;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const [shown, setShown] = useState<Shown | null>(null);
  const latest = useRef(entryOf);
  latest.current = entryOf;
  useEffect(() => {
    const element = root.current;
    if (element === null) return;
    const over = (event: PointerEvent): void => {
      if (event.pointerType === 'touch') return;
      const chip =
        event.target instanceof Element ? event.target.closest(`[${TIP_ATTRIBUTE}]`) : null;
      const itemId = chip?.getAttribute(TIP_ATTRIBUTE) ?? null;
      const entry = itemId === null ? undefined : latest.current(itemId);
      if (chip === null || entry === undefined) {
        setShown(null);
        return;
      }
      const box = chip.getBoundingClientRect();
      setShown({ entry, left: box.left, top: box.bottom + TIP_GAP });
    };
    const leave = (): void => {
      setShown(null);
    };
    element.addEventListener('pointerover', over);
    element.addEventListener('pointerleave', leave);
    element.addEventListener('scroll', leave, { capture: true, passive: true });
    return (): void => {
      element.removeEventListener('pointerover', over);
      element.removeEventListener('pointerleave', leave);
      element.removeEventListener('scroll', leave, { capture: true });
    };
  }, [root]);
  if (shown === null) return null;
  const more = shown.entry.count - shown.entry.names.length;
  return (
    <div
      aria-hidden="true"
      data-blocked-tooltip=""
      className="pointer-events-none fixed z-popover flex max-w-tip flex-col gap-0-5 rounded-row card-edge-forced bg-toast-bg px-3 py-2 text-fine text-toast-ink shadow-float"
      style={{ left: shown.left, top: shown.top }}
    >
      <span className="text-toast-ink-muted">{t('projects.chip.tipTitle')}</span>
      {shown.entry.names.map((name) => (
        <span key={name.id} className="truncate">
          {blockerWords(name)}
        </span>
      ))}
      {more > 0 ? (
        <span className="text-toast-ink-muted">{t('projects.chip.tipMore', { count: more })}</span>
      ) : null}
    </div>
  );
};

/** The gap between a chip and its tooltip. */
const TIP_GAP = lengthPx['space-1'];
