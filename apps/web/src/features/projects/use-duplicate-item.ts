/**
 * Duplicates an item of the project on screen (D-526): the copy is shown where it landed, right after the item, and said with what it
 * was made from and what was left out. The id a copy is asked for under is kept until it is known to be made, so pressing again
 * after an answer that was lost finds that copy and makes no second one; where that copy is in the trash by now, another is made. While one is on its way, the same press asks for nothing.
 */
import { useCallback, useRef } from 'react';
import {
  itemKeyOf,
  type MadeFromItemTemplate,
  type ProjectDetail,
  type SnapshotItem,
} from '@purlay/types';
import { useDescribeFailure } from '../../data/failure';
import { newId } from '../../data/server-time';
import { useI18n } from '../../i18n/i18n-provider';
import { useWorkspace } from '../shell/workspace';
import { leftWords } from './item-templates/template-words';
import type { MadeItem } from './made-item';
import { underFreeId } from './make-item';
import { followOwnWrites, timesMade } from './own-writes';
import { duringChange, type TakeBack } from './parts/last-changes';
import { useUndoable } from './parts/undoable';
import { requestDetail, useWorkToast } from './parts/work-toast';
import { useProjectsApi } from './projects-api';
import { useUnmake } from './unmake-item';
import type { WorkActions } from './views/project-views';

/** A copy's words: as it was made, and as what an Undo took back. */
interface SaidOfCopy {
  readonly title?: string;
  readonly message: string;
  readonly what: string;
}

/** One copy asked for: the id it is under, and whether its answer is still awaited. */
interface Asked {
  id: string;
  waits: boolean;
}

export const useDuplicateItem = (
  project: ProjectDetail | undefined,
  { listMade, open }: Pick<MadeItem, 'listMade'> & { readonly open: (itemId: string) => void },
): NonNullable<WorkActions['duplicate']> => {
  const { t, locale } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const describe = useDescribeFailure();
  const { show } = useWorkToast();
  const undoable = useUndoable();
  const unmake = useUnmake(project);
  const asked = useRef(new Map<string, Asked>());

  const saidOf = (from: SnapshotItem, { items, left }: MadeFromItemTemplate): SaidOfCopy => {
    const [copy] = items;
    const keyOf = (number: number | null): string =>
      project === undefined || number === null ? '' : itemKeyOf(project.key, number);
    const [item, original] = [keyOf(copy?.number ?? null), keyOf(from.number)];
    const under = items.length - 1;
    const [words, what] =
      item === '' || original === ''
        ? [
            t('projects.menu.duplicatedTitled', { title: from.title }),
            t('projects.menu.copyTitled', { title: from.title }),
          ]
        : under > 0
          ? [
              t('projects.menu.duplicatedUnder', { item, from: original, count: under }),
              t('projects.menu.copyUnder', { item, count: under }),
            ]
          : [
              t('projects.menu.duplicated', { item, from: original }),
              t('projects.menu.copy', { item }),
            ];
    const missed = leftWords(t, locale, left);
    return missed === null ? { message: words, what } : { title: words, message: missed, what };
  };

  const duplicate = async (item: SnapshotItem, subItems: boolean): Promise<void> => {
    const press = `${item.id}:${String(subItems)}`;
    const before = asked.current.get(press);
    if (before?.waits === true) return;
    const ask: Asked = { id: before?.id ?? newId(), waits: true };
    asked.current.set(press, ask);
    await duringChange(async (change) => {
      let made: MadeFromItemTemplate;
      try {
        made = await underFreeId(ask.id, async (id) => {
          ask.id = id;
          return await api.duplicateWorkItem(workspace.id, item.id, { id, subItems });
        });
      } catch (failure) {
        ask.waits = false;
        change.end();
        show({
          tone: 'error',
          message: `${t('projects.menu.duplicateFailed')} ${describe(failure)}`,
          ...requestDetail(t, failure),
        });
        return;
      }
      asked.current.delete(press);
      const [copy] = made.items;
      if (copy === undefined) {
        change.end();
        return;
      }
      const { what, ...said } = saidOf(item, made);
      try {
        await listMade([copy]);
      } finally {
        // It is made, whatever came of showing it.
        change.end(() => {
          const times = timesMade(made.items);
          const takeBack: TakeBack = () => unmake(copy, times);
          undoable.show(
            {
              glyph: 'check',
              ...said,
              firstActionLabel: t('projects.newProject.open'),
              onFirstAction: () => {
                open(copy.id);
              },
            },
            takeBack,
            what,
          );
          followOwnWrites(times, takeBack);
        });
      }
    });
  };

  // One function while the screen shows the project, as every action of it: the rows are memoised over them (D-369).
  const latest = useRef(duplicate);
  latest.current = duplicate;
  return useCallback((item, subItems) => {
    void latest.current(item, subItems);
  }, []);
};
