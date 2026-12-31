/**
 * What a card let go where a column and a band of a Board cut across meet (D-542) becomes: the column's value, the band's, or both,
 * and why it can be let go there, or not. Asked while the card is over the place and again as it is let go, of the items as they are
 * then, so what is said beforehand is what is done.
 */
import { useCallback, useMemo } from 'react';
import type { SnapshotItem, User } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { bandStep, type BandsAsked } from './band-value';
import type { BoardBand } from './board-bands';
import { laneTakesCards, type BoardLane } from './board-lanes';
import { bothSteps, type StepOf } from './bulk-steps';
import { laneStep } from './lane-steps';
import type { ProjectWork } from './project-views';
import type { BoardBands } from './use-board-bands';
import type { BoardColumns } from './use-board-columns';

/** A band a card is moved to: its name, and what each card takes of it. */
export interface BandMove {
  readonly fold: string;
  readonly title: string;
  readonly step: StepOf;
}

/** Another place than the card's own: the column, the band or both are others than those it stands in. */
export interface Crossing {
  readonly lane: BoardLane | null;
  readonly band: BandMove | null;
  /** Why no card may be let go here; none where one may. */
  readonly refusal: Refusal | null;
}

interface Refusal {
  readonly reason: string;
  /** The reason with the place it is of, as a whole sentence. */
  readonly said: string;
}

/** Where a card is held: a column and a band by their keys, and the cards that go with it, it among them. */
interface HeldAt {
  readonly laneId: string | null;
  readonly fold: string | null;
  readonly together: readonly SnapshotItem[] | null;
}

export interface Crossings {
  /** The place held over; `null` over none, and over the card's own. */
  readonly crossingOf: (item: SnapshotItem, at: HeldAt) => Crossing | null;
  /** What each card takes of the place. */
  readonly stepOf: (to: Pick<Crossing, 'lane' | 'band'>) => StepOf;
  /** The band as a place to move a card to. */
  readonly bandMoveOf: (band: BoardBand) => BandMove;
  /** What the bands' values are read against; none where the view does not cut the Board across. */
  readonly asked: BandsAsked | null;
}

/** A change of many items carries one field's value each (D-511): two at once would be two changes, and half of it could fail. */
const FIELDS_AT_ONCE = 1;

const NOTHING: StepOf = () => ({ kind: 'skip' });

export const useCrossings = ({
  work,
  people,
  columns: { lanes, laneOf },
  bands,
}: {
  readonly work: ProjectWork;
  readonly people: readonly User[];
  readonly columns: Pick<BoardColumns, 'lanes' | 'laneOf'>;
  readonly bands: BoardBands | null;
}): Crossings => {
  const { t, locale } = useI18n();
  const grouping = bands?.grouping ?? null;
  const asked = useMemo(
    () => (grouping === null ? null : { t, locale, work, people, grouping }),
    [grouping, t, locale, work, people],
  );
  const bandMoveOf = useCallback(
    (band: BoardBand): BandMove => {
      const { fold, title } = band.line;
      if (asked === null) return { fold, title, step: NOTHING };
      const takes = bandStep(asked, band.id);
      // Made once for all the cards asked: a place looked up for each of many would go through every card for each.
      let there: ReadonlySet<string> | null = null;
      const step: StepOf = (item) => {
        there ??= new Set(band.cells.flat().map((card) => card.id));
        return there.has(item.id) ? { kind: 'skip' } : takes(item);
      };
      return { fold, title, step };
    },
    [asked],
  );
  const stepOf = useCallback(
    (to: Pick<Crossing, 'lane' | 'band'>): StepOf => stepAcross({ t, locale, work, people }, to),
    [t, locale, work, people],
  );
  const crossingOf = useCallback(
    (item: SnapshotItem, { laneId, fold, together }: HeldAt): Crossing | null => {
      const to = bands?.bands.find((each) => each.line.fold === fold);
      const over = lanes.find((each) => each.id === laneId);
      if (over === undefined || to === undefined) return null;
      // A folded band shows no column to let a card go in: it takes its own value alone.
      const inLane = (card: SnapshotItem): boolean => !to.line.expanded || laneOf(card) === over.id;
      const there = new Set(to.cells.flat().map((card) => card.id));
      const inBand = (card: SnapshotItem): boolean => there.has(card.id);
      // Over the held card's own place all of them are put back, wherever the others stand.
      if (inLane(item) && inBand(item)) return null;
      const cards = together ?? [item];
      // Named where any of the cards is not in it yet: each takes what it lacks.
      const lane = cards.every(inLane) ? null : over;
      const band = cards.every(inBand) ? null : bandMoveOf(to);
      const cantGo = (reason: string): Crossing => ({
        lane,
        band,
        refusal: {
          reason,
          said: t('projects.board.across.cantGo', {
            group: band === null ? over.name : band.title,
            reason,
          }),
        },
      });
      if (!work.rights.edit) return cantGo(t('projects.board.across.readOnly'));
      if (lane !== null && !laneTakesCards(lane)) return cantGo(t('projects.board.across.former'));
      const step = stepOf({ lane, band });
      const steps = cards.map(step);
      // Of many, those that cannot go are named as they are left out: only where nothing would be written is the place refused.
      const refused = steps.find((each) => each.kind === 'refuse');
      if (refused !== undefined && !steps.some((each) => each.kind === 'change'))
        return cantGo(refused.reason);
      const tooMany =
        together !== null &&
        steps.some(
          (each) =>
            each.kind === 'change' &&
            Object.keys(each.request.fieldValues ?? {}).length > FIELDS_AT_ONCE,
        );
      return tooMany ? cantGo(t('projects.board.across.oneField')) : { lane, band, refusal: null };
    },
    [bands, lanes, laneOf, bandMoveOf, stepOf, work.rights.edit, t],
  );
  return useMemo(
    () => ({ crossingOf, stepOf, bandMoveOf, asked }),
    [crossingOf, stepOf, bandMoveOf, asked],
  );
};

/** What each card takes of the place it is moved to, as one change. */
export const stepAcross = (
  asked: Parameters<typeof laneStep>[0],
  { lane, band }: Pick<Crossing, 'lane' | 'band'>,
): StepOf =>
  bothSteps(lane === null ? NOTHING : laneStep(asked, lane), band === null ? NOTHING : band.step);
