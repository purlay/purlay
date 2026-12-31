/**
 * One band of a Board cut across its columns (D-542): the List's group head over it, then a well per column with the band's cards
 * in sight, each at the place worked out for it (`band-layout.ts`). Drawn again only for its own change: a scroll, a drag or a
 * change elsewhere on the Board leaves it as it is.
 */
import { memo, useLayoutEffect, useRef } from 'react';
import { lengthPx } from '@purlay/tokens';
import type { SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { laneHue } from './board-column-head';
import type { BoardBand } from './board-bands';
import type { BandSizes } from './band-layout';
import type { BoardLane } from './board-lanes';
import {
  COLUMN_DROP_RING,
  COLUMN_GROUND,
  COLUMN_HUE,
  COLUMN_WELL,
  COLUMN_WIDTH,
} from './column-hues';
import { GroupHeadParts, groupSpoken } from './group-head';
import { useHeadCalcs } from './group-calcs';
import type { SetPlace } from './group-lines';
import type { ProjectWork } from './project-views';
import type { BandWindow, DrawnBand, PlacedCard } from './use-band-window';

/** Where a carried card would land in this band: always its own, as a drag changes its column alone. */
export interface BandLanding {
  /** The column under the pointer. */
  readonly laneId: string;
  readonly at: number;
  readonly height: number;
}

export type RenderBandCard = (card: SnapshotItem, place: SetPlace) => React.ReactNode;

/** A card where it stands, its box measured for as long as it is drawn. */
const CardBox = ({
  itemId,
  top,
  watch,
  children,
}: {
  readonly itemId: string;
  readonly top: number;
  readonly watch: BandWindow['watch'];
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(
    () => (box.current === null ? undefined : watch(box.current, itemId)),
    [watch, itemId],
  );
  return (
    <div ref={box} className="absolute inset-x-2" style={{ top }}>
      {children}
    </div>
  );
};

const Cell = ({
  work,
  lane,
  label,
  cards,
  drawn,
  height,
  end,
  folded,
  landing,
  sizes,
  watch,
  renderCard,
}: {
  readonly work: ProjectWork;
  readonly lane: BoardLane;
  readonly label: string;
  readonly cards: readonly SnapshotItem[];
  readonly drawn: readonly PlacedCard[];
  /** How tall the band's wells are. */
  readonly height: number;
  /** Where one more card would start. */
  readonly end: number;
  readonly folded: boolean;
  readonly landing: BandLanding | null;
  readonly sizes: BandSizes;
  readonly watch: BandWindow['watch'];
  readonly renderCard: RenderBandCard;
}): React.JSX.Element => {
  const over = landing !== null;
  // A folded column takes the card without showing its place, as its strip does on a Board that nothing cuts.
  const place = folded ? null : landing;
  const room = place === null ? 0 : place.height + sizes.gap;
  // The gap opens before the first card drawn at or past the place, else after the last one.
  const next = place === null ? undefined : drawn.find(({ index }) => index >= place.at);
  return (
    <div
      data-board-cell={lane.id}
      {...(drawn.length === 0 ? {} : { role: 'list', 'aria-label': label })}
      className={cn(
        'relative transition-colors duration-hover ease-standard',
        folded ? 'w-11 shrink-0' : COLUMN_WIDTH,
        COLUMN_WELL,
        over ? cn(COLUMN_HUE[laneHue(work, lane)].drop, COLUMN_DROP_RING) : COLUMN_GROUND,
        // On a phone an empty well is as tall as a heading, not as the band's fullest: nothing to scroll past.
        cards.length === 0 && !over && 'max-phone:max-h-9',
      )}
      style={{ height: Math.max(height, place === null ? 0 : end + place.height + sizes.pad) }}
    >
      {drawn.map(({ card, top, index }) => (
        <CardBox
          key={card.id}
          itemId={card.id}
          top={place !== null && index >= place.at ? top + room : top}
          watch={watch}
        >
          {renderCard(card, { posInSet: index + 1, setSize: cards.length })}
        </CardBox>
      ))}
      {place === null ? null : (
        <div
          aria-hidden="true"
          data-board-landing=""
          className="absolute inset-x-2 rounded-2 border-check border-dashed border-drop-edge bg-accent-soft"
          style={{
            top: next?.top ?? end,
            height: place.height,
          }}
        />
      )}
    </div>
  );
};

export interface BandProps {
  readonly work: ProjectWork;
  readonly band: BoardBand;
  readonly drawn: DrawnBand;
  readonly lanes: readonly BoardLane[];
  readonly open: readonly boolean[];
  readonly landing: BandLanding | null;
  readonly sizes: BandSizes;
  /** How wide the part of the Board in sight is: its head's words stay in it however far the columns are scrolled. */
  readonly seen: number;
  readonly stop: boolean;
  readonly watch: BandWindow['watch'];
  /** Another function where a drawn card is to be drawn again. */
  readonly renderCard: RenderBandCard;
  readonly onFold: (fold: string, folded: boolean) => void;
  readonly onHeadKey: (fold: string, event: React.KeyboardEvent<HTMLElement>) => void;
  readonly onHeadFocus: (fold: string) => void;
  readonly headRef: (fold: string, element: HTMLElement | null) => void;
  /** The band goes away with the focus on its head. */
  readonly onHeadGone: (fold: string) => void;
}

export const Band = memo(function Band({
  work,
  band,
  drawn,
  lanes,
  open,
  landing,
  sizes,
  seen,
  stop,
  watch,
  renderCard,
  onFold,
  onHeadKey,
  onHeadFocus,
  headRef,
  onHeadGone,
}: BandProps): React.JSX.Element {
  const { t, format } = useI18n();
  const { line } = band;
  const calcs = useHeadCalcs(line.fold);
  const held = useRef<HTMLDivElement>(null);
  const { fold } = line;
  useLayoutEffect(() => {
    const head = held.current;
    return (): void => {
      // Before it leaves the page: the focus is still on it.
      if (head?.contains(document.activeElement) === true) onHeadGone(fold);
    };
  }, [fold, onHeadGone]);
  return (
    <section aria-label={line.title} data-board-band={line.fold}>
      <div
        ref={held}
        className="sticky z-raised bg-table-page pt-3"
        style={{ top: 'var(--board-heads, 0px)' }}
      >
        <div
          data-band-head=""
          className="group/band sticky left-2 flex h-11 items-center gap-3 pl-2"
          style={{ maxWidth: seen - 2 * lengthPx['space-2'] }}
        >
          <GroupHeadParts
            line={line}
            work={work}
            band
            said={groupSpoken(line, t, format.percent, calcs).slice(line.title.length)}
            button={{
              ref: (element) => {
                headRef(line.fold, element);
              },
              tabIndex: stop ? 0 : -1,
              'aria-expanded': line.expanded,
              onFocus: () => {
                onHeadFocus(line.fold);
              },
              onKeyDown: (event) => {
                onHeadKey(line.fold, event);
              },
              onClick: () => {
                onFold(line.fold, line.expanded);
              },
            }}
          />
        </div>
      </div>
      {!line.expanded ? null : (
        <div className="flex gap-3">
          {lanes.map((lane, column) => {
            const cards = band.cells[column] ?? [];
            return (
              <Cell
                key={lane.id}
                work={work}
                lane={lane}
                label={t('projects.board.column', {
                  status: `${line.title}, ${lane.name}`,
                  count: cards.length,
                })}
                cards={cards}
                drawn={drawn.cells[column] ?? []}
                height={drawn.body}
                end={drawn.ends[column] ?? sizes.pad}
                folded={open[column] !== true}
                landing={landing?.laneId === lane.id ? landing : null}
                sizes={sizes}
                watch={watch}
                renderCard={renderCard}
              />
            );
          })}
        </div>
      )}
    </section>
  );
});
