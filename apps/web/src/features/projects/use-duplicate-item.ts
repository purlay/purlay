/**
 * Duplicates an item of the project on screen (D-526): the copy is shown where it landed, right after the item, and said with what it
 * was made from and what was left out. The id a copy is asked for under is kept until it is known to be made, so pressing again
 * after an answer that was lost finds that copy and makes no second one. While one is on its way, the same press asks for nothing.
 */
import { useCallback, useRef } from 'react';
import {
  itemKeyOf,
  messageId,
  type MadeFromItemTemplate,
  type ProjectDetail,
  type SnapshotItem,
} from '@purlay/types';
import { useDescribeFailure } from '../../data/failure';
import { useI18n } from '../../i18n/i18n-provider';
import { systemClock } from '../../system-clock';
import { useWorkspace } from '../shell/workspace';
import { leftWords } from './item-templates/template-words';
import type { MadeItem, SaidOfMade } from './made-item';
import { duringChange } from './parts/last-changes';
import { useUndoable } from './parts/undoable';
import { requestDetail, useWorkToast } from './parts/work-toast';
import { useProjectsApi } from './projects-api';
import { useUnmake } from './unmake-item';
import type { WorkActions } from './views/project-views';

/** How long what was left out stays said: a sentence to read, not a word to see. */
const LEFT_OUT_MS = 12_000;

/** One copy asked for: the id it is under, and whether its answer is still awaited. */
interface Asked {
  readonly id: string;
  waits: boolean;
}

export const useDuplicateItem = (
  project: ProjectDetail | undefined,
  onMade: MadeItem['made'],
): NonNullable<WorkActions['duplicate']> => {
  const { t, locale } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const describe = useDescribeFailure();
  const { show } = useWorkToast();
  const { keep } = useUndoable();
  const unmake = useUnmake(project);
  const asked = useRef(new Map<string, Asked>());

  const saidOf = (from: SnapshotItem, { items, left }: MadeFromItemTemplate): SaidOfMade => {
    const [copy] = items;
    const keyOf = (number: number | null): string =>
      project === undefined || number === null ? '' : itemKeyOf(project.key, number);
    const [item, original] = [keyOf(copy?.number ?? null), keyOf(from.number)];
    const under = items.length - 1;
    const words =
      item === '' || original === ''
        ? t('projects.menu.duplicatedTitled', { title: from.title })
        : under > 0
          ? t('projects.menu.duplicatedUnder', { item, from: original, count: under })
          : t('projects.menu.duplicated', { item, from: original });
    const missed = leftWords(t, locale, left);
    return missed === null
      ? { message: words }
      : { title: words, message: missed, durationMs: LEFT_OUT_MS };
  };

  const duplicate = async (item: SnapshotItem, subItems: boolean): Promise<void> => {
    const press = `${item.id}:${String(subItems)}`;
    const before = asked.current.get(press);
    if (before?.waits === true) return;
    const ask: Asked = { id: before?.id ?? messageId(systemClock.now()), waits: true };
    asked.current.set(press, ask);
    await duringChange(async (change) => {
      let made: MadeFromItemTemplate;
      try {
        made = await api.duplicateWorkItem(workspace.id, item.id, { id: ask.id, subItems });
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
      const said = saidOf(item, made);
      await onMade(copy, said);
      change.end(() => {
        keep(said.title ?? said.message, () => unmake(copy, made.items));
      });
    });
  };

  // One function while the screen shows the project, as every action of it: the rows are memoised over them (D-369).
  const latest = useRef(duplicate);
  latest.current = duplicate;
  return useCallback((item, subItems) => {
    void latest.current(item, subItems);
  }, []);
};
