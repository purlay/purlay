/**
 * The Board cut across its columns (D-542): the columns' heads once, held at the top of the Board's own scroller while its bands
 * go by under them, each band under the List's group head (`board-band.tsx`). Only what is in sight is drawn
 * (`use-band-window.ts`).
 */
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { lengthPx } from '@purlay/tokens';
import type { SavedViewDensity, SnapshotItem } from '@purlay/types';
import type { BoardBand } from './board-bands';
import { Band, type BandLanding, type RenderBandCard } from './board-band';
import { keptUnder, type BoardElements } from './board-elements';
import type { BandsAsked } from './band-value';
import type { HeldOver } from './held-over';
import { HiddenLanes } from './board-hidden-lanes';
import { LaneHeads } from './board-lane-heads';
import { useMadeHere } from './board-made-here';
import { CARD_GAP_PX, useCardGuess } from './card-heights';
import type { ColumnChange } from './column-change';
import { GroupCalcs, useGroupCalcs } from './group-calcs';
import { useCalcColumns } from './use-calc-columns';
import { useFieldColumns } from './use-list-columns';
import type { ProjectWork, WorkActions } from './project-views';
import type { BandSizes } from './band-layout';
import { useBandWindow } from './use-band-window';
import type { BoardBands } from './use-board-bands';
import type { BoardColumns } from './use-board-columns';
import type { LanesChange } from './use-lanes-change';

/** A band's head: 44, and 12 over it. */
const HEAD_PX = lengthPx['space-11'] + lengthPx['space-3'];
const GAP_PX = lengthPx['space-3'];

/** What a scroller shows beside its bands: how tall the held heads are, and how wide it is. */
const useSeen = (
  scroller: React.RefObject<HTMLElement | null>,
  heads: React.RefObject<HTMLElement | null>,
): { readonly covered: number; readonly wide: number } => {
  const [seen, setSeen] = useState({ covered: 0, wide: 0 });
  useLayoutEffect(() => {
    const [box, row] = [scroller.current, heads.current];
    if (box === null || row === null) return;
    const read = (): void => {
      const next = { covered: row.offsetHeight, wide: box.clientWidth };
      // What the keys go to stands clear of the held heads.
      box.style.scrollPaddingTop = `${String(next.covered)}px`;
      setSeen((was) => (was.covered === next.covered && was.wide === next.wide ? was : next));
    };
    // The window holds what is seen still (`use-band-window.ts`): the browser doing it too would move it twice.
    box.style.overflowAnchor = 'none';
    read();
    const sized = new ResizeObserver(read);
    sized.observe(box);
    sized.observe(row);
    return (): void => {
      sized.disconnect();
      box.style.scrollPaddingTop = '';
      box.style.overflowAnchor = '';
    };
  }, [scroller, heads]);
  return seen;
};

/** What each band's head sums: what the List's says unasked, as a Board has no columns of values to choose others under. */
const useBandCalcs = (
  work: ProjectWork,
  groups: BoardBands['groups'],
): ReturnType<typeof useGroupCalcs> => {
  const fieldColumns = useFieldColumns(work.fields);
  const keys = useMemo(() => [...fieldColumns.keys()], [fieldColumns]);
  return useGroupCalcs(
    groups,
    work.project,
    useCalcColumns(keys, fieldColumns, work.labels, undefined),
  );
};

/** Where the carried card would land in the band it is held over; the pointer's card says itself why it can't. */
const useLanding = (over: HeldOver | null): BandLanding | null => {
  const { laneId = null, at = 0, height = 0, refusal = null, byKeys = false } = over ?? {};
  // The same object while it says the same: a move of the pointer draws no band again.
  return useMemo(
    () =>
      laneId === null || (refusal !== null && !byKeys)
        ? null
        : { laneId, at, height, refusal, byKeys },
    [laneId, at, height, refusal, byKeys],
  );
};

/** A band gone with the focus on its head hands it to the head now in its place, or to the last. Answers what a band says going. */
const useHeadsGone = (
  bands: readonly BoardBand[],
  heads: BoardElements['heads'],
): ((fold: string) => void) => {
  const gone = useRef<string | null>(null);
  const last = useRef(bands);
  useLayoutEffect(() => {
    const was = last.current;
    last.current = bands;
    const fold = gone.current;
    gone.current = null;
    if (fold === null) return;
    const at = was.findIndex((band) => band.line.fold === fold);
    const next = bands[Math.min(at, bands.length - 1)];
    if (next !== undefined) heads.current.get(next.line.fold)?.focus();
  }, [bands, heads]);
  return useCallback((fold) => {
    gone.current = fold;
  }, []);
};

