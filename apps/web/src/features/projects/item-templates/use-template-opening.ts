/** One of the Templates window's templates opened (D-516), to be changed or to be replaced with an item: read whole first. */
import { useEffect, useRef, useState } from 'react';
import type { ItemTemplate, ItemTemplateSummary, SnapshotItem } from '@purlay/types';
import { codeOf, useDescribeFailure } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { useSession } from '../../session/session';
import { requestDetail, useWorkToast } from '../parts/work-toast';
import { useItemTemplateList, useReadItemTemplate } from './item-templates-query';
import { EDIT_TEMPLATE } from './template-fields';
import { useItemToKeep, type ItemToKeep } from './use-item-to-keep';

/** One to be replaced, and the item to replace it with. */
interface Replacing {
  readonly template: ItemTemplate;
  readonly by: ItemToKeep;
}

export interface TemplateOpening {
  /** The one being read. */
  readonly reading: string | null;
  readonly replacing: Replacing | null;
  /** With an item, to be replaced by it. */
  readonly open: (template: ItemTemplateSummary, by: SnapshotItem | null) => Promise<void>;
  readonly notReplaced: () => void;
}

export const useTemplateOpening = (
  projectId: string,
  edit: (template: ItemTemplate) => void,
): TemplateOpening => {
  const { t } = useI18n();
  const itemToKeep = useItemToKeep(projectId);
  const describe = useDescribeFailure();
  const { show } = useWorkToast();
  const { user } = useSession();
  const list = useItemTemplateList(projectId);
  const readOne = useReadItemTemplate(projectId);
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
  /** Read whole first: what is changed, or goes, is what the template holds now. */
  const open = async ({ id }: ItemTemplateSummary, by: SnapshotItem | null): Promise<void> => {
    latest.current += 1;
    const turn = latest.current;
    const superseded = (): boolean => turn !== latest.current;
    setReading(id);
    try {
      if (by === null) {
        const template = await readOne(id);
        if (!superseded()) edit(template);
        return;
      }
      const [template, comes] = await Promise.all([readOne(id), itemToKeep(by.id)]);
      if (!superseded()) setReplacing({ template, by: comes });
    } catch (failure) {
      if (superseded()) return;
      const gone = codeOf(failure) === 'ITEM_TEMPLATE_NOT_FOUND';
      if (gone) {
        EDIT_TEMPLATE.words.drop(user.id, id);
        await list.readAgain();
      }
      show({
        tone: 'error',
        message: gone
          ? t('projects.itemTemplates.deletedAlready')
          : `${t('projects.itemTemplates.openFailed')}. ${describe(failure)}`,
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
