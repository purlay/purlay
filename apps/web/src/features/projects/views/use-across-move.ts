/**
 * One card moved to another band of a Board cut across (D-542), its column changed with it or not: shown there at once, sent as one
 * change of the item, and said with one Undo that puts all of it back. A refusal and a conflict are the screen's to say, as for
 * every move, and leave nothing of it.
 */
import { useRef } from 'react';
import { itemKeyOf, type SnapshotItem, type User } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useUndoable } from '../parts/undoable';
import { useWorkToast } from '../parts/work-toast';
import { usePutBack } from '../put-back';
import type { ChangeEnd, ProjectWork, WorkActions } from './project-views';
import { stepAcross, type BandMove, type Crossing } from './use-crossing';
import { useDoneMoment } from './use-done-moment';

/** To a band, with or without another column. */
interface AcrossTo {
  readonly lane: Crossing['lane'];
  readonly band: BandMove;
}

export type AcrossMove = (item: SnapshotItem, to: AcrossTo, then: (end: ChangeEnd) => void) => void;

export const useAcrossMove = (
  work: ProjectWork,
  actions: WorkActions,
  people: readonly User[],
  cardOf: (itemId: string) => HTMLElement | undefined,
): AcrossMove => {
  const { t, locale } = useI18n();
  const { show } = useWorkToast();
  const undoable = useUndoable();
  const putBack = usePutBack(work.project, actions);
  const done = useDoneMoment(work, cardOf);
  const latest = useRef(work);
  latest.current = work;
  return (item, to, then) => {
    const { project } = latest.current;
    const step = stepAcross({ t, locale, work: latest.current, people }, to)(item);
    // What it was to become is gone since, or it is so already: the card settles back.
    if (step.kind !== 'change') {
      then('refused');
      return;
    }
    const { shown, request, back, stays } = step;
    const status = project.statuses.find((each) => each.id === shown.statusId);
    if (status !== undefined) done.ask(item, status);
    const key = itemKeyOf(project.key, item.number);
    const said = {
      glyph: 'check',
      tag: `move:${item.id}`,
      message:
        to.lane === null
          ? t('projects.board.across.movedTo', { key, group: to.band.title })
          : t('projects.board.across.movedBoth', {
              key,
              column: to.lane.name,
              group: to.band.title,
            }),
    } as const;
    actions.change(item, shown, request, (end) => {
      then(end);
      if (end === 'refused') {
        done.forget(item.id);
        return;
      }
      if (end === 'accepted' && stays !== undefined) {
        show({ ...said, detail: t('projects.board.noUndoFormer') });
        return;
      }
      undoable.showTaken(end, said, () => putBack({ item, left: shown, back }));
    });
  };
};