interface BandsRowProps {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly columns: BoardColumns;
  readonly bands: BoardBands;
  readonly elements: BoardElements;
  readonly lanesChange: LanesChange;
  readonly hides: boolean;
  readonly phone: boolean;
  readonly density: SavedViewDensity;
  readonly hidden: ReadonlySet<string> | undefined;
  /** Where a carried card is held; none over its own place. */
  readonly over: HeldOver | null;
  readonly asked: BandsAsked | null;
  readonly holdsValues: (card: SnapshotItem) => boolean;
  readonly wipRow: boolean;
  readonly change: (statusId: string, change: ColumnChange) => void;
  readonly onFold: (laneId: string, to: boolean) => void;
  readonly renderCard: RenderBandCard;
  readonly kept: ReadonlySet<string>;
  readonly order: unknown;
  /** The band whose head is the Board's one tab stop, where no card is. */
  readonly stop: string | null;
  readonly onHeadKey: (fold: string, event: React.KeyboardEvent<HTMLElement>) => void;
  readonly onHeadFocus: (fold: string) => void;
}

export const BandsRow = ({
  work,
  actions,
  columns,
  bands: { groups, bands, open, fold },
  elements,
  lanesChange,
  hides,
  phone,
  density,
  hidden,
  over,
  asked,
  holdsValues,
  wipRow,
  change,
  onFold,
  renderCard,
  kept,
  order,
  stop,
  onHeadKey,
  onHeadFocus,
}: BandsRowProps): React.JSX.Element => {
  const { lanes, collapsed } = columns;
  const heads = useRef<HTMLDivElement>(null);
  const made = useMadeHere(work, actions);
  const calcs = useBandCalcs(work, groups);
  // Read off the row, which is there before the effects below: the Board's own ref is set after them as it is first drawn.
  const scroller = useRef<HTMLElement | null>(null);
  const { covered, wide } = useSeen(scroller, heads);
  const sizes = useMemo(
    (): BandSizes => ({
      head: HEAD_PX,
      pad: lengthPx['space-2'],
      gap: CARD_GAP_PX[density],
      empty: lengthPx['space-9'],
    }),
    [density],
  );
  const guess = useCardGuess(density, holdsValues, hidden);
  const { drawn, watch } = useBandWindow({
    scroller,
    bands,
    open,
    guess,
    sizes,
    covered,
    kept,
    order,
  });
  const headRef = useCallback(
    (bandFold: string, element: HTMLElement | null) => {
      keptUnder(elements.heads, bandFold)(element);
    },
    [elements],
  );
  const foldOne = useCallback(
    (bandFold: string, to: boolean) => {
      fold([bandFold], to);
    },
    [fold],
  );
  const onHeadGone = useHeadsGone(bands, elements.heads);
  const landing = useLanding(over);
  const openColumn = phone ? lengthPx['size-board-column-narrow'] : lengthPx['size-board-column'];
  const least =
    lanes.reduce(
      (sum, lane) => sum + (collapsed.has(lane.id) ? lengthPx['space-11'] : openColumn),
      0,
    ) +
    GAP_PX * (lanes.length - 1);
  return (
    <div
      ref={(element) => {
        scroller.current = element?.parentElement ?? null;
      }}
      data-board-row=""
      className="flex min-w-full items-start gap-3"
    >
      <div
        className="flex-1 [&_[data-board-card]]:scroll-mt-16 [&_[data-board-card]]:scroll-mb-2"
        // A card the keys go to stands clear of the band's head held over it too: its height, and a little.
        style={{ minWidth: least, '--board-heads': `${String(covered)}px` } as React.CSSProperties}
      >
        <LaneHeads
          ref={heads}
          work={work}
          columns={columns}
          elements={elements}
          lanesChange={lanesChange}
          hides={hides}
          wipRow={wipRow}
          change={change}
          onFold={onFold}
          onMade={made.onMade}
        />
        <GroupCalcs value={calcs}>
          {bands.map((band, index) => {
            const placed = drawn[index];
            return placed === undefined ? null : (
              <Band
                key={band.line.fold}
                work={work}
                band={band}
                drawn={placed}
                lanes={lanes}
                open={open}
                landing={band.line.fold === over?.fold ? landing : null}
                asked={asked}
                onMade={made.onMade}
                sizes={sizes}
                seen={wide}
                stop={stop === band.line.fold}
                watch={watch}
                renderCard={renderCard}
                onFold={foldOne}
                onHeadKey={onHeadKey}
                onHeadFocus={onHeadFocus}
                headRef={headRef}
                onHeadGone={onHeadGone}
              />
            );
          })}
        </GroupCalcs>
        {made.reveal}
      </div>
      {lanesChange.hidden.length === 0 ? null : (
        <HiddenLanes
          held
          ref={lanesChange.control}
          work={work}
          lanes={lanesChange.hidden}
          onShow={(lane) => {
            lanesChange.asked.current = (): void => {
              lanesChange.show(lane);
            };
          }}
          onShowAll={() => {
            lanesChange.asked.current = lanesChange.showHidden;
          }}
          onCloseAutoFocus={lanesChange.onMenuClosed}
        />
      )}
    </div>
  );
};
