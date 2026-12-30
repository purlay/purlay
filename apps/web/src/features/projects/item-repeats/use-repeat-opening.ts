/** One of the project's repeats opened from their window (D-521), to be changed or to have its copy replaced: read whole first. */
import { useEffect, useRef, useState } from 'react';
import type { ItemRepeat, SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkspace } from '../../shell/workspace';
import { requestDetail, useWorkToast } from '../parts/work-toast';
import { useDescribeWorkFailure, useProjectsApi } from '../projects-api';
import type { ListedReads } from './repeats-query';

/** One whose copy is to be replaced, and the item to replace it with. */
interface Replacing {
  readonly repeat: ItemRepeat;
  readonly by: SnapshotItem;
  /** Whether the item has a description, which its row does not say. */
  readonly described: boolean;
  /** When the item was made, which its days are counted from where it has no start. */
  readonly itemMadeAt: string;
}

export interface RepeatOpening {
  /** The one being read. */
  readonly reading: string | null;
  readonly replacing: Replacing | null;
  /** With an item, to have its copy replaced by it. */
  readonly open: (
    repeat: { readonly id: string; readonly title: string },
    by: SnapshotItem | null,
  ) => Promise<void>;
  readonly notReplaced: () => void;
}

export const useRepeatOpening = (
  { readOne }: ListedReads,
  edit: (repeat: ItemRepeat) => void,
): RepeatOpening => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const describe = useDescribeWorkFailure();
  const { show } = useWorkToast();
  const [reading, setReading] = useState<string | null>(null);
  const [replacing, setReplacing] = useState<Replacing | null>(null);
  // The last one asked for: an answer that comes after another was, or after the window was left, does nothing.
  const latest = useRef(0);
  useEffect(
    () => (): void => {
      latest.current += 1;
    },
    [],
  );
  const open: RepeatOpening['open'] = async ({ id, title }, by) => {
    latest.current += 1;
    const turn = latest.current;
    const superseded = (): boolean => turn !== latest.current;
    setReading(id);
    try {
      const [repeat, item] = await Promise.all([
        readOne(id),
        by === null ? null : api.workItem(workspace.id, by.id),
      ]);
      if (superseded()) return;
      if (repeat === null)
        show({ tone: 'error', message: t('projects.itemRepeats.list.gone', { title }) });
      else if (by === null || item === null) edit(repeat);
      else
        setReplacing({
          repeat,
          by,
          described: item.body.trim() !== '',
          itemMadeAt: item.createdAt,
        });
    } catch (failure) {
      if (superseded()) return;
      show({
        tone: 'error',
        message: `${t('projects.itemRepeats.readFailed')}. ${describe(failure)}`,
        ...requestDetail(t, failure),
      });
    } finally {
      if (!superseded()) setReading(null);
    }
  };
  return {
    reading,
    replacing,
    open,
    notReplaced: (): void => {
      setReplacing(null);
    },
  };
};
