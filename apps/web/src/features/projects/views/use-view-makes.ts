/** The ways a saved view comes to be: from the New view form, as a copy of another, and as a type from + View's menu. */
import { useCallback } from 'react';
import { messageId, type SavedViewReceived } from '@purlay/types';
import { codeOf } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { systemClock } from '../../../system-clock';
import { useWorkToast } from '../parts/work-toast';
import { madeViewWords } from './made-view-words';
import type { NewViewAnswer, NewViewAsk } from './new-view';
import { freeName, type BarView } from './saved-views';
import type { useSavedViewWrites } from './saved-views-query';
import type { ShippedViewKind } from './shipped-views';
import type { MadeView } from './use-made-view';
import { tooBigWords, type ViewRefusals } from './use-view-refusals';
import { isStandardId, nameOf } from './view-names';
import { definitionFits, definitionOf, type ViewState } from './view-state';

export interface ViewMakesInputs {
  readonly views: readonly BarView[];
  readonly viewOf: (id: string) => BarView | undefined;
  /** What is on screen, which a view made from the current one keeps. */
  readonly state: ViewState;
  readonly writes: Pick<ReturnType<typeof useSavedViewWrites>, 'create' | 'duplicate'>;
  readonly failed: ViewRefusals['failed'];
  readonly goTo: (id: string) => void;
  readonly setRenaming: (id: string) => void;
  readonly sayMade: MadeView['sayMade'];
}

export interface ViewMakes {
  readonly create: (ask: NewViewAsk) => Promise<NewViewAnswer>;
  readonly duplicate: (id: string) => Promise<void>;
  readonly make: (kind: ShippedViewKind) => void;
}

export const useViewMakes = ({
  views,
  viewOf,
  state,
  writes,
  failed,
  goTo,
  setRenaming,
  sayMade,
}: ViewMakesInputs): ViewMakes => {
  const { t } = useI18n();
  const { show } = useWorkToast();

  const create = useCallback(
    async (ask: NewViewAsk): Promise<NewViewAnswer> => {
      const definition = ask.fromCurrent
        ? definitionOf(state, ask.kind === 'list')
        : { v: 1 as const };
      // Over the bound the server would refuse it: the reason is said, nothing is cut to fit (spec §9.1).
      if (!definitionFits(definition)) return { kind: 'refused', why: t(tooBigWords(ask.kind)) };
      let made: SavedViewReceived;
      try {
        made = await writes.create({
          id: ask.id,
          name: ask.name,
          kind: ask.kind,
          visibility: ask.visibility,
          definition,
        });
      } catch (failure) {
        if (codeOf(failure) === 'SAVED_VIEW_NAME_TAKEN')
          return {
            kind: 'refused',
            why: t(
              ask.visibility === 'shared'
                ? 'projects.views.nameTakenShared'
                : 'projects.views.nameTaken',
            ),
          };
        failed(failure, ask.visibility);
        // Thrown, not answered: the form's button then shows Try again, and Created is never said for a view not made.
        throw failure;
      }
      // Left open for Create view to show Created: its form closes itself after that.
      show({ glyph: 'check', ...madeViewWords(t, ask, made) });
      goTo(made.id);
      return { kind: 'made', name: made.name };
    },
    [state, writes, t, failed, show, goTo],
  );

  /** A personal copy, put in rename: of a saved view by the server, of a standard view as a new plain view of its kind. */
  const duplicate = useCallback(
    async (id: string): Promise<void> => {
      const view = viewOf(id);
      const from = view?.name ?? nameOf(t, views, id);
      const mine = views.filter((each) => each.visibility === 'personal').map((each) => each.name);
      const name = freeName(
        (n) =>
          n === 1
            ? t('projects.views.copyName', { name: from })
            : t('projects.views.copyNameN', { name: from, n }),
        mine,
      );
      const made = messageId(systemClock.now());
      try {
        if (view !== undefined) await writes.duplicate(view.id, { id: made, name });
        else if (isStandardId(id))
          await writes.create({
            id: made,
            name,
            kind: id,
            visibility: 'personal',
            definition: { v: 1 },
          });
      } catch (failure) {
        failed(failure, 'personal');
        return;
      }
      goTo(made);
      setRenaming(made);
    },
    [viewOf, views, t, writes, failed, goTo, setRenaming],
  );

  /**
   * A view of a built type made from + View's menu (D-389): the person's own, plain, named for its type ("My board", then
   * "My board 2", so it never reads as the standard Board beside it), opened and put in rename; the toast says only the person
   * sees it, offers to share it, and says it again under the name the rename gives it.
   */
  const make = useCallback(
    (kind: ShippedViewKind): void => {
      const first = t(`projects.views.newName.${kind}`);
      const mine = views.filter((each) => each.visibility === 'personal').map((each) => each.name);
      const name = freeName(
        (n) => (n === 1 ? first : t('projects.views.newNameN', { name: first, n })),
        mine,
      );
      const made = messageId(systemClock.now());
      writes.create({ id: made, name, kind, visibility: 'personal', definition: { v: 1 } }).then(
        () => {
          sayMade(made, name);
          goTo(made);
          setRenaming(made);
        },
        (failure: unknown) => {
          failed(failure, 'personal');
        },
      );
    },
    [t, views, writes, sayMade, failed, goTo, setRenaming],
  );

  return { create, duplicate, make };
};
