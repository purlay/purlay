/** One of the Templates window's templates opened (D-516), to be changed or to be replaced with an item: read whole first. */
import { useState } from 'react';
import type { ItemTemplate, ItemTemplateSummary, SnapshotItem } from '@purlay/types';
import { codeOf, useDescribeFailure } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { useSession } from '../../session/session';
import { useWorkspace } from '../../shell/workspace';
import { requestDetail, useWorkToast } from '../parts/work-toast';
import { useProjectsApi } from '../projects-api';
import { useItemTemplateList, useReadItemTemplate } from './item-templates-query';
import { EDIT_TEMPLATE } from './template-fields';

/** One to be replaced, and the item to replace it with. */
interface Replacing {
  readonly template: ItemTemplate;
  readonly by: SnapshotItem;
  /** Whether the item has a description, which its row does not say. */
  readonly described: boolean;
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
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const describe = useDescribeFailure();
  const { show } = useWorkToast();
  const { user } = useSession();
  const list = useItemTemplateList(projectId);
  const readOne = useReadItemTemplate(projectId);
  const [reading, setReading] = useState<string | null>(null);
  const [replacing, setReplacing] = useState<Replacing | null>(null);
  /** Read whole first: what is changed, or goes, is what the template holds now. */
  const open = async ({ id }: ItemTemplateSummary, by: SnapshotItem | null): Promise<void> => {
    setReading(id);
    try {
      if (by === null) {
        edit(await readOne(id));
        return;
      }
      const [template, item] = await Promise.all([readOne(id), api.workItem(workspace.id, by.id)]);
      setReplacing({ template, by, described: item.body.trim() !== '' });
    } catch (failure) {
      const gone = codeOf(failure) === 'ITEM_TEMPLATE_NOT_FOUND';
      if (gone) {
        EDIT_TEMPLATE.words.drop(user.id, id);
        await list.readAgain();
      }
      show({
        tone: 'error',
        message: gone
          ? t('projects.itemTemplates.deletedAlready')
          : `${t('projects.itemTemplates.failed')}. ${describe(failure)}`,
        ...requestDetail(t, failure),
      });
    } finally {
      setReading(null);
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
