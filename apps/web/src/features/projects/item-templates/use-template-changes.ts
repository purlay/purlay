/** The writes of the Templates window (D-516): each shown at once or as it is answered, and a refusal read again and said. */
import { useRef } from 'react';
import type { ItemTemplate, ItemTemplateSummary, UpdateItemTemplateRequest } from '@purlay/types';
import { codeOf } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkspace } from '../../shell/workspace';
import { requestDetail, useWorkToast } from '../parts/work-toast';
import { useDescribeWorkFailure, useProjectsApi } from '../projects-api';
import { useItemTemplateList, useReadItemTemplate } from './item-templates-query';
import { tooLongToKeep } from './template-words';

/** What became of a change: the template as it was saved, or why it was not. */
export type ChangeAnswer =
  | { readonly kind: 'saved'; readonly template: ItemTemplate }
  | { readonly kind: 'nameTaken' }
  /** By somebody else meanwhile: the template as it is now, or `null` where that could not be read. */
  | { readonly kind: 'changed'; readonly now: ItemTemplate | null }
  | { readonly kind: 'gone' }
  | { readonly kind: 'failed'; readonly words: string };

export interface TemplateChanges {
  /** In the new order at once; the server's own if it refuses. */
  readonly reorder: (templates: readonly ItemTemplateSummary[]) => Promise<void>;
  /** Whether it is gone. */
  readonly remove: (template: ItemTemplateSummary) => Promise<boolean>;
  /** Writes over the template as it was read. */
  readonly update: (
    template: ItemTemplateSummary,
    change: Omit<UpdateItemTemplateRequest, 'expectedUpdatedAt'>,
  ) => Promise<ChangeAnswer>;
}

const inOrder = (
  templates: readonly ItemTemplateSummary[],
  ids: readonly string[],
): readonly ItemTemplateSummary[] =>
  templates.toSorted((one, other) => ids.indexOf(one.id) - ids.indexOf(other.id));

export const useTemplateChanges = (projectId: string): TemplateChanges => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const list = useItemTemplateList(projectId);
  const read = useReadItemTemplate(projectId);
  const describe = useDescribeWorkFailure();
  const { show } = useWorkToast();
  // One order is sent after the other has been answered, so the last one chosen is the last one kept.
  const sending = useRef(Promise.resolve());
  const orders = useRef<{ readonly waiting: number; readonly kept: readonly string[] }>({
    waiting: 0,
    kept: [],
  });
  const refused = async (words: string, failure: unknown): Promise<void> => {
    show({ tone: 'error', message: `${words} ${describe(failure)}`, ...requestDetail(t, failure) });
    await list.readAgain();
  };
  const written = (next: ItemTemplate): void => {
    const { id, name, contains, itemsUnder, createdBy, createdAt, updatedAt } = next;
    const summary = { id, name, contains, itemsUnder, createdBy, createdAt, updatedAt };
    list.change((was) => was.map((each) => (each.id === id ? summary : each)));
  };
  return {
    reorder: async (templates): Promise<void> => {
      const ids = templates.map(({ id }) => id);
      list.change((was) => {
        if (orders.current.waiting === 0)
          orders.current = { ...orders.current, kept: was.map(({ id }) => id) };
        return templates;
      });
      orders.current = { ...orders.current, waiting: orders.current.waiting + 1 };
      const answered = (kept: readonly string[]): void => {
        orders.current = { waiting: orders.current.waiting - 1, kept };
      };
      sending.current = sending.current.then(async () => {
        try {
          await api.reorderItemTemplates(workspace.id, projectId, { ids });
          answered(ids);
        } catch (failure) {
          answered(orders.current.kept);
          // Back as the server has it, unless a later order is still to be answered: without a connection it cannot be read.
          if (orders.current.waiting === 0) list.change((was) => inOrder(was, orders.current.kept));
          await refused(t('projects.itemTemplates.notMoved'), failure);
        }
      });
      await sending.current;
    },
    remove: async (template): Promise<boolean> => {
      try {
        await api.deleteItemTemplate(workspace.id, projectId, template.id);
      } catch (failure) {
        // Gone already is what was asked for.
        if (codeOf(failure) !== 'ITEM_TEMPLATE_NOT_FOUND') {
          await refused(t('projects.itemTemplates.notDeleted'), failure);
          return false;
        }
      }
      list.change((was) => was.filter(({ id }) => id !== template.id));
      show({
        glyph: 'check',
        message: t('projects.itemTemplates.deleted', { name: template.name }),
      });
      return true;
    },
    update: async (template, change): Promise<ChangeAnswer> => {
      try {
        const answer = await api.updateItemTemplate(workspace.id, projectId, template.id, {
          ...change,
          expectedUpdatedAt: template.updatedAt,
        });
        written(answer);
        return { kind: 'saved', template: answer };
      } catch (failure) {
        const code = codeOf(failure);
        if (code === 'ITEM_TEMPLATE_NAME_TAKEN') return { kind: 'nameTaken' };
        if (code === 'ITEM_TEMPLATE_NOT_FOUND') {
          await list.readAgain();
          return { kind: 'gone' };
        }
        if (code === 'ITEM_TEMPLATE_CHANGED') {
          await list.readAgain();
          return {
            kind: 'changed',
            // Not read either: the next save is refused as this one was, and nothing is written over what nobody saw.
            now: await read(template.id).catch(() => null),
          };
        }
        return {
          kind: 'failed',
          words: tooLongToKeep(failure)
            ? t('projects.itemTemplates.tooLong')
            : `${t('projects.itemTemplates.notChanged')} ${describe(failure)}`,
        };
      }
    },
  };
};
